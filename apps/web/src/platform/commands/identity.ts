import type { HomeHubList, RevocationEntry, SignedPrefsBlob, SubkeyCert } from "@shared/types";
import type { PublicHubProfile } from "@wavvon/ui";
import {
  PairingError,
  approvePairing,
  awaitPairingClaim,
  awaitPairingComplete,
  claimPairing,
  createPairingOffer,
  ensureSelfDeviceCert as ensureSelfDeviceCertOnHub,
  listDeviceCerts as listDeviceCertsOnHub,
  listDeviceRevocations as listDeviceRevocationsOnHub,
  parsePairingCode,
  registerDeviceCert as registerDeviceCertOnHub,
  revokeDevice as revokeDeviceOnHub,
  type ClaimedPairing,
  type PairedDevice,
  type PairingClaimInfo,
  type PairingHost,
  type PairingOffer,
} from "@wavvon/sdk";
import { buildHomeHubList } from "@wavvon/core";
import { saveIdentity, holdsMasterSeed, type IdentityRecord } from "@identity/index";
import { masterPublicKeyHex, masterSeedHex } from "../../identity/master";
import { hubFetch, rawFetch, asHubApiError, HubApiError } from "../http";
import { clientForToken, SESSION_RETRY } from "../hubClients";
import { activeSession, allSessions } from "../session";

const CALL = { retry: SESSION_RETRY };

// Reads and writes for the personal-axis identity envelopes
// (hub/src/routes/identity.rs). These are plaintext, signed records — not E2E
// ciphertext — so no client-side decryption is needed, unlike DMs and the prefs
// blob. Every write is self-authenticating: the hub verifies the envelope's
// signature, so no session token is required (pairing's new device has none).

export async function getHomeHubDesignation(pubkey: string): Promise<HomeHubList | null> {
  try {
    const res = await hubFetch(`/identity/${pubkey}/designation`);
    return (await res.json()) as HomeHubList;
  } catch (e) {
    if (e instanceof HubApiError && e.status === 404) return null;
    throw e;
  }
}

/** A member's signed public profile on the active hub (`GET /profile/{pk}`):
 *  the hubs they chose to list. Null when they publish none. */
export async function fetchPublicProfile(pubkey: string): Promise<PublicHubProfile | null> {
  try {
    const res = await hubFetch(`/profile/${encodeURIComponent(pubkey)}`);
    return (await res.json()) as PublicHubProfile;
  } catch (e) {
    if (e instanceof HubApiError && e.status === 404) return null;
    throw e;
  }
}

/** Publish a master-signed HomeHubList to the active hub. */
export async function putHomeHubDesignation(list: HomeHubList): Promise<void> {
  await hubFetch(`/identity/${list.master_pubkey}/designation`, {
    method: "POST",
    body: JSON.stringify(list),
  });
}

/** The first hub an account signs in to becomes its home hub. Personal-axis
 *  state (the prefs blob, the DM inbox) needs a published list to live in, and
 *  a list only ever created by hand in Settings stays empty for almost
 *  everyone — which leaves the hub list unsynced and a wiped browser with
 *  nothing to restore from. No-op once a designation exists, including a
 *  deliberately emptied one, so this never overrides the user's own choice.
 *  A paired device is skipped: a subkey cannot sign a HomeHubList. */
export async function ensureHomeHubDesignation(
  identity: { seed_hex: string; master_pubkey?: string; subkey_cert?: SubkeyCert },
  hubUrl: string,
): Promise<void> {
  if (!holdsMasterSeed(identity)) return;
  const pubkey = masterPublicKeyHex(identity.seed_hex);
  if (await getHomeHubDesignation(pubkey)) return;
  const list = buildHomeHubList(
    masterSeedHex(identity.seed_hex),
    pubkey,
    [hubUrl.replace(/\/+$/, "")],
    Math.floor(Date.now() / 1000),
    1,
  );
  await putHomeHubDesignation(list);
}

/** Every identity gets a device cert the first time it authenticates, not the
 *  first time its owner opens Settings: the cert is the only link between a
 *  roster pubkey and the master a home hub list is stored under (decisions.md,
 *  multi-device). No-op once a cert exists, which also covers a paired device. */
