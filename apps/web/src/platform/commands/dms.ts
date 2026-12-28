import { sendIds } from "@wavvon/core";
import {
  DmError,
  HubError,
  IdentityConflictError,
  RecipientHasNoDevicesError,
  getHomeHubDesignation,
  type DeviceEvent,
  type Dms,
  type DmMessage as SdkDmMessage,
  type DmPlaintext,
} from "@wavvon/sdk";
import i18n, { refusalOf } from "@wavvon/i18n";
import type { DmSecurityState } from "@wavvon/ui";
import { dmClient } from "../dmHub";
import { otherHomeHubClients } from "./identity";
import { SESSION_RETRY } from "../hubClients";
import { allSessions } from "../session";
import { asHubApiError, HubApiError } from "../http";
import { getScoped, setScoped } from "../../utils/accountScope";
import { loadIdentity } from "../../identity/store";
import type { Conversation, DmMessageFull, Attachment } from "@shared/types";

// Direct messages on the identity's home hub (multi-device-dms.md): every
// linked device reads and writes every conversation. The SDK seals one body
// per message and wraps its key for every device of both sides; this file
// only maps its answers to the app's shapes and words.

async function dms(): Promise<{ dms: Dms; me: string; hubUrl: string }> {
  const client = await dmClient();
  const me = (await loadIdentity())?.id;
  if (!me) throw new Error("No identity");
  return { dms: client.dms({ canonicalPubkey: me }), me, hubUrl: client.hubUrl };
}

async function onDmHub<T>(run: (d: Dms, me: string) => Promise<T>): Promise<T> {
  const { dms: d, me, hubUrl } = await dms();
  try {
    return await asHubApiError(hubUrl, () => run(d, me));
  } catch (e) {
    throw presentable(e);
  }
}

/** The refusals the user reads, in words. */
function presentable(e: unknown): unknown {
  if (e instanceof DmError) {
    if (e.kind === "not_direct") return new Error(i18n.t("dm.not_direct"));
    if (e.kind === "no_peer") return new Error(i18n.t("dm.encryption_warning.no_peer"));
    if (e.kind === "peer_changed") return new Error(i18n.t("dm.encryption_warning.peer_changed"));
    if (e.kind === "identity_conflict") return new Error(i18n.t("dm.identity_conflict.send_refused"));
  }
  if (e instanceof IdentityConflictError) return new Error(i18n.t("dm.identity_conflict.send_refused"));
  if (e instanceof HubApiError) {
    if (e.message === "no_home_hub") return new Error(i18n.t("dm.no_home_hub"));
    if (refusalOf(e.message)?.code === "no_home_hub_of_that_master") return new Error(i18n.t("dm.home_hub_down"));
  }
  return e;
}

/** Which message to show for an encrypted DM this device could not read.
 *
 *  A message with no slot for this device was sent before it was linked (or
 *  before the update that gave every device its own key): only a history
 *  transfer at linking brings those over, and that is not breakage. One that
 *  did not verify, or will not open, is a failure and says so. */
export function unreadableDmKey(error: Error | null, own = false): string {
  if (error instanceof DmError) {
    if (error.kind === "not_for_this_device" || (own && OWN_BEFORE_RECOVERY.has(error.kind))) return "dm.not_for_this_device";
    if (error.kind === "device_blocked") return "dm.device_blocked";
    if (error.kind === "identity_conflict") return "dm.identity_conflict.unreadable";
  }
  return "dm.decryption_failed";
}

/** How one's own messages sent before a recovery answer: the device is gone
 *  and the recovery voided its certificate. */
const OWN_BEFORE_RECOVERY = new Set(["unknown_device", "not_signed_by_sender"]);

/** The failures worth reading again and telling the sender about: another
 *  copy, or the message sent again, may open. Not a message held back until
 *  the user accepts a key. */
const OPEN_FAILED = new Set(["not_signed_by_sender", "decryption_failed", "no_session", "too_many_skipped", "malformed", "unknown_device"]);

