import { hexToBytes, bytesToHex, masterPublicKeyHex, masterSeedHex } from "@wavvon/core";
import { dmFetch, dmSession } from "../dmHub";
import { fetchAllPages, LIST_CURSOR_CAP, LIST_MAX_PAGES, LIST_PAGE_SIZE } from "./paged";
import { hubFetch, rawFetch, HubApiError } from "../http";
import { activeSession, allSessions } from "../session";
import { seatOf } from "../seat";
import i18n from "@wavvon/i18n";
import { holdsMasterSeed, loadIdentity, loadOwnDmAttachments, saveOwnDmAttachments } from "../../identity/store";
import type { IdentityRecord } from "../../identity/store";
import { getScoped, setScoped } from "../../utils/accountScope";
import { checkDmPeer } from "@wavvon/ui";

const PLAINTEXT_SIGNER_CERT_CAP = "dms.plaintext.signercert";
const PLAINTEXT_V2_CAP = "dms.plaintext.v2";
const SIGNED_MEMBERS_CAP = "dms.group.signedmembers";
import {
  dhKeypairFromSeed,
  encryptDm,
  decryptDm,
  encryptDmDr,
  decryptDmDr,
  initDrSession,
  signBytes,
  publicKeyHex,
  dhKeySigningBytes,
  verifyDhKeyRecord,
  dhPinVerdict,
  federatedPlaintextDmSigningBytes,
  federatedPlaintextDmV2SigningBytes,
  dmMemberChangeSigningBytes,
  verifyDmEnvelopeSigner,
  verifyGroupEnvelopeSigner,
  type DmEnvelope,
  type GroupEnvelope,
  type DRSession,
  type DrEnvelope,
  type SubkeyCert,
} from "@wavvon/core";
import type { Conversation, DmMessage, DmMessageFull, Attachment } from "@shared/types";
import { decryptGroupDm, encryptGroupDm, fetchGroupSenderKeys, holdsGroupKey } from "./groupDms";

// ---------------------------------------------------------------------------
// Cert-chained DM attribution (decisions.md "Paired-device DMs attribute to
// canonical via cert-chained envelopes; DH capability is a wrapped canonical
// scalar"). Pulled out as a pure function of the identity record so the
// paired-vs-unpaired decision is unit-testable without a network mock.
// ---------------------------------------------------------------------------

export interface DmSendAttribution {
  /** The seed this device actually signs with — always its own. */
  signingSeedHex: string;
  /** Always the canonical identity — what the envelope's sender_pubkey carries. */
  senderPubkey: string;
  /** Attached only when this device's signing key differs from the canonical
   *  identity (a paired device signing with its own subkey). */
  signerCert?: SubkeyCert;
  /** The DH scalar to use for key agreement: the unwrapped canonical scalar
   *  for a paired device, or derived from this device's own seed otherwise. */
  dhPriv: Uint8Array;
}

export function resolveDmSendAttribution(
  identity: Pick<IdentityRecord, "seed_hex" | "canonical_pubkey" | "subkey_cert" | "canonical_dh_priv_hex">,
): DmSendAttribution {
  const signingSeedHex = identity.seed_hex;
  const senderPubkey = identity.canonical_pubkey ?? publicKeyHex(signingSeedHex);
  const dhPriv = identity.canonical_dh_priv_hex
    ? hexToBytes(identity.canonical_dh_priv_hex)
    : dhKeypairFromSeed(signingSeedHex).dhPriv;
  return {
    signingSeedHex,
    senderPubkey,
    signerCert: identity.subkey_cert,
    dhPriv,
  };
}

/** Which message to show for an encrypted DM this device could not read.
 *
 *  A message *we* sent is not a failure: a ratchet cannot decrypt its own
 *  envelopes, so the only readable copy is the one the sending device stashed
 *  locally. Getting here with our own pubkey as sender means this device has
 *  no such copy — it was sent from another device, or this one's storage was
 *  cleared. Both are the same fact, and neither is breakage.
 *
 *  Saying "decryption failed" for that made a known design limit look like a
 *  bug every time someone paired a second device. Someone else's message that
 *  will not open *is* a failure and still says so — as does a message whose
 *  cert chain did not verify, which this is deliberately not consulted for.
 *
 *  Returns the key rather than the text so the decision is testable without a
 *  translator. */
