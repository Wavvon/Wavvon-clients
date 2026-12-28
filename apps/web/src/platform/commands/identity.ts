import type { HomeHubList, SignedPrefsBlob } from "@shared/types";
import type { PublicHubProfile } from "@wavvon/ui";
import { addSavedHubsFor, loadSavedHubs, type SavedHub } from "../storage";
import { MULTI_HUB } from "../../constants";
import {
  NoHomeHubError,
  PairingError,
  approvePairing,
  awaitPairingClaim,
  awaitPairingComplete,
  claimPairing,
  controllerCandidates,
  createPairingOffer,
  deviceFingerprint,
  fromEveryHub,
  hubInfo,
  getHomeHubDesignation as getHomeHubDesignationOnHub,
  getPrefsBlob as getPrefsBlobOnHub,
  HubUnavailableError,
  offerToBecomeMaster,
  parsePairingCode,
  postControlChain,
  publishHomeHubs,
  putHomeHubDesignation,
  readHomeHubs,
  refreshControl,
  refusePairing,
  toEveryHub,
  transferControl,
  type ClaimedPairing,
  type ControllerCandidate,
  type DeviceList,
  type IdentityKeys,
  type PairedDevice,
  type PairingClaimInfo,
  type PairingHost,
  type PairingOffer,
  type RefreshControlResult,
  WavvonClient,
} from "@wavvon/sdk";
import { activeIdentityKeys, loadIdentity } from "@identity/index";
import { hubCall, asHubApiError, HubApiError } from "../http";
import { clientForToken, SESSION_RETRY } from "../hubClients";
import { activeKeyStore, keyStoreFor } from "../keyStore";
import { rememberLinkIdleDays } from "../deviceDuties";
import { activeSession, allSessions, type HubSession } from "../session";

const CALL = { retry: SESSION_RETRY };

const trim = (u: string) => u.trim().replace(/\/+$/, "");

async function ownKeys(): Promise<IdentityKeys> {
  const keys = await activeIdentityKeys();
  if (!keys) throw new Error("No identity");
  return keys;
}

/** Every hub this account has a session on: where its chain and home hub
 *  list can be read before any home hub is known. */
function sessionHubs(): string[] {
  return [...new Set(allSessions().map((s) => trim(s.hub_url)))];
}

/** Where this account's chain and home hub list can be read: the hubs it is
 *  signed in to, else the saved ones, which answer that read without a session
 *  (just after a load, or once they refuse this device). */
function knownHubs(): string[] {
  const on = sessionHubs();
  return on.length ? on : [...new Set(loadSavedHubs().map((h) => trim(h.hub_url)))];
}

function memberSessions(): HubSession[] {
  return allSessions().filter((s) => s.scope !== "lobby");
}

// ---- home hubs (identity-control-ux.md §1-§3) ----

/** The list the active hub holds for `identityId`, checked against the chain
 *  that hub serves; null when it holds none (404). A transient failure throws:
 *  it is never "no home hub". */
export function getHomeHubDesignation(identityId: string): Promise<HomeHubList | null> {
  const { hub_url } = activeSession();
  return asHubApiError(hub_url, () => getHomeHubDesignationOnHub(hub_url, identityId, CALL));
}

/** A member's signed public profile on the active hub (`GET /profile/{pk}`):
 *  the hubs they chose to list. Null when they publish none. */
export async function fetchPublicProfile(pubkey: string): Promise<PublicHubProfile | null> {
  try {
    return (await hubCall((rest) => rest.GET("/profile/{pubkey}", { params: { path: { pubkey } } }))) as PublicHubProfile;
  } catch (e) {
    if (e instanceof HubApiError && e.status === 404) return null;
    throw e;
  }
}

// The answer is the same for every screen and every DM call, and asking means
// a read per hub: kept until the user changes it or the chain moves.
let ownHomeHubs: { identityId: string; hubs: string[] } | null = null;
const homeHubListeners = new Set<(hubs: string[]) => void>();

/** Called when this account's home hub list changes (chosen here, or read anew). */
export function onOwnHomeHubs(fn: (hubs: string[]) => void): () => void {
  homeHubListeners.add(fn);
  return () => homeHubListeners.delete(fn);
}