export async function listConversations(): Promise<Conversation[]> {
  return (await onDmHub((d) => d.conversations())) as unknown as Conversation[];
}

/** `via` is where the person was met: the hub on screen, or theirs for someone
 *  found through an alliance. Our home hub may never have heard of them, so it
 *  needs that address to find their keys and deliver. */
export async function createConversation(
  member: string,
  via?: { hubUrl: string },
): Promise<Conversation> {
  if (via) rememberPeerHub(member, via.hubUrl);
  // Met on the home hub itself: they are local there, with no other address.
  const { hubUrl: own } = await dms();
  const remote = via && !sameHub(via.hubUrl, own) ? { hubUrl: via.hubUrl } : undefined;
  return (await onDmHub((d) => d.createConversation(member, remote))) as unknown as Conversation;
}

function sameHub(a: string, b: string): boolean {
  return a.replace(/\/+$/, "") === b.replace(/\/+$/, "");
}

/** Where a person on another hub is reached, kept so that a conversation made
 *  again on another home hub (Wavvon-server#695) can still deliver to them. */
const PEER_HUBS_KEY = "wavvon.dmPeerHubs";

function peerHubs(): Record<string, string> {
  try {
    return JSON.parse(getScoped(PEER_HUBS_KEY) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
}

function rememberPeerHub(member: string, hubUrl: string): void {
  setScoped(PEER_HUBS_KEY, JSON.stringify({ ...peerHubs(), [member]: hubUrl }));
}

/** One conversation as the DM hub has it. Exported because the WS arm that
 *  reacts to membership changes needs the same hub the list came from. */
export async function getConversation(conversation_id: string): Promise<Conversation> {
  return (await onDmHub((d) => d.conversation(conversation_id))) as unknown as Conversation;
}

function present(m: SdkDmMessage, me: string): DmMessageFull {
  const plain = m.content;
  return {
    id: m.id,
    conversation_id: m.conversationId,
    sender: m.sender,
    sender_name: m.senderName,
    content: plain ? plain.content : i18n.t(unreadableDmKey(m.error, m.sender === me)),
    created_at: m.createdAt,
    attachments: plain?.attachments,
    is_encrypted: m.encrypted,
    delivery_failed: m.deliveryFailed,
    guardian: plain?.guardian,
    poll: plain?.poll,
    event: plain?.event,
    sticker: plain?.sticker,
    unopened: plain?.unreadable,
    open_failed: m.error instanceof DmError && OPEN_FAILED.has(m.error.kind),
  };
}

export async function getDmMessages(
  conversation_id: string,
  before?: string,
  limit = 50,
): Promise<DmMessageFull[]> {
  const { me } = await dms();
  return onDmHub(async (d) => (await d.messages(conversation_id, { limit, cursor: before })).map((m) => present(m, me)));
}

/** The newest messages again, with `sender`'s device list asked anew. What
 *  still does not open is read from the other home hubs: each holds its own
 *  copy, and only an encrypted one is taken, since its signature ties it to
 *  the sender and the message id. */
export async function readDmsAgain(conversation_id: string, sender: string): Promise<DmMessageFull[]> {
  await onDmHub(async (d) => { d.devices.invalidate(sender); });
  let messages = await getDmMessages(conversation_id);
  const { me, hubUrl } = await dms();
  for (const client of await otherHomeHubClients(hubUrl)) {
    if (!messages.some((m) => m.open_failed)) break;
    try {
      const d = client.dms({ canonicalPubkey: me });
      d.devices.invalidate(sender);
      const copies = new Map((await d.messages(conversation_id, { limit: 50 })).map((m) => [m.id, m]));
      messages = messages.map((m) => {
        const copy = m.open_failed ? copies.get(m.id) : undefined;
        return copy?.content && copy.encrypted && copy.sender === m.sender ? present(copy, me) : m;
      });
    } catch {
      // that hub does not answer, or never got the conversation: the next one
    }
  }
  return messages;
}

export interface SendDmOptions {
  /** Asked before a message would leave unencrypted, and only then. Returning
   *  false abandons the send with the composer untouched.
   *
   *  Required in practice: without it this refuses rather than guessing, which
   *  is the one direction that cannot leak. */
  confirmUnencrypted?: () => Promise<boolean>;
  /** The conversation's members. When the home hub on duty never saw the
   *  conversation (it was made on another home hub that is now down), it is
   *  made here under the same id, which the hub derives from the pair, and
   *  the message goes again (Wavvon-server#695). */
  members?: string[];
}

/** Runs `send` on the conversation; on a 404 from this hub, makes the
 *  conversation with the other member here and runs it once more. */
async function onConversation<T>(
  d: Dms,
  me: string,
  conversationId: string,
  members: string[] | undefined,
  send: (id: string) => Promise<T>,
): Promise<T> {
  try {
    return await send(conversationId);
  } catch (e) {
    const peer = members?.find((m) => m !== me);
    if (!(e instanceof HubError) || e.status !== 404 || !peer) throw e;
    const hubUrl = peerHubs()[peer];
    const conv = await d.createConversation(peer, hubUrl ? { hubUrl } : undefined);
    return send(conv.id);
  }
}

/** Whether the hub where `peer` was met holds no home hub for them. */
async function hasNoHomeHub(peer: string | undefined, ownHub: string): Promise<boolean> {
  if (!peer) return false;
  const list = await getHomeHubDesignation(peerHubs()[peer] ?? ownHub, peer, { retry: SESSION_RETRY }).catch(() => undefined);
  return list === null || list?.hubs.length === 0;
}

export type SendDmResult = "sent" | "cancelled";

export async function sendDm(
  id: string,
  conversation_id: string,
  content: string,
  attachments?: Attachment[],
  opts?: SendDmOptions,
): Promise<SendDmResult> {
  return onDmHub(async (d, me) => {
    try {
      await onConversation(d, me, conversation_id, opts?.members, (conv) => d.send(conv, { content, attachments }, { id }));
      return "sent";
    } catch (e) {
      // A real absence of any device of the peer, and the user's call to
      // make: the message would reach their hub readable. A lookup that
      // merely failed is another error and is never offered the clear path.
      if (!(e instanceof RecipientHasNoDevicesError)) throw e;
    }
    if (!opts?.confirmUnencrypted) return "cancelled";
    if (await hasNoHomeHub(opts.members?.find((m) => m !== me), (await dmClient()).hubUrl)) throw new Error(i18n.t("dm.no_home_hub"));
    if (!(await opts.confirmUnencrypted())) return "cancelled";
    await onConversation(d, me, conversation_id, opts?.members, (conv) => d.sendPlaintext(conv, content, attachments, { id }));
    return "sent";
  });
}

/** A message that must go encrypted or not at all (a guardian invitation or
 *  its answer: the signature in it is for the other side only). */
export async function sendDmMessage(
  conversation_id: string,
  plaintext: DmPlaintext,
  noDevicesKey = "identity.guardian_invite.no_devices",
): Promise<number> {
  const sent = await sendIds.send(`dm-item/${conversation_id}`, plaintext, (id) => onDmHub(async (d) => {
    try {
      return await d.send(conversation_id, plaintext, { id });
    } catch (e) {
      if (e instanceof RecipientHasNoDevicesError) return null;
      throw e;
    }
  }));
  if (!sent) throw new Error(i18n.t(noDevicesKey));
  return sent.createdAt;
}

// ---- what the conversation shows about devices (multi-device-dms.md §7) ----

type Notice = DmSecurityState["notices"][number];
const NOTICE_KEY = "wavvon:dm_notices";
const NOTICE_CAP = 50;

function noticeStore(accountId: string): Record<string, Notice[]> {
  try {
    return JSON.parse(localStorage.getItem(`wavvon:acct:${accountId}:${NOTICE_KEY}`) ?? "{}") as Record<string, Notice[]>;
  } catch {
    return {};
  }
}

const noticeListeners = new Set<(identityId: string) => void>();

/** Called when a notice is recorded for `identityId`'s conversations. */
export function onDmNotice(fn: (identityId: string) => void): () => void {
  noticeListeners.add(fn);
  return () => noticeListeners.delete(fn);
}

function recordNotice(accountId: string, identityId: string, notice: Omit<Notice, "id" | "at">): void {
  const all = noticeStore(accountId);
  const list = [...(all[identityId] ?? []), { ...notice, id: crypto.randomUUID(), at: Math.floor(Date.now() / 1000) }].slice(-NOTICE_CAP);
  all[identityId] = list;
  try {
    localStorage.setItem(`wavvon:acct:${accountId}:${NOTICE_KEY}`, JSON.stringify(all));
  } catch {
    // storage full: the notice is shown this session only
  }
  for (const fn of noticeListeners) fn(identityId);
}

/**
 * Turns the SDK's device notices into lines in the conversations they concern:
 * a device appeared or went, an identity was recovered (a transfer shows
 * nothing to contacts). Own devices are recorded under the own identity and
 * shown in every conversation.
 */
export function recordDeviceEvent(accountId: string, e: DeviceEvent): void {
  switch (e.type) {
    case "device_added":
      recordNotice(accountId, e.identityId, { kind: "device_added", own: e.own, label: e.record.label });
      break;
    case "device_removed":
      recordNotice(accountId, e.identityId, { kind: "device_removed", own: e.own, label: e.label, reason: e.reason, idleDays: e.idleDays });
      break;
    case "identity_changed":
      if (e.kind === "recovery") recordNotice(accountId, e.identityId, {
        kind: "recovered",
        own: e.own,
        vouchedBy: e.vouchedBy,
        vouchedByName: e.vouchedBy ? allSessions().find((s) => s.hub_pubkey === e.vouchedBy)?.hub_name : undefined,
      });
      break;
    case "device_key_changed":
      recordNotice(accountId, e.identityId, { kind: "key_changed", own: e.own, label: e.label });
      break;
    default:
      break;
  }
}

/**
 * What the conversation's banner and notice lines show: whether the peer's
 * identity is in conflict (two transfers: the whole conversation is blocked),
 * which devices are left out because their key changed (only those, until
 * accepted), and the notices about the peer's and our own devices. A failed
 * lookup blocks nothing here: sending checks again and refuses then.
 */
export async function dmSecurityState(conversation: Pick<Conversation, "id" | "members" | "conv_type">): Promise<DmSecurityState> {
  const { dms: d, me } = await dms();
  const peer = conversation.members.find((m) => m !== me) ?? null;
  const all = noticeStore(me);
  const notices = [...(peer ? (all[peer] ?? []) : []), ...(all[me] ?? [])].sort((a, b) => a.at - b.at);
  const state: DmSecurityState = { peer, conflict: false, blockedDevices: [], notices };
  for (const id of peer ? [peer, me] : [me]) {
    try {
      const list = await d.devices.list(id);
      for (const dev of list.devices) {
        if (dev.blocked) state.blockedDevices.push({ identityId: id, deviceId: dev.record.device_id, label: dev.record.label, own: id === me });
      }
    } catch (e) {
      if (e instanceof IdentityConflictError && id === peer) state.conflict = true;
    }
  }
  return state;
}

/** The user checked with the peer out of band and accepts the identity served now. */
export async function acceptIdentityHead(identityId: string): Promise<void> {
  await onDmHub((d) => d.acceptIdentityHead(identityId));
}

/** The user checked and accepts one device's new key. */
export async function acceptDeviceKey(identityId: string, deviceId: string): Promise<void> {
  await onDmHub((d) => d.acceptDeviceKey(identityId, deviceId));
}