export function unreadableDmKey(sender: string, mySenderPubkey: string | null): string {
  return mySenderPubkey && sender === mySenderPubkey
    ? "dm.own_message_other_device"
    : "dm.decryption_failed";
}

export async function listConversations(): Promise<Conversation[]> {
  // The DM hub, not the active one — this is the only list read against a hub
  // the user may not be looking at, so its capabilities come from the session
  // `dmFetch` routes to rather than from `activeHubCapabilities`.
  const caps = (await dmSession()).capabilities ?? null;
  return fetchAllPages<Conversation>({
    capabilities: caps,
    capability: LIST_CURSOR_CAP,
    pageSize: LIST_PAGE_SIZE,
    maxPages: LIST_MAX_PAGES,
    cursorOf: (c) => c.id,
    fetchPage: async (params) =>
      (await (
        await dmFetch(params ? `/conversations?${params}` : "/conversations")
      ).json()) as Conversation[],
    label: "listConversations",
  });
}

/** `via` is for a person found through an alliance: they are a stranger to our
 *  hub, so it needs their hub's URL to deliver to and their master key to look
 *  their home hubs up by. */
export async function createConversation(
  member_pubkeys: string[],
  /** Where a member of another hub is reached; the master key when known
   *  (the alliance People list has it, a friend record does not). */
  via?: { hubUrl: string; masterPubkey?: string },
): Promise<Conversation> {
  // Server contract (hub routes/dms/conversations.rs CreateConversationRequest)
  // names the field `members`.
  const res = await dmFetch("/conversations", {
    method: "POST",
    body: JSON.stringify({
      members: member_pubkeys,
      ...(via && { member_hubs: { [member_pubkeys[0]]: via.hubUrl } }),
      ...(via?.masterPubkey && { member_masters: { [member_pubkeys[0]]: via.masterPubkey } }),
    }),
  });
  return res.json() as Promise<Conversation>;
}

interface RawDmMessage {
  id: string;
  conversation_id: string;
  sender: string;
  sender_name: string | null;
  content: string | null;
  created_at: number;
  attachments?: Attachment[];
  is_encrypted?: boolean;
  encrypted_envelope?: DmEnvelope | DrEnvelope;
  group_encrypted_envelope?: GroupEnvelope;
  delivery_failed?: boolean;
}

function loadDrSession(convId: string): DRSession | null {
  try {
    const raw = getScoped(`wavvon_dr_${convId}`);
    return raw ? (JSON.parse(raw) as DRSession) : null;
  } catch {
    return null;
  }
}

function saveDrSession(convId: string, session: DRSession): void {
  setScoped(`wavvon_dr_${convId}`, JSON.stringify(session));
}

function emptyDrSession(): DRSession {
  return {
    rk: "", cks: null, ckr: null,
    ns: 0, nr: 0, pn: 0,
    dhsPriv: "", dhsPub: "", dhr: null,
    mkskipped: {},
  };
}

// A ratchet can't decrypt its own outbound envelopes (the message keys are
// consumed at encrypt time and the receiving chain belongs to the peer), so
// the sender's plaintext is stashed locally at send time and read back when
// rendering history. Desktop keeps DM history in its per-account local
// store; this is web's minimal equivalent.
// One localStorage key per sent encrypted DM, never pruned —
// move into a bounded per-conversation blob if it ever matters.
function saveOwnPlaintext(messageId: string, content: string): void {
  try { setScoped(`wavvon_dm_own_${messageId}`, content); } catch {}
}

function loadOwnPlaintext(messageId: string): string | null {
  return getScoped(`wavvon_dm_own_${messageId}`);
}