function setOwnHomeHubs(identityId: string, hubs: string[]): void {
  const changed = !ownHomeHubs || ownHomeHubs.identityId !== identityId || ownHomeHubs.hubs.join("\n") !== hubs.join("\n");
  ownHomeHubs = { identityId, hubs };
  if (changed) for (const fn of homeHubListeners) fn(hubs);
}

/** Forget what was read: an account switch, or the chain moved. */
export function resetOwnHomeHubs(): void {
  ownHomeHubs = null;
}

/**
 * The identity's own home hubs, read from every hub this account is on and
 * checked against its chain; `[]` when none holds a list. Nothing is chosen
 * here: a home hub exists only once the user picks it. Throws when no hub
 * could be asked at all, which is "unknown", never "none".
 */
export async function readOwnHomeHubs(fresh = false): Promise<string[]> {
  const keys = await ownKeys();
  if (!fresh && ownHomeHubs?.identityId === keys.identityId) return ownHomeHubs.hubs;
  const hubs = knownHubs();
  // A master on no hub at all cannot have chosen one: home hubs are picked
  // among joined hubs. A linked device always arrives with them, so for it
  // no hub to ask stays "unknown".
  if (!hubs.length && keys.isMaster) return [];
  if (!hubs.length) throw new Error("no hub to ask");
  const list = await readHomeHubs(hubs, keys.chain, CALL);
  const out = (list?.hubs ?? []).map(trim);
  setOwnHomeHubs(keys.identityId, out);
  return out;
}

/** The home hubs of an identity that just arrived in this browser, by recovery
 *  or by linking, become its saved hubs: it signs in to them like to any hub
 *  it had joined. One that does not answer is kept when its key is known. The
 *  hub build shows one hub only, so it keeps that one. */
export async function keepHomeHubs(accountId: string, hubs: { url: string; hub_pubkey?: string }[]): Promise<void> {
  const wanted = hubs.map((h) => ({ ...h, url: trim(h.url) })).filter((h) => MULTI_HUB || h.url === window.location.origin);
  const infos = await fromEveryHub(wanted.map((h) => h.url), (hub) => hubInfo(hub, CALL));
  const saved = wanted.flatMap((h, i): SavedHub[] => {
    const a = infos[i]!;
    const hub_id = a.ok ? a.value.public_key : h.hub_pubkey;
    if (!hub_id) return [];
    return [{ hub_id, hub_name: a.ok ? a.value.name : h.url, hub_url: h.url, hub_icon: (a.ok && a.value.icon) || null, remember_token: true }];
  });
  addSavedHubsFor(accountId, saved);
}

/**
 * The master signs the home hub list the user chose and writes it to every
 * hub in it (identity-control-ux.md §3 step 1). Each hub must have met the
 * identity, so only hubs this account is on can be chosen.
 */
export async function chooseHomeHubs(urls: string[]): Promise<{ accepted: string[]; failed: string[] }> {
  const keys = await ownKeys();
  // A hub must have met the identity to hold its list: one added by address is
  // joined first, and the list is not signed with a hub this client is not on.
  // A joined hub that is down right now is still joined: it just misses the
  // list, like any hub that does not answer.
  const joined = new Set([...sessionHubs(), ...loadSavedHubs().map((h) => trim(h.hub_url))]);
  const unjoined = urls.map(trim).filter((u) => !joined.has(u));
  if (unjoined.length) throw new Error(`join_first:${unjoined.join(", ")}`);
  const previous = ownHomeHubs?.identityId === keys.identityId ? ownHomeHubs.hubs : [];
  const out = await publishHomeHubs(keys, urls.map(trim), { ...CALL, previous: [...previous, ...sessionHubs()] });
  if (!out.accepted.length) throw out.failed[0]?.error ?? new Error("no hub took the list");
  setOwnHomeHubs(keys.identityId, out.list.hubs.map(trim));
  void shareHomeHubs();
  return { accepted: out.accepted, failed: out.failed.map((f) => f.hubUrl) };
}