export async function ensureSelfDeviceCert(identity: IdentityRecord, hubUrl: string): Promise<void> {
  if (identity.subkey_cert) return;
  const base = hubUrl.replace(/\/+$/, "");
  const session = allSessions().find((s) => s.hub_url.replace(/\/+$/, "") === base) ?? activeSession();
  const client = await clientForToken(session.hub_url, session.token, { identity });
  await asHubApiError(session.hub_url, () =>
    ensureSelfDeviceCertOnHub(client, identity.seed_hex, {
      existing: identity.subkey_cert,
      deviceLabel: identity.device_label,
      // Persisted before registering: a hub that rejects the cert must not leave
      // this device without one, since auth presents it from here on.
      persist: (cert) =>
        saveIdentity({ ...identity, master_pubkey: cert.master_pubkey, device_label: cert.device_label, subkey_cert: cert }),
    }),
  );
}

export function listDeviceCerts(pubkey: string): Promise<SubkeyCert[]> {
  const { hub_url } = activeSession();
  return asHubApiError(hub_url, () => listDeviceCertsOnHub(hub_url, pubkey, CALL));
}

/** Register a master-signed device cert on the active hub; the active session must be this device's. */
export async function registerDeviceCert(cert: SubkeyCert): Promise<void> {
  const { hub_url, token } = activeSession();
  const client = await clientForToken(hub_url, token);
  await asHubApiError(hub_url, () => registerDeviceCertOnHub(client, cert));
}

export function listDeviceRevocations(pubkey: string): Promise<RevocationEntry[]> {
  const { hub_url } = activeSession();
  return asHubApiError(hub_url, () => listDeviceRevocationsOnHub(hub_url, pubkey, CALL));
}

/** Sign and publish the revocation of one of this identity's devices on the active hub. */
export async function revokeDevice(entropyHex: string, subkeyPubkey: string): Promise<void> {
  const { hub_url } = activeSession();
  await asHubApiError(hub_url, () => revokeDeviceOnHub(hub_url, entropyHex, subkeyPubkey, CALL));
}

/** Fetch the master's E2E-encrypted prefs blob — the hub holds ciphertext only. */
export async function getPrefsBlob(masterPubkey: string): Promise<SignedPrefsBlob | null> {
  try {
    const res = await hubFetch(`/identity/${masterPubkey}/prefs`);
    return (await res.json()) as SignedPrefsBlob;
  } catch (e) {
    if (e instanceof HubApiError && e.status === 404) return null;
    throw e;
  }
}

/** Same read against an explicit hub URL. The prefs endpoints are
 *  unauthenticated — the envelope carries its own master signature — so this
 *  reaches a home hub the user is not currently connected to. `hubUrl` must
 *  carry no trailing slash. */
export async function getPrefsBlobFrom(hubUrl: string, masterPubkey: string): Promise<SignedPrefsBlob | null> {
  try {
    const res = await rawFetch(`${hubUrl}/identity/${masterPubkey}/prefs`);
    return (await res.json()) as SignedPrefsBlob;
  } catch {
    // 404 (nothing published yet) and an unreachable hub are the same thing
    // to the caller: this hub has no blob to offer.
    return null;
  }
}

/** Publish the master-signed prefs blob to one hub. The hub rejects a
 *  non-increasing blob_version with 409 — the caller re-reads and retries. */
export async function putPrefsBlobTo(hubUrl: string, blob: SignedPrefsBlob): Promise<void> {
  await rawFetch(`${hubUrl}/identity/${blob.master_pubkey}/prefs`, {
    method: "PUT",
    body: JSON.stringify(blob),
  });
}

// --- Pairing (hub/src/routes/pairing.rs) ---
// Unauthenticated: the offer and claim carry their own signatures and the token
// gates the rest, so the new device, which has no session yet, can use them.
// The hub is named explicitly; none of this touches the active session.

export const createPairingHost = (hubUrl: string, entropyHex: string): Promise<PairingHost> =>
  asHubApiError(hubUrl, () => createPairingOffer(hubUrl, entropyHex, CALL));

export const waitForPairingClaim = (host: PairingHost, signal?: AbortSignal): Promise<PairingClaimInfo> =>
  awaitPairingClaim(host, { ...CALL, signal });

export const approvePairingClaim = (host: PairingHost, entropyHex: string, claim: Pick<PairingClaimInfo, "subkeyPubkey" | "deviceLabel">): Promise<SubkeyCert> =>
  asHubApiError(host.hubUrl, () => approvePairing(host, entropyHex, claim, CALL));

export const claimPairingOffer = (offer: PairingOffer, deviceLabel: string): Promise<ClaimedPairing> =>
  claimPairing(offer, deviceLabel, CALL);

export const waitForPairingComplete = (claimed: ClaimedPairing, signal?: AbortSignal): Promise<PairedDevice> =>
  awaitPairingComplete(claimed, { ...CALL, signal });

export { PairingError, parsePairingCode };
export type { ClaimedPairing, PairedDevice, PairingClaimInfo, PairingHost };