export async function getDmMessages(
  conversation_id: string,
  before?: string,
  limit = 50,
): Promise<DmMessageFull[]> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (before) params.set("cursor", before);
  const res = await dmFetch(`/conversations/${conversation_id}/messages?${params}`);
  const raw = (await res.json()) as RawDmMessage[];

  const identity = await loadIdentity();
  const identitySeed = identity?.seed_hex ?? null;
  const attribution = identity ? resolveDmSendAttribution(identity) : null;
  const dhPriv = attribution?.dhPriv ?? null;
  const mySenderPubkey = attribution?.senderPubkey ?? null;

  const unreadable = (sender: string) => i18n.t(unreadableDmKey(sender, mySenderPubkey));

  // Fetched once per page, and only when a message names a key we lack.
  let fetchedGroupKeys = false;

  const results: DmMessageFull[] = [];
  for (const m of raw) {
    let content = m.content ?? "";
    // An encrypted message's attachments come from its plaintext only:
    // anything the hub lists beside an envelope is not covered by it.
    let attachments = m.is_encrypted || m.group_encrypted_envelope ? undefined : m.attachments;
    const ownPlaintext = m.is_encrypted || m.group_encrypted_envelope ? loadOwnPlaintext(m.id) : null;
    if (ownPlaintext !== null) {
      content = ownPlaintext;
      try {
        attachments = await loadOwnDmAttachments(m.id);
      } catch (e) {
        console.warn("[dm] could not read our own stashed attachments:", e);
      }
    } else if (m.is_encrypted && m.encrypted_envelope) {
      const env = m.encrypted_envelope;
      // The hub relays the envelope and is not trusted with it, so every
      // envelope is verified here, not only cert-chained ones: signed by the
      // member the hub names as sender (directly, or through a device cert
      // that member issued — decisions.md "Paired-device DMs attribute to
      // canonical via cert-chained envelopes"), for this conversation.
      const envelopeTrusted =
        env.sender_pubkey === m.sender &&
        env.conv_id === m.conversation_id &&
        (!env.signer_cert || env.signer_cert.master_pubkey === env.sender_pubkey) &&
        verifyDmEnvelopeSigner(env);

      if (!envelopeTrusted) {
        // Not `unreadable()`: this is a cert chain that did not verify, which
        // is a trust failure and stays one even when the envelope claims our
        // own canonical identity as sender. Softening it to "sent from
        // another device" would be the reassuring way to hide exactly the
        // case worth noticing.
        content = i18n.t("dm.decryption_failed");
      } else if ((env as DrEnvelope).v === 2 && identitySeed) {
        try {
          const senderDhPubHex = await fetchDhKey(m.sender) ?? "";
          const session = loadDrSession(m.conversation_id) ?? emptyDrSession();
          const { plaintext, attachments: files, updatedSession } = decryptDmDr(
            env as DrEnvelope,
            session,
            identitySeed,
            senderDhPubHex,
            dhPriv ?? undefined,
          );
          saveDrSession(m.conversation_id, updatedSession);
          content = plaintext;
          attachments = files;
        } catch {
          content = unreadable(m.sender);
        }
      } else if (dhPriv) {
        try {
          content = decryptDm(m.conversation_id, env as DmEnvelope, dhPriv);
        } catch {
          content = unreadable(m.sender);
        }
      }
    } else if (m.group_encrypted_envelope) {
      const env = m.group_encrypted_envelope;
      // Same rule as the 1:1 envelope above: the hub is not trusted with it.
      if (env.sender_pubkey !== m.sender || env.conv_id !== m.conversation_id || !verifyGroupEnvelopeSigner(env)) {
        content = i18n.t("dm.decryption_failed");
      } else {
        try {
          if (!holdsGroupKey(env) && !fetchedGroupKeys) {
            fetchedGroupKeys = true;
            await fetchGroupSenderKeys(m.conversation_id);
          }
          const plain = decryptGroupDm(env);
          content = plain.content;
          attachments = plain.attachments;
        } catch {
          content = unreadable(m.sender);
        }
      }
    }
    results.push({
      id: m.id,
      conversation_id: m.conversation_id,
      sender: m.sender,
      sender_name: m.sender_name,
      content,
      created_at: m.created_at,
      attachments,
      is_encrypted: m.is_encrypted || !!m.group_encrypted_envelope,
      delivery_failed: m.delivery_failed,
    });
  }
  return results;
}

export interface SendDmOptions {
  /** Asked before a message would leave unencrypted, and only then. Returning
   *  false abandons the send with the composer untouched.
   *
   *  Required in practice: without it this refuses rather than guessing, which
   *  is the one direction that cannot leak. Web used to take the other one —
   *  a recipient with no published key got a plaintext DM and no notice, and
   *  so did anyone whose key lookup merely failed. */
  confirmUnencrypted?: () => Promise<boolean>;
}