let sharing: Promise<void> | null = null;
let shareAgain = false;

/**
 * Tells every hub this account is on how to reach it: the newest signed home
 * hub list goes to each hub that holds an older one or none (home-hub.md,
 * "Designation propagation"). Posted as signed, so a linked device does it
 * too. With no home hub chosen there is nothing to send. Called on every
 * (re)connect and after a change; calls during a run become one more run.
 */
export function shareHomeHubs(): Promise<void> {
  if (sharing) {
    shareAgain = true;
    return sharing;
  }
  sharing = (async () => {
    do {
      shareAgain = false;
      await shareOnce().catch((e) => console.warn("[identity] sharing the home hubs:", e));
    } while (shareAgain);
  })().finally(() => { sharing = null; });
  return sharing;
}

async function shareOnce(): Promise<void> {
  const keys = await ownKeys();
  const members = [...new Set(memberSessions().filter((s) => s.token).map((s) => trim(s.hub_url)))];
  if (!members.length) return;
  const home = ownHomeHubs?.identityId === keys.identityId ? ownHomeHubs.hubs : [];
  const hubs = [...new Set([...members, ...home])];
  const answers = await fromEveryHub(hubs, (hub) => getHomeHubDesignationOnHub(hub, keys.identityId, { ...CALL, chain: keys.chain }));
  let newest: HomeHubList | null = null;
  for (const a of answers) if (a.ok && a.value && (!newest || a.value.sequence > newest.sequence)) newest = a.value;
  if (!newest) return;
  const list = newest;
  // A hub that did not answer gets the list when it connects again. One whose
  // list is not live under the chain (an older era) is behind too.
  const behind = hubs.filter((hub, i) => {
    const a = answers[i]!;
    if (!members.includes(hub)) return false;
    return a.ok ? (a.value?.sequence ?? 0) < list.sequence : !(a.error instanceof HubUnavailableError);
  });
  if (!behind.length) return;
  await toEveryHub(behind, async (hub) => {
    await postControlChain(hub, keys.identityId, keys.controlChain, CALL);
    await putHomeHubDesignation(hub, list, CALL);
  });
}

/** Hubs that did not answer `/info`, and when: passed over for half a minute. */
const down = new Map<string, number>();
const DOWN_FOR_MS = 30_000;
const downListeners = new Set<(hub: string) => void>();

export function isDown(hub: string): boolean {
  const at = down.get(hub);
  if (at === undefined) return false;
  if (Date.now() - at < DOWN_FOR_MS) return true;
  down.delete(hub);
  return false;
}

/**
 * `hubs` without those found down in the last half minute, or all of them when every one was:
 * a step across the home hubs then costs nothing for a hub that is off.
 */
export function notDown(hubs: string[]): string[] {
  const up = hubs.filter((h) => !isDown(trim(h)));
  return up.length ? up : hubs;
}

/** Called when a hub is found not answering (the device layer moves off it). */
export function onHubDown(fn: (hub: string) => void): () => void {
  downListeners.add(fn);
  return () => downListeners.delete(fn);
}

/**
 * `hubs` with the ones answering `/info` now first, in the list's order, all
 * asked at once: a step that stops at its first success then never waits on a
 * hub that is down (having several home hubs is so that one down blocks
 * nothing). A hub that did not answer is passed over for half a minute, so a
 * burst of calls does not wait on it each time.
 */
export async function answeringFirst(hubs: string[]): Promise<string[]> {
  const all = hubs.map(trim);
  const ask = all.filter((h) => !isDown(h));
  const answers = await fromEveryHub(ask, (h) => hubInfo(h, CALL));
  const up = answers.filter((a) => a.ok).map((a) => trim(a.hubUrl));
  for (const a of answers) {
    if (a.ok) continue;
    const hub = trim(a.hubUrl);
    if (!down.has(hub)) {
      down.set(hub, Date.now());
      for (const fn of downListeners) fn(hub);
    }
  }
  return [...up, ...all.filter((h) => !up.includes(h))];
}

