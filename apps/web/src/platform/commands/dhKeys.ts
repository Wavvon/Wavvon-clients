import { HubError, identityFromSeed, publishDhKey as publishDhKeyOnHub, verifyDhKeyRecord, type DhSigner } from "@wavvon/sdk";
import { dhKeypairFromSeed, hexToBytes, publicKeyHex, type SubkeyCert } from "@wavvon/core";
import { masterPublicKeyHex, masterSeedHex } from "../../identity/master";
import { dmStore } from "../dmStore";
import { clientForToken } from "../hubClients";
import { HubApiError, rawFetch } from "../http";
import { activeSession, allSessions } from "../session";
import { seatOf } from "../seat";
import { holdsMasterSeed, loadIdentity } from "../../identity/store";
import type { IdentityRecord } from "../../identity/store";

export interface DmSendAttribution {
  /** The seed this device actually signs with: always its own. */
  signingSeedHex: string;
  /** Always the canonical identity, what the envelope's sender_pubkey carries. */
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

// Voice key distribution still looks keys up itself (area 6), against the hub
// the room is on. A failed lookup throws; `fetchDhKey` is the lenient reading.
const dhKeyCache = new Map<string, { hex: string; ts: number }>();
const DH_CACHE_TTL = 24 * 60 * 60 * 1000;

export function forgetDhKey(pubkey: string): void {
  dhKeyCache.delete(pubkey);
}

async function lookupDhKey(pubkey: string, hubUrl?: string): Promise<string | null> {
  const cached = dhKeyCache.get(pubkey);
  if (cached && Date.now() - cached.ts < DH_CACHE_TTL) return cached.hex;

  let res: Response;
  try {
    res = await rawFetch(`${hubUrl ?? activeSession().hub_url}/identity/${pubkey}/dh-key`);
  } catch (e) {
    if (e instanceof HubApiError && e.status === 404) return null;
    throw e;
  }
  const record = (await res.json()) as { dh_pubkey_hex: string; signature_hex: string };
  if (!verifyDhKeyRecord(pubkey, record.dh_pubkey_hex, record.signature_hex)) {
    throw new Error("dh_key_signature_invalid");
  }
  const store = dmStore();
  const pinned = await store.get(`dh-pin/${pubkey}`);
  if (pinned !== undefined && pinned !== record.dh_pubkey_hex) throw new Error("dh_key_changed");
  if (pinned === undefined) await store.set(`dh-pin/${pubkey}`, record.dh_pubkey_hex);
  dhKeyCache.set(pubkey, { hex: record.dh_pubkey_hex, ts: Date.now() });
  return record.dh_pubkey_hex;
}

/** The lenient reading, for callers where a missing key means "skip this
 *  peer" and a failed lookup means the same thing in practice: voice key
 *  distribution drops a participant either way and retries on the next
 *  rekey. Never use it to decide whether to encrypt a message. */
export async function fetchDhKey(pubkey: string, hubUrl?: string): Promise<string | null> {
  try {
    return await lookupDhKey(pubkey, hubUrl);
  } catch {
    return null;
  }
}

/** Publish guard: only a device holding the canonical signing seed may publish,
 *  i.e. its own pubkey IS the canonical identity the hub attributes it to. */
export function canPublishDhKey(
  identity: Pick<IdentityRecord, "seed_hex" | "canonical_pubkey">,
): boolean {
  const myPubkeyHex = publicKeyHex(identity.seed_hex);
  return !identity.canonical_pubkey || identity.canonical_pubkey === myPubkeyHex;
}

/** Who signs our DH key record for a hub that seats us as `seatedAs`; null when
 *  this device cannot sign for that key (a paired device, or a master it does
 *  not hold). `undefined` means "this device's own key". With no hub to ask,
 *  `seatedAs` falls back to the account-wide guess. */
export function dhSignerFor(
  identity: Pick<IdentityRecord, "seed_hex" | "canonical_pubkey" | "subkey_cert">,
  seatedAs?: string,
): DhSigner | undefined | null {
  const myPubkeyHex = publicKeyHex(identity.seed_hex);
  const seat = seatedAs ?? (canPublishDhKey(identity) ? myPubkeyHex : null);
  if (!seat) return null;
  if (seat === myPubkeyHex) return undefined;
  if (!holdsMasterSeed(identity) || seat !== masterPublicKeyHex(identity.seed_hex)) return null;
  return identityFromSeed(masterSeedHex(identity.seed_hex));
}

async function publishOn(hubUrl: string, token: string, seatedAs?: string): Promise<void> {
  const identity = await loadIdentity();
  if (!identity) throw new Error("No identity");
  const signer = dhSignerFor(identity, seatedAs);
  if (signer === null) return;
  const client = await clientForToken(hubUrl, token);
  try {
    await publishDhKeyOnHub(client, signer ? { as: signer } : {});
  } catch (e) {
    if (e instanceof HubError) throw new HubApiError(e.status, e.body);
    throw e;
  }
}

/**
 * Publish our DH key on every hub we hold a session with, each under the
 * pubkey that hub seated us as. A sender looks the key up on their own hub, so
 * it has to exist on every hub we use, not only the active one or the DM hub.
 * Without it voice key distribution skips us and DMs to us cannot be encrypted.
 */
export async function publishDhKey(): Promise<void> {
  const sessions = allSessions().filter((s) => s.token && !s.refusal && s.scope !== "lobby");
  await Promise.all(sessions.map(async (s) => {
    try {
      await publishOn(s.hub_url, s.token, await seatOf(s));
    } catch {
      // One unreachable hub must not stop the others; the next session
      // (re)start publishes again.
    }
  }));
}

/**
 * Publish the same record to a hub we are not a member of, with the voice-only
 * token that let us in: in an alliance voice room our peers are members of the
 * *owning* hub and look our key up there. Without this the room is
 * one-directional. The hub's visitor allowlist carries both DH routes for
 * exactly this.
 */
export async function publishDhKeyTo(hubUrl: string, token: string, seatedAs?: string): Promise<void> {
  await publishOn(hubUrl, token, seatedAs);
}