export type SendDmResult = "sent" | "cancelled";

export async function sendDm(
  conversation_id: string,
  content: string,
  attachments?: Attachment[],
  opts?: SendDmOptions,
): Promise<SendDmResult> {
  const identity = await loadIdentity();
  if (!identity) throw new Error("No identity");

  const { signingSeedHex, senderPubkey, signerCert, dhPriv } = resolveDmSendAttribution(identity);
  const conversation = await getConversation_(conversation_id);

  // Never through the 1:1 path below: it would encrypt to whichever member
  // came first, readable by one person in the group and by nobody else.
  if (conversation.conv_type === "group") {
    const groupEnvelope = await encryptGroupDm(conversation, content, attachments);
    const res = await dmFetch(`/conversations/${conversation_id}/messages`, {
      method: "POST",
      body: JSON.stringify({ group_encrypted_envelope: groupEnvelope }),
    });
    await stashOwnCopy(res, content, attachments);
    return "sent";
  }

  // Conversation membership is keyed to the canonical pubkey, not this
  // device's own signing key — a paired device's subkey never appears in
  // it (see decisions.md "Paired-device DMs attribute to canonical via
  // cert-chained envelopes").
  const pinKey = `wavvon_dm_peer_${conversation_id}`;
  const check = checkDmPeer(conversation.members, senderPubkey, getScoped(pinKey));
  if ("refused" in check) throw new Error(i18n.t(`dm.encryption_warning.${check.refused}`));
  setScoped(pinKey, check.peer);
  const recipientPubkey = check.peer;

  const sendPlaintext = async () => {
    // A recipient on another hub only takes a plaintext DM the sender signed;
    // unsigned, it is refused there and sits in our hub's outbox. A device
    // signing with a key other than the one the conversation knows us by
    // sends the cert that ties the two together -- where the hub takes it; an
    // older hub refuses such a signature, so there it goes unsigned as before.
    const caps = (await dmSession()).capabilities ?? [];
    const asSelf = publicKeyHex(signingSeedHex) === senderPubkey;
    const certOk = !asSelf && !!signerCert && caps.includes(PLAINTEXT_SIGNER_CERT_CAP);
    // v2 signs an id and time we choose, and the members as the hub just
    // told us, so a peer can neither replay the message nor move it into a
    // conversation we did not pick (Wavvon-server#311).
    const v2 = caps.includes(PLAINTEXT_V2_CAP);
    const message_id = v2 ? crypto.randomUUID() : undefined;
    const created_at = v2 ? Math.floor(Date.now() / 1000) : undefined;
    const signed = v2
      ? federatedPlaintextDmV2SigningBytes(
          conversation_id,
          conversation.conv_type,
          content,
          message_id!,
          created_at!,
          conversation.members,
        )
      : federatedPlaintextDmSigningBytes(conversation_id, conversation.conv_type, content);
    const plaintext_signature = asSelf || certOk ? signBytes(signed, signingSeedHex) : undefined;
    const plaintext_signer_cert = certOk ? signerCert : undefined;
    await dmFetch(`/conversations/${conversation_id}/messages`, {
      method: "POST",
      body: JSON.stringify({
        content,
        attachments,
        plaintext_signature,
        plaintext_signer_cert,
        ...(plaintext_signature && v2 ? { message_id, created_at } : {}),
      }),
    });
  };

  // Throws rather than answering null when the lookup itself failed — that
  // used to read as "no key" and send the message in the clear.
  const recipientDhPubHex = await lookupDhKey(recipientPubkey);
  if (!recipientDhPubHex) {
    // A real absence, and the user's call to make: the message would reach
    // their hub readable. No callback means no consent, and no consent means
    // no send.
    if (!opts?.confirmUnencrypted || !(await opts.confirmUnencrypted())) {
      return "cancelled";
    }
    await sendPlaintext();
    return "sent";
  }

  let drSession = loadDrSession(conversation_id);
  if (!drSession) {
    drSession = initDrSession(conversation_id, signingSeedHex, recipientDhPubHex, dhPriv);
  }
  const { envelope: drEnvelope, updatedSession } = encryptDmDr(
    conversation_id,
    { content, attachments },
    drSession,
    signingSeedHex,
    senderPubkey,
    signerCert,
  );
  saveDrSession(conversation_id, updatedSession);

  const res = await dmFetch(`/conversations/${conversation_id}/messages`, {
    method: "POST",
    // Attachments are inside the envelope; listing them here too would hand
    // the hub the files in the clear.
    body: JSON.stringify({ encrypted_envelope: drEnvelope }),
  });
  await stashOwnCopy(res, content, attachments);
  return "sent";
}