/** The session on a home hub this client is connected to as a member, one that answers first. */
export async function homeHubSession(): Promise<HubSession> {
  const hubs = await readOwnHomeHubs();
  if (!hubs.length) throw new NoHomeHubError();
  for (const url of await answeringFirst(hubs)) {
    const s = memberSessions().find((x) => trim(x.hub_url) === url);
    if (s) return s;
  }
  throw new NotOnHomeHubError(hubs);
}

/** The identity has home hubs, but this client is not signed in to any of them. */
export class NotOnHomeHubError extends Error {
  constructor(readonly hubs: string[]) {
    super("not connected to a home hub");
    this.name = "NotOnHomeHubError";
  }
}

/** Clients of the connected home hubs other than `hubUrl`, without those found down. */
export async function otherHomeHubClients(hubUrl: string): Promise<WavvonClient[]> {
  const others = (await readOwnHomeHubs()).map(trim).filter((h) => h !== trim(hubUrl) && !isDown(h));
  const on = others.flatMap((h) => memberSessions().find((s) => trim(s.hub_url) === h) ?? []);
  return Promise.all(on.map((s) => clientForToken(s.hub_url, s.token)));
}

/** The SDK client of a connected home hub that answers: devices, DMs and recovery run on it. */
export async function homeHubClient(): Promise<WavvonClient> {
  const s = await homeHubSession();
  return clientForToken(s.hub_url, s.token);
}

/** Fetch the identity's E2E-encrypted prefs blob from the active hub — the hub holds ciphertext only. */
export function getPrefsBlob(identityId: string): Promise<SignedPrefsBlob | null> {
  const { hub_url } = activeSession();
  return asHubApiError(hub_url, () => getPrefsBlobOnHub(hub_url, identityId, CALL));
}

// ---- the chain (identity-control.md §6) ----

/** Reads the chain from every home hub and hub this account is on, adopts the
 *  longest valid one, and re-publishes it where a hub is behind. */
export async function refreshOwnControl(): Promise<RefreshControlResult> {
  const keys = await ownKeys();
  const home = await readOwnHomeHubs().catch(() => [] as string[]);
  const hubs = [...new Set([...home, ...knownHubs()])];
  if (!hubs.length) throw new Error("no hub to ask");
  const result = await refreshControl(keys, notDown(hubs), CALL);
  if (result.change.verdict !== "same") resetOwnHomeHubs();
  return result;
}

// ---- devices (identity-control-ux.md §5) ----

/** This identity's devices as its home hubs report them, checked against the chain. */
export async function listOwnDevices(fresh = false): Promise<DeviceList> {
  const client = await homeHubClient();
  const keys = await ownKeys();
  return asHubApiError(client.hubUrl, () => client.devices().list(keys.identityId, { fresh }));
}

/** Master: unlinks a device (revokes its subkey on every home hub, retires its DM key). */
export async function unlinkDevice(subkeyPubkey: string): Promise<void> {
  const client = await homeHubClient();
  await asHubApiError(client.hubUrl, () => client.devices().unlink(subkeyPubkey));
}

/** Master: how long a linked device may go unused before its home hubs detach it (0 = never). */
export async function setDeviceIdleDays(deviceId: string, days: number): Promise<void> {
  const client = await homeHubClient();
  await asHubApiError(client.hubUrl, () => client.devices().setIdleDays(deviceId, days));
}

/** Any device: "Remove this device" signs its own retirement. The caller then
 *  deletes the account locally. */
export async function retireThisDevice(): Promise<void> {
  const client = await homeHubClient();
  await asHubApiError(client.hubUrl, () => client.devices().retire());
}

// ---- linking a device (multi-device.md, identity-control.md §8) ----
// The offer and claim carry their own signatures and the token gates the
// rest, so the new device, which has no session yet, can use them.

/** Master, step 1: an offer against the head, posted to every home hub. */
export async function createPairingHost(): Promise<PairingHost> {
  const keys = await ownKeys();
  const hubs = await readOwnHomeHubs();
  return createPairingOffer(keys, hubs, CALL);
}

export const waitForPairingClaim = (host: PairingHost, signal?: AbortSignal): Promise<PairingClaimInfo> =>
  awaitPairingClaim(host, { ...CALL, signal });