// Stash own plaintext for history rendering — a ratchet can't decrypt
// its own outbound envelopes (see saveOwnPlaintext).
async function stashOwnCopy(res: Response, content: string, attachments?: Attachment[]): Promise<void> {
  try {
    const created = (await res.json()) as { id?: string };
    if (created.id) {
      saveOwnPlaintext(created.id, content);
      if (attachments?.length) await saveOwnDmAttachments(created.id, attachments);
    }
  } catch (e) {
    // The message is sent; only our own readable copy is missing, and the
    // symptom is this message reading "you sent this from another device"
    // in history. Worth a line rather than nothing.
    console.warn("[dm] sent, but could not stash our own plaintext copy:", e);
  }
}

/** The actor's signature over a membership change, so the other members'
 *  hubs apply it too. Unsigned where the hub predates it: the change then
 *  holds on that hub only. */
async function signedMemberChange(convId: string, added: string[], removed: string[]) {
  const caps = (await dmSession()).capabilities ?? [];
  if (!caps.includes(SIGNED_MEMBERS_CAP)) return undefined;
  const identity = await loadIdentity();
  if (!identity) throw new Error("No identity");
  const { signingSeedHex, senderPubkey, signerCert } = resolveDmSendAttribution(identity);
  const issued_at = Math.floor(Date.now() / 1000);
  const signature = signBytes(dmMemberChangeSigningBytes(convId, senderPubkey, added, removed, issued_at), signingSeedHex);
  const asSelf = publicKeyHex(signingSeedHex) === senderPubkey;
  return { issued_at, signature, ...(asSelf ? {} : { signer_cert: signerCert }) };
}

/** One at a time: the hub takes a single member per request. */
export async function addGroupMembers(convId: string, pubkeys: string[]): Promise<void> {
  for (const public_key of pubkeys) {
    const signed = await signedMemberChange(convId, [public_key], []);
    await dmFetch(`/conversations/${convId}/members`, {
      method: "POST",
      body: JSON.stringify({ public_key, ...(signed ? { signed } : {}) }),
    });
  }
}

/** The hub lets a member remove only themselves. */
export async function leaveGroup(convId: string): Promise<void> {
  const identity = await loadIdentity();
  if (!identity) throw new Error("No identity");
  const me = resolveDmSendAttribution(identity).senderPubkey;
  const signed = await signedMemberChange(convId, [], [me]);
  await dmFetch(`/conversations/${convId}/members/${me}`, {
    method: "DELETE",
    ...(signed ? { body: JSON.stringify(signed) } : {}),
  });
}

/** One conversation as the DM hub has it. Exported because the WS arm that
 *  reacts to membership changes needs the same hub the list came from. */
export async function getConversation(conversation_id: string): Promise<Conversation> {
  const res = await dmFetch(`/conversations/${conversation_id}`);
  return (await res.json()) as Conversation;
}

async function getConversation_(conversation_id: string): Promise<Conversation> {
  const res = await dmFetch(`/conversations/${conversation_id}`);
  return (await res.json()) as Conversation;
}

const dhKeyCache = new Map<string, { hex: string; ts: number }>();

/** A peer's DH key differs from the one remembered for them. Nothing is
 *  encrypted to it until the user accepts it (`acceptDhKey`). */
export class DhKeyChangedError extends Error {
  constructor(readonly pubkey: string, readonly dhPubkeyHex: string) {
    super("dh_key_changed");
  }
}

const DH_PINS_KEY = "wavvon_dh_pins";

function loadDhPins(): Record<string, string> {
  try {
    return JSON.parse(getScoped(DH_PINS_KEY) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
}

function saveDhPin(pubkey: string, dhPubkeyHex: string): void {
  setScoped(DH_PINS_KEY, JSON.stringify({ ...loadDhPins(), [pubkey]: dhPubkeyHex }));
}

/** The signed record the hub holds for `pubkey`, verified, with no pin
 *  check. Null when none is published. */
async function fetchVerifiedDhKey(pubkey: string, hub_url?: string): Promise<string | null> {
  const base = hub_url ?? activeSession().hub_url;
  let res: Response;
  try {
    res = await rawFetch(`${base}/identity/${pubkey}/dh-key`);
  } catch (e) {
    if (e instanceof HubApiError && e.status === 404) return null;
    throw e;
  }
  const record = (await res.json()) as {
    dh_pubkey_hex: string;
    signature_hex: string;
  };
  // A key its owner did not sign is one the hub may have swapped in. Refused
  // rather than read as "no key": a DM must not go out in the clear because
  // a hub tampered with the record.
  if (!verifyDhKeyRecord(pubkey, record.dh_pubkey_hex, record.signature_hex)) {
    throw new Error("dh_key_signature_invalid");
  }
  return record.dh_pubkey_hex;
}

/** The user checked with the peer and accepts the key the hub now holds. */
export async function acceptDhKey(pubkey: string): Promise<void> {
  const hex = await fetchVerifiedDhKey(pubkey);
  if (!hex) return;
  saveDhPin(pubkey, hex);
  dhKeyCache.set(pubkey, { hex, ts: Date.now() });
}

/** The 1:1 peer whose key changed since we pinned it, for the warning shown
 *  on opening a conversation; null otherwise. A failed lookup is not a
 *  change: sending checks again and refuses then. */
export async function dmPeerKeyChanged(conversation: Pick<Conversation, "conv_type" | "members">): Promise<string | null> {
  if (conversation.conv_type === "group") return null;
  const identity = await loadIdentity();
  if (!identity) return null;
  const { senderPubkey } = resolveDmSendAttribution(identity);
  const peer = conversation.members.find((m) => m !== senderPubkey);
  if (!peer) return null;
  try {
    await lookupDhKey(peer);
    return null;
  } catch (e) {
    return e instanceof DhKeyChangedError ? peer : null;
  }
}
const DH_CACHE_TTL = 24 * 60 * 60 * 1000;

/** Null means the hub answered and this identity has published no DH key.
 *  Anything else — a 429 off the shared limiter, a hub mid-restart, no
 *  network — throws, because the caller that matters treats null as "cannot
 *  encrypt" and a failed lookup is not that. */
export async function lookupDhKey(
  pubkey: string,
  hub_url?: string,
): Promise<string | null> {
  const cached = dhKeyCache.get(pubkey);
  if (cached && Date.now() - cached.ts < DH_CACHE_TTL) return cached.hex;

  const hex = await fetchVerifiedDhKey(pubkey, hub_url);
  if (!hex) return null;
  const pins = loadDhPins();
  const verdict = dhPinVerdict(pins[pubkey], hex);
  if (verdict === "changed") throw new DhKeyChangedError(pubkey, hex);
  if (verdict === "new") saveDhPin(pubkey, hex);
  dhKeyCache.set(pubkey, { hex, ts: Date.now() });
  return hex;
}

/** The lenient reading, for callers where a missing key means "skip this
 *  peer" and a failed lookup means the same thing in practice — voice key
 *  distribution drops a participant either way and retries on the next
 *  rekey. Never use it to decide whether to encrypt a message. */
export async function fetchDhKey(
  pubkey: string,
  hub_url?: string,
): Promise<string | null> {
  try {
    return await lookupDhKey(pubkey, hub_url);
  } catch {
    return null;
  }
}

/** Publish guard (decisions.md "DH capability via a wrapped canonical
 *  scalar"): only a device holding the canonical signing seed may publish —
 *  i.e. its own pubkey IS the canonical identity the hub attributes it to.
 *  A paired device (whose signing pubkey differs from canonical) must skip
 *  publish; the primary device already published the canonical DH key for
 *  this identity, and a paired device signing as itself would publish the
 *  wrong (non-canonical) DH key under the canonical pubkey's URL — it can't
 *  actually do so anyway (the hub verifies the record's signature against
 *  the canonical pubkey), but skipping client-side avoids a wasted round
 *  trip and a confusing rejection.
 */
export function canPublishDhKey(
  identity: Pick<IdentityRecord, "seed_hex" | "canonical_pubkey">,
): boolean {
  const myPubkeyHex = publicKeyHex(identity.seed_hex);
  return !identity.canonical_pubkey || identity.canonical_pubkey === myPubkeyHex;
}

/** The signed record itself, plus where it goes. Null when this device may
 *  not publish (a paired device — see `canPublishDhKey`). */
async function dhKeyRecord(seatedAs?: string): Promise<{ path: string; body: string } | null> {
  const identity = await loadIdentity();
  if (!identity) throw new Error("No identity");
  return dhKeyRecordFor(identity, seatedAs);
}

/** `dhKeyRecord` without the storage read, for a given identity. */
export function dhKeyRecordFor(
  identity: Pick<IdentityRecord, "seed_hex" | "canonical_pubkey" | "subkey_cert">,
  seatedAs?: string,
): { path: string; body: string } | null {
  const seedHex = identity.seed_hex;
  const { dhPub } = dhKeypairFromSeed(seedHex);
  const dhPubkeyHex = bytesToHex(dhPub);
  const myPubkeyHex = publicKeyHex(seedHex);
  // A record must be signed by the key the hub knows us by. With no hub to
  // ask, fall back to the account-wide guess.
  const seat = seatedAs ?? (canPublishDhKey(identity) ? myPubkeyHex : null);
  if (!seat) return null;
  if (seat === myPubkeyHex) {
    return {
      path: `/identity/${myPubkeyHex}/dh-key`,
      body: JSON.stringify({
        dh_pubkey_hex: dhPubkeyHex,
        signature_hex: signBytes(dhKeySigningBytes(myPubkeyHex, dhPubkeyHex), seedHex),
      }),
    };
  }
  // Seated under the master (a hub that met us with a cert, or any farm).
  // Only the device holding the master's entropy can sign for it.
  if (!holdsMasterSeed(identity) || seat !== masterPublicKeyHex(seedHex)) return null;
  return {
    path: `/identity/${seat}/dh-key`,
    body: JSON.stringify({
      dh_pubkey_hex: dhPubkeyHex,
      signature_hex: signBytes(dhKeySigningBytes(seat, dhPubkeyHex), masterSeedHex(seedHex)),
    }),
  };
}

/**
 * Publish our DH key on every hub we hold a session with, each under the
 * pubkey that hub seated us as (as desktop's `publish_dh_key` does). A sender
 * looks the key up on their own hub, so it has to exist on every hub we use,
 * not only the active one or the DM hub. Without it voice key distribution
 * skips us and DMs to us cannot be encrypted.
 */
export async function publishDhKey(): Promise<void> {
  const sessions = allSessions().filter((s) => s.token && !s.refusal && s.scope !== "lobby");
  await Promise.all(sessions.map(async (s) => {
    try {
      const record = await dhKeyRecord(await seatOf(s));
      if (!record) return;
      await rawFetch(`${s.hub_url}${record.path}`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${s.token}` },
        body: record.body,
      });
    } catch {
      // One unreachable hub must not stop the others; the next session
      // (re)start publishes again.
    }
  }));
}

/**
 * Publish the same record to a hub we are not a member of, with the
 * voice-only token that let us in.
 *
 * The other half of the rule above, for the one case where "every hub we
 * actually use" includes a hub we never joined: in an alliance voice room our
 * peers are members of the *owning* hub and look our key up there. Without
 * this the room is one-directional — they hear us (we can read their keys and
 * wrap for them) and we hear nothing, because nobody can wrap for a key that
 * is not published where they are looking. The hub's visitor allowlist has
 * carried both DH routes from the start for exactly this
 * (auth/middleware.rs, `ALLIANCE_VOICE_ALLOWED_PATHS`); no client ever used
 * the publish half.
 */
export async function publishDhKeyTo(hubUrl: string, token: string, seatedAs?: string): Promise<void> {
  const record = await dhKeyRecord(seatedAs);
  if (!record) return;
  await rawFetch(`${hubUrl}${record.path}`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}` },
    body: record.body,
  });
}