export interface ApproveLinkOptions {
  /** The idle limit chosen in the link dialog (0 = never). */
  idleDays: number;
  /** "Transfer message history?" */
  history: boolean;
}

/** Master, step 3, after the fingerprints matched: the cert, the idle limit
 *  and, when chosen, the history this device can show. */
export async function approvePairingClaim(
  host: PairingHost,
  claim: Pick<PairingClaimInfo, "subkeyPubkey" | "deviceLabel">,
  opts: ApproveLinkOptions,
): Promise<void> {
  const keys = await ownKeys();
  let history: Awaited<ReturnType<ReturnType<WavvonClient["dms"]>["exportHistory"]>> | undefined;
  if (opts.history) {
    const client = await homeHubClient();
    history = await client.dms().exportHistory();
  }
  // Signed by the device layer once the new device has published its record.
  await rememberLinkIdleDays(activeKeyStore(), claim.subkeyPubkey, opts.idleDays);
  await asHubApiError(host.hubUrl, () => approvePairing(host, keys, claim, { ...CALL, history }));
}

/** Master: the claiming device is not wanted. It stops waiting and says so. */
export const refusePairingClaim = (host: PairingHost): Promise<void> => refusePairing(host, CALL);

export const claimPairingOffer = (offer: PairingOffer, deviceLabel: string): Promise<ClaimedPairing> =>
  claimPairing(offer, deviceLabel, CALL);

/** Publishes a device just linked on the first home hub that takes its key,
 *  which hands it to the others. Done before the person is asked for a name: a
 *  DM written meanwhile could never be read here. */
export async function publishLinkedDevice(accountId: string, keys: PairedDevice["keys"], homeHubs: string[]): Promise<void> {
  for (const hubUrl of homeHubs) {
    try {
      const client = new WavvonClient({ hubUrl, identity: keys, retry: { ...SESSION_RETRY, maxAttempts: 1 }, keyStore: keyStoreFor(accountId) });
      await client.devices().ensurePublished();
      return;
    } catch (e) {
      console.warn("[identity] the new device's key was not taken by", hubUrl, e);
    }
  }
}

export const waitForPairingComplete = (claimed: ClaimedPairing, signal?: AbortSignal): Promise<PairedDevice> =>
  awaitPairingComplete(claimed, { ...CALL, signal });

// ---- transfer, "trasloco" (identity-control.md §7) ----

/** On a linked device: a fresh controller key, offered to the master on every home hub. */
export async function offerToTakeMaster(): Promise<{ fingerprint: string }> {
  const keys = await ownKeys();
  const hubs = await readOwnHomeHubs();
  const out = await offerToBecomeMaster(keys, hubs, CALL);
  if (!out.accepted.length) throw out.failed[0]?.error ?? new Error("no home hub took the offer");
  return { fingerprint: deviceFingerprint(out.candidate.candidate_pubkey) };
}

export interface MasterCandidate {
  candidate: ControllerCandidate;
  /** The fingerprint both screens show. */
  fingerprint: string;
}

/** On the master: the offers waiting at the home hubs. */
export async function listMasterCandidates(): Promise<MasterCandidate[]> {
  const keys = await ownKeys();
  const hubs = await readOwnHomeHubs();
  return (await controllerCandidates(keys, hubs, CALL)).map((candidate) => ({
    candidate,
    fingerprint: deviceFingerprint(candidate.candidate_pubkey),
  }));
}

/** On the master, after the user matched the fingerprints: hands the role over. */
export async function transferMaster(candidate: ControllerCandidate): Promise<void> {
  const keys = await ownKeys();
  const hubs = await readOwnHomeHubs();
  await transferControl(keys, candidate, hubs, CALL);
}

/** The label this device carries in other devices' lists. */
export async function ownDeviceLabel(): Promise<string> {
  const rec = await loadIdentity();
  return rec?.keys.device_label ?? "";
}

export { NoHomeHubError, PairingError, parsePairingCode };
export type { ClaimedPairing, PairedDevice, PairingClaimInfo, PairingHost };
