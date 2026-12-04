import { rawFetch, hubFetch, HubApiError } from "../http";
import type { HubLanguagesInfo, HubThemeRef } from "@wavvon/ui";
import {
  getSession,
  setSession,
  removeSession,
  allSessions,
  getActiveHubId,
  setActiveHubId,
  type HubSession,
} from "../session";
import { HubWebSocket, type WsHandlers } from "../ws";
import {
  loadSavedHubs,
  rekeySavedHub,
  upsertSavedHub,
  removeSavedHub,
  updateSavedHub,
  updateSavedHubUrl,
  saveHubCapabilities,
  saveActiveHubId,
  saveToken,
  clearToken,
  type SavedHub,
} from "../storage";
import { loadIdentity, saveIdentity } from "../../identity/store";
import { farmAuthUrl, publicKeyHex, rotationAppliesTo, type HubLanding, classifyHubRefusal, type HubKeyRotation, type ChallengePrompt, type ChallengeResult } from "@wavvon/core";
import type { Hub } from "@shared/types";
import type { Survey } from "@wavvon/ui";
import { probeSessionScope } from "./lobby";
import { acquireHubToken as authenticate, admitFarmToken } from "./hubAuth";
import { forgetCertCopy, refreshCertCopy } from "./certifications";
import { applySavedCrest } from "./crest";
import { ensureHomeHubDesignation, ensureSelfDeviceCert } from "./identity";

interface InfoResponse {
  public_key: string;
  name: string;
  icon: string | null;
  /** What the hub can do. Absent on hubs older than capability advertising,
   * which reads correctly as "knows nothing". Gate features on this — never
   * on `version`. See platform/session.ts `hubSupports`. */
  capabilities?: string[];
  /** Display and "very old hub" warnings only. Not a feature gate. */
  version?: string;
  /** The address this hub says to use for it. Changes when a path-hosted hub
   * is renamed; the client follows it, keyed on the pubkey that doesn't. */
  canonical_url?: string | null;
  farm_url?: string | null;
  landing?: HubLanding;
  theme?: HubThemeRef;
  languages?: HubLanguagesInfo;
  /** "off", "click", "puzzle" or "both": a join needs a solved challenge first. */
  challenge_mode?: string | null;
  welcome_label?: string | null;
  welcome_invite_url?: string | null;
  /** SHA-256 hex of the LAN self-signed cert, present when lan_tls === "self". */
  lan_fingerprint?: string | null;
  /** Present while a key rotation's transition window is open: the old key's
   * signed endorsement of the new one. See `followKeyRotation`. */
  rotation?: HubKeyRotation | null;
}

/** Where this identity's `/auth/*` calls go.
 *
 * A farm-managed hub tells clients to authenticate at the farm
 * (`/info.farm_url`; the hub's health.rs says so in as many words), and for an
 * ordinary identity that is the point: one farm token works on every hub of
 * the farm.
 *
 * A **paired device is the exception.** Resolving a subkey to the identity it
 * actually speaks for happens in the *hub's* `/auth/verify` — off the cert the
 * client presents, or off the device the pairing flow registered with that hub
 * — and the farm has neither. Sending a paired device to the farm made it land
 * on every farm-hosted hub as a brand-new stranger, with no error anywhere:
 * the join succeeded and the device was simply somebody else. Authenticating
 * at the hub costs that one device farm SSO and is otherwise identical.
 */
/**
 * How much of a pubkey a log line carries. Enough to recognise which hub a
 * message is about, short enough to stay readable — never used to compare or
 * match anything, only to print.
 */
const LOG_KEY_CHARS = 8;
const logKey = (key: string): string => key.slice(0, LOG_KEY_CHARS);

function authBaseUrl(info: InfoResponse, hub_url: string, subkeyCert?: unknown): string {
  if (subkeyCert) return hub_url;
  return farmAuthUrl(info.farm_url, hub_url);
}

/**
 * Follow a hub that has rotated its identity key, and return the id to carry
 * on with.
 *
 * A hub's pubkey is its name here — the list entry, the cached token and the
 * active-hub pointer are all filed under it. So when the key changes there
 * are exactly two honest outcomes: we can prove it is the same hub and move
 * everything across, or we cannot and it is a different hub, which is the
 * case worth refusing rather than quietly adopting.
 *
 * The proof is the endorsement the old key signed
 * (`rotationAppliesTo`, verified against the key we already hold). Without
 * one, or with one we cannot verify, this does nothing and the caller carries
 * on under the old id — a hub presenting an unexplained new key is a stranger
 * at a familiar address, and today nothing else in the client would notice.
 *
 * Sibling of the `canonical_url` follow below: that one moves *where* we
 * look while the identity holds still, this one moves *who* we think we are
 * talking to while the address holds still. Neither is allowed to do both.
 */
function followKeyRotation(info: InfoResponse, hub_id: string): string {
  if (isReinstalled(info, hub_id)) {
    console.warn(
      `[hubs] ${logKey(hub_id)} now presents ${logKey(info.public_key)} with no verifiable endorsement — not following`,
    );
    return hub_id;
  }
  if (info.public_key === hub_id) return hub_id;
  if (!rotationAppliesTo(info.rotation, hub_id)) return hub_id;

  const newId = info.public_key;
  if (!rekeySavedHub(hub_id, newId)) return hub_id;

  const s = getSession(hub_id);
  if (s) {
    removeSession(hub_id);
    setSession(newId, { ...s, hub_id: newId });
  }
  if (getActiveHubId() === hub_id) setActiveHubId(newId);
  console.info(`[hubs] ${logKey(hub_id)} rotated its key to ${logKey(newId)}`);
  return newId;
}


/** A saved hub that now presents a key its old one never endorsed: the
 *  operator wiped and reinstalled it. It is a new hub at a familiar address,
 *  and the membership, token and history we hold for the old one exist
 *  nowhere any more. */
function isReinstalled(info: InfoResponse, hub_id: string): boolean {
  return (
    !!info.public_key &&
    info.public_key !== hub_id &&
    !rotationAppliesTo(info.rotation, hub_id)
  );
}

export interface ReinstalledHub {
  hub_url: string;
  hub_name: string;
}

const reinstalledHubs: ReinstalledHub[] = [];

/** Forget a reinstalled hub without authenticating against its new key, and
 *  queue it for the UI to offer as a new hub to join. Never joined here:
 *  adopting an unendorsed key is the member's explicit act. */
async function forgetReinstalledHub(hub_id: string, hub_url: string, hub_name: string): Promise<void> {
  await removeHub(hub_id);
  reinstalledHubs.push({ hub_url, hub_name });
}

/** Hubs found reinstalled since the last call, for the UI to explain once. */
export function takeReinstalledHubs(): ReinstalledHub[] {
  return reinstalledHubs.splice(0);
}

/** The hub runs an admission challenge; solve it, then call addHub again
 *  with the token. */
export class ChallengeRequiredError extends Error {
  constructor(public hubUrl: string, public pubkey: string) {
    super("challenge_required");
  }
}

export function isChallengeRequired(e: unknown): boolean {
  return e instanceof HubApiError && e.status === 403 && /challenge token required/i.test(e.message);
}

/** One challenge for the identity about to join `hubUrl`. */
export async function fetchAdmissionChallenge(hubUrl: string, pubkey: string): Promise<ChallengePrompt> {
  const r = await rawFetch(`${hubUrl}/challenge/new?pubkey=${encodeURIComponent(pubkey)}`);
  return r.json() as Promise<ChallengePrompt>;
}

export async function submitAdmissionChallenge(
  hubUrl: string,
  id: string,
  pubkey: string,
  answer: string | null,
): Promise<ChallengeResult> {
  const r = await rawFetch(`${hubUrl}/challenge/verify`, {
    method: "POST",
    body: JSON.stringify({ id, pubkey, answer }),
  });
  return r.json() as Promise<ChallengeResult>;
}

export async function addHub(
  hub_url: string,
  handlers: WsHandlers,
  opts?: { invite_code?: string; rememberMe?: boolean; challenge_token?: string },
): Promise<Hub> {
  const url = hub_url.replace(/\/$/, "");

  const info: InfoResponse = await rawFetch(`${url}/info`).then(
    (r) => r.json() as Promise<InfoResponse>,
  );
  const identity = await loadIdentity();
  if (!identity) throw new Error("No identity — generate one first");

  const authBase = authBaseUrl(info, url, identity.subkey_cert);
  // Whether this join needs the admission challenge is the hub's call — it
  // waives it for a member and for a named invite — so ask by trying, and
  // offer the challenge only when it says so. The refusal comes before the
  // hub writes anything, so the retry starts clean.
  const res = await authenticate(
    authBase,
    publicKeyHex(identity.seed_hex),
    identity.seed_hex,
    identity.security_nonce,
    identity.security_level,
    opts?.invite_code,
    identity.subkey_cert,
    undefined,
    opts?.challenge_token,
  ).catch((e: unknown) => {
    if (!opts?.challenge_token && isChallengeRequired(e)) {
      // The hub binds the token to the key /auth/verify presents, which is
      // this device's own — not the canonical identity a paired device shows.
      throw new ChallengeRequiredError(url, publicKeyHex(identity.seed_hex));
    }
    throw e;
  });
  const token = res.token;
  const scope = res.scope;
  const canonical = res.canonicalPubkey || undefined;
  if (authBase !== url) await admitFarmToken(url, token, opts?.invite_code);

  // Paired device: persist the canonical identity the hub attributes our
  // actions to, so the UI self-identifies as the shared user rather than
  // this device's own subkey pubkey.
  if (
    identity.subkey_cert &&
    res.canonicalPubkey &&
    res.canonicalPubkey !== publicKeyHex(identity.seed_hex) &&
    identity.canonical_pubkey !== res.canonicalPubkey
  ) {
    await saveIdentity({ ...identity, canonical_pubkey: res.canonicalPubkey });
  }

  const rememberMe = opts?.rememberMe ?? false;
  saveToken(info.public_key, token, rememberMe);

  // A lobby-scoped token is rejected by the hub's WS handshake (no
  // channels/voice/presence in the lobby) — opening it here would just spin
  // the reconnect/reauth loop. The socket is opened later by
  // connectHubWebSocket() once /lobby/submit-pow reports promotion.
  const ws = scope === "lobby" ? null : new HubWebSocket(url, token, info.public_key, handlers);

  const session: HubSession = {
    hub_id: info.public_key,
    hub_url: url,
    hub_pubkey: info.public_key,
    hub_name: info.name,
    hub_icon: info.icon,
    token,
    ws,
    scope,
    capabilities: info.capabilities ?? [],
    hub_version: info.version,
    landing: info.landing,
    theme: info.theme,
    languages: info.languages,
    canonical_pubkey: canonical,
  };
  setSession(info.public_key, session);

  // Read before upsertSavedHub below: "does this identity already know a hub"
  // is the question, and a moment later this hub is one of them.
  const isFirstHub = !loadSavedHubs().some((h) => h.hub_id !== info.public_key);

  if (!getActiveHubId()) {
    setActiveHubId(info.public_key);
    saveActiveHubId(info.public_key);
  }

  const saved: SavedHub = {
    hub_id: info.public_key,
    hub_name: info.name,
    hub_url: url,
    hub_icon: info.icon,
    remember_token: rememberMe,
    capabilities: info.capabilities ?? [],
    hub_version: info.version,
  };
  upsertSavedHub(saved);
  if (scope !== "lobby") applySavedCrest(url);
  const pubkeyHex = publicKeyHex(identity.seed_hex);
  void refreshCertCopy(url, identity.subkey_cert?.master_pubkey ?? pubkeyHex, pubkeyHex);

  const isActive = getActiveHubId() === info.public_key;

  // Only for the hub that ends up active: hubFetch inside targets the active
  // hub, so these read from — and publish to — this very hub. Fire and forget;
  // a hub too old to serve either must not fail a join, and Settings can always
  // publish both by hand.
  //
  // The cert goes first: it is what lets this hub (and every hub it federates
  // to) resolve our roster pubkey to the master the designation is stored
  // under, so publishing the designation before the link exists would leave a
  // list nobody can look up.
  if (isActive && scope !== "lobby") {
    void loadIdentity()
      .then(async (id) => {
        if (!id) return;
        await ensureSelfDeviceCert(id, url).catch(() => {});
        if (isFirstHub) await ensureHomeHubDesignation(id, url);
      })
      .catch(() => {});
  }

  return {
    hub_id: info.public_key,
    hub_name: info.name,
    hub_url: url,
    hub_icon: info.icon,
    is_active: isActive,
  };
}

/** Apply an invite to the hub this session is already on. The client has only
 *  ever handled invites by re-authenticating with the code, which is the
 *  registration path — for someone already a member the hub has a separate
 *  route that auto-approves and applies the invite's role grant
 *  (`routes/invites.rs::join_with_invite`). Answers with a bare status. */
export async function redeemInvite(code: string): Promise<void> {
  await hubFetch(`/join/${encodeURIComponent(code)}`, { method: "POST" });
}

export function listHubs(): Hub[] {
  return allSessions().map((s) => ({
    hub_id: s.hub_id,
    hub_name: s.hub_name,
    hub_url: s.hub_url,
    hub_icon: s.hub_icon,
    is_active: s.hub_id === getActiveHubId(),
  }));
}

// Chokepoint for syncing a hub's name+icon+capabilities from its /info into
// both the live session and the localStorage SavedHub — used by the
// post-admin-save sync, the hub_updated WS handler, and the loadHubData
// self-heal, so none of them re-implement the fetch. Returns the fetched info
// (incl. timezone, read by loadHubData) or null if the hub has no session or
// the fetch failed.
//
// Capabilities ride along here rather than in their own fetch: this already
// runs on connect and on every hub_updated, which is exactly when what a hub
// can do could have changed (it was restarted onto a new version).
export async function refreshHubInfo(
  hubIdIn: string,
): Promise<{
  name: string;
  icon: string | null;
  timezone: string | null;
  capabilities: string[];
  version: string | null;
} | null> {
  let hub_id = hubIdIn;
  const s = getSession(hub_id);
  if (!s) return null;
  try {
    const info = await rawFetch(`${s.hub_url}/info`).then(
      (r) => r.json() as Promise<InfoResponse & { timezone?: string | null }>,
    );
    const capabilities = info.capabilities ?? [];

    if (isReinstalled(info, hub_id)) {
      await forgetReinstalledHub(hub_id, s.hub_url, s.hub_name);
      return null;
    }

    // Identity first, address second: a rotation renames the hub we are
    // holding, and everything below this line is filed under that name.
    hub_id = followKeyRotation(info, hub_id);

    // Follow the hub if it has moved. A path-hosted hub lives at an
    // owner-chosen name that can change, and `canonical_url` is how it tells
    // us the current one — so a rename costs nobody their session.
    //
    // Safe because we are keyed on the pubkey: we only change *where* we look,
    // never who we believe we are talking to, and only once the new address
    // presents the same key.
    const movedTo = await verifiedMove(info, hub_id, s.hub_url);
    if (movedTo) {
      console.info(`[hubs] ${logKey(hub_id)} moved to ${movedTo}`);
      updateSavedHubUrl(hub_id, movedTo);
    }

    setSession(hub_id, {
      ...s,
      hub_url: movedTo ?? s.hub_url,
      hub_name: info.name,
      hub_icon: info.icon,
      capabilities,
      hub_version: info.version,
      landing: info.landing,
      theme: info.theme,
      languages: info.languages,
    });
    updateSavedHub(hub_id, info.name, info.icon);
    saveHubCapabilities(hub_id, capabilities, info.version);
    return {
      name: info.name,
      icon: info.icon,
      timezone: info.timezone ?? null,
      capabilities,
      version: info.version ?? null,
    };
  } catch {
    return null;
  }
}

/** The hub's `canonical_url` if it differs from where we are and the hub
 *  there presents the key we know this hub by; null otherwise. Without the
 *  check any hub could send its members to an address of its choosing. */
async function verifiedMove(info: InfoResponse, hub_id: string, currentUrl: string): Promise<string | null> {
  const target = info.canonical_url;
  if (!target || target === currentUrl || info.public_key !== hub_id) return null;
  try {
    const u = new URL(target);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    const there = await rawFetch(`${target}/info`).then((r) => r.json() as Promise<InfoResponse>);
    if (there.public_key === hub_id) return target;
  } catch {
    // Unreachable or not a hub: stay where we are.
  }
  console.warn(`[hubs] ${logKey(hub_id)} names ${target} as its address, but no hub with its key answers there — not following`);
  return null;
}

export function setActiveHub(hub_id: string): void {
  if (!getSession(hub_id)) throw new Error("Hub not connected");
  setActiveHubId(hub_id);
  saveActiveHubId(hub_id);
}

export async function removeHub(hub_id: string): Promise<void> {
  const s = getSession(hub_id);
  s?.ws?.close();
  const hubUrl = s?.hub_url ?? loadSavedHubs().find((h) => h.hub_id === hub_id)?.hub_url;
  if (hubUrl) forgetCertCopy(hubUrl);
  removeSession(hub_id);
  removeSavedHub(hub_id);
  clearToken(hub_id);

  if (getActiveHubId() === hub_id) {
    const remaining = allSessions();
    const next = remaining[0]?.hub_id ?? null;
    setActiveHubId(next);
    saveActiveHubId(next);
  }
}

export async function pingHub(hub_id: string): Promise<number> {
  const s = getSession(hub_id);
  if (!s) throw new Error("Hub not connected");
  const start = Date.now();
  await rawFetch(`${s.hub_url}/health`);
  return Date.now() - start;
}

// Re-authenticate the active hub presenting the stored subkey cert, refreshing
// the session token in place (the existing WebSocket stays valid). Called right
// after enabling multi-device so the hub records the master on this user's row
// immediately — a prerequisite for a newly paired device to resolve to the same
// canonical identity. No-op if the identity has no cert or no active hub.
export async function upgradeActiveHubIdentity(): Promise<void> {
  const identity = await loadIdentity();
  if (!identity?.subkey_cert) return;
  const hub_id = getActiveHubId();
  if (!hub_id) return;
  const s = getSession(hub_id);
  if (!s) return;

  const info: InfoResponse = await rawFetch(`${s.hub_url}/info`).then(
    (r) => r.json() as Promise<InfoResponse>,
  );
  const res = await authenticate(
    authBaseUrl(info, s.hub_url, identity.subkey_cert),
    publicKeyHex(identity.seed_hex),
    identity.seed_hex,
    identity.security_nonce,
    identity.security_level,
    undefined,
    identity.subkey_cert,
  );
  saveToken(hub_id, res.token, true);
  setSession(hub_id, { ...s, token: res.token, canonical_pubkey: res.canonicalPubkey || s.canonical_pubkey });
  if (
    res.canonicalPubkey &&
    res.canonicalPubkey !== publicKeyHex(identity.seed_hex) &&
    identity.canonical_pubkey !== res.canonicalPubkey
  ) {
    await saveIdentity({ ...identity, canonical_pubkey: res.canonicalPubkey });
  }
}

export async function reauthorizeHub(
  hub_id: string,
  handlers: WsHandlers,
): Promise<void> {
  const s = getSession(hub_id);
  if (!s) throw new Error("Hub not connected");

  const info: InfoResponse = await rawFetch(`${s.hub_url}/info`).then(
    (r) => r.json() as Promise<InfoResponse>,
  );
  if (isReinstalled(info, hub_id)) {
    await forgetReinstalledHub(hub_id, s.hub_url, s.hub_name);
    throw new Error("hub_reinstalled");
  }

  const identity = await loadIdentity();
  if (!identity) throw new Error("No identity");

  const seedHex = identity.seed_hex;
  const pubkeyHex = publicKeyHex(seedHex);
  const { token, scope, canonicalPubkey } = await authenticate(
    authBaseUrl(info, s.hub_url, identity.subkey_cert),
    pubkeyHex,
    seedHex,
    identity.security_nonce,
    identity.security_level,
    undefined,
    identity.subkey_cert,
  );

  s.ws?.close();
  // A fresh handshake landing back in "lobby" (e.g. min_security_level was
  // raised after the original join) must not reopen
  // the WS — that's exactly the reconnect storm this scope check prevents.
  const ws = scope === "lobby" ? null : new HubWebSocket(s.hub_url, token, hub_id, handlers);
  setSession(hub_id, { ...s, token, ws, scope, canonical_pubkey: canonicalPubkey || s.canonical_pubkey });
}

// Opens the hub's WebSocket for a session that was deliberately left
// disconnected because it was lobby-scoped (see addHub/reauthorizeHub).
// Called once /lobby/submit-pow reports promotion — the same token that was
// rejected moments ago is now valid for the WS, no re-auth needed.
export function connectHubWebSocket(hub_id: string, handlers: WsHandlers): void {
  const s = getSession(hub_id);
  if (!s || s.ws) return;
  const ws = new HubWebSocket(s.hub_url, s.token, hub_id, handlers);
  setSession(hub_id, { ...s, ws, scope: "member" });
}

// LAN invite fingerprint (lan-mode.md §5): compare the fingerprint the hub
// reports in /info with the one carried out-of-band in the invite URL.
// `undefined` expectedFingerprint means the invite carried none — always
// passes, so normal (non-LAN) hubs are unaffected.
//
// This is NOT a verification. A browser cannot see the certificate it was
// handed, and the value compared is one the hub reports about itself, so a
// man in the middle passes by repeating it. It only catches an invite pasted
// against the wrong hub, which is why a match is never shown as a success.
export async function verifyLanFingerprint(
  hub_url: string,
  expectedFingerprint: string | undefined,
): Promise<boolean> {
  if (!expectedFingerprint) return true;
  const info = await previewHubInfo(hub_url);
  return (info.lan_fingerprint ?? "").toLowerCase() === expectedFingerprint;
}

/** The public invite preview: how the hub looks and how busy it is. Null
 *  when the hub does not answer; fields a hub is too old to send are absent. */
export async function previewInvite(hub_url: string, code: string): Promise<{
  hub_name: string;
  description?: string | null;
  member_count?: number;
  online_count?: number;
  landing?: { image?: string; colors?: [string, string] };
} | null> {
  const url = hub_url.replace(/\/$/, "");
  const res = await rawFetch(`${url}/join/${encodeURIComponent(code)}`, { headers: { accept: "application/json" } });
  return res.ok ? res.json() : null;
}

export async function previewHubInfo(hub_url: string): Promise<{
  name: string;
  public_key: string;
  icon: string | null;
  welcome_label: string | null;
  welcome_invite_url: string | null;
  lan_fingerprint: string | null;
}> {
  const url = hub_url.replace(/\/$/, "");
  const info: InfoResponse = await rawFetch(`${url}/info`).then((r) => r.json() as Promise<InfoResponse>);
  return {
    name: info.name,
    public_key: info.public_key,
    icon: info.icon,
    welcome_label: info.welcome_label ?? null,
    welcome_invite_url: info.welcome_invite_url ?? null,
    lan_fingerprint: info.lan_fingerprint ?? null,
  };
}

/** A hub's join application, read before joining (join-forms.md), or null
 *  when it takes none. A failure to read it is also null: skipping the
 *  preview loses nothing, since the form is shown again on the pending
 *  screen after joining. */
export async function previewApplication(hub_url: string): Promise<Survey | null> {
  const url = hub_url.replace(/\/$/, "");
  try {
    const info: InfoResponse = await rawFetch(`${url}/info`).then((r) => r.json() as Promise<InfoResponse>);
    if (!info.capabilities?.includes("admission.application")) return null;
    return await rawFetch(`${url}/application`).then((r) => r.json() as Promise<Survey | null>);
  } catch {
    return null;
  }
}


// Reconnect to persisted hubs from localStorage on app load.
// A 429 or a 5xx says "not now"; every other failure says something about
// this hub. The distinction matters because the restore loop's fallback is to
// drop the hub, and a dropped hub with no session is a user staring at the
// welcome screen wondering where their communities went.
function isTransient(e: unknown): boolean {
  return e instanceof HubApiError && (e.status === 429 || e.status >= 500);
}

// Startup re-auth is not an edge case: the web client keeps its token in
// sessionStorage unless asked to remember it, so every page load authenticates
// again, and the hub's auth limiter is per-IP — shared with every other person
// behind the same address, and with every tab this one has open. Meeting a 429
// there is ordinary.
//
// The delays start at 2s because of arithmetic, not caution: a handshake is
// TWO limited requests (/auth/challenge then /auth/verify) and the bucket
// refills one token per second (hub rate_limit.rs). Waiting 1s buys exactly
// one token, the challenge spends it, and verify meets an empty bucket again —
// so a 1s retry against a drained limiter cannot succeed however many times it
// runs. That is not a hypothesis: a CI trace shows 200/429, wait 1s, 200/429,
// wait 2s, 429, give up.
const RESTORE_RETRY_DELAYS_MS = [2000, 4000, 8000];

async function authenticateForRestore(
  ...args: Parameters<typeof authenticate>
): Promise<Awaited<ReturnType<typeof authenticate>>> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await authenticate(...args);
    } catch (e) {
      if (attempt >= RESTORE_RETRY_DELAYS_MS.length || !isTransient(e)) throw e;
      await new Promise((r) => setTimeout(r, RESTORE_RETRY_DELAYS_MS[attempt]));
    }
  }
}

export async function restorePersistedHubs(handlers: WsHandlers): Promise<Hub[]> {
  const { loadSavedHubs, loadToken, loadActiveHubId } = await import("../storage");
  const saved = loadSavedHubs();
  const result: Hub[] = [];

  const identity = await loadIdentity();
  if (!identity) return [];

  const seedHex = identity.seed_hex;
  const pubkeyHex = publicKeyHex(seedHex);
  const savedActiveId = loadActiveHubId();
  // Every saved hub, including one that no longer lets us in: the read is
  // public, and a hub that removed us answers without its certificates, so
  // the copy stops claiming them (Wavvon-clients#565).
  const certSubject = identity.subkey_cert?.master_pubkey ?? pubkeyHex;
  for (const hub of saved) void refreshCertCopy(hub.hub_url, certSubject, pubkeyHex);

  for (const hub of saved) {
    try {
      let token = loadToken(hub.hub_id);
      // Cached tokens don't carry a scope, so it has to be re-probed on
      // every restore — a stale "member" assumption for a cached lobby
      // token would open a WS the hub immediately rejects.
      let scope: "member" | "lobby" = "member";
      let canonical: string | undefined;
      if (!token) {
        const hubInfo: InfoResponse = await rawFetch(`${hub.hub_url}/info`).then(
          (r) => r.json() as Promise<InfoResponse>,
        );
        if (isReinstalled(hubInfo, hub.hub_id)) {
          await forgetReinstalledHub(hub.hub_id, hub.hub_url, hub.hub_name);
          continue;
        }
        // This branch re-authenticates from scratch, which is exactly where an
        // unfollowed rotation would file the same hub a second time.
        hub.hub_id = followKeyRotation(hubInfo, hub.hub_id);
        const authRes = await authenticateForRestore(
          authBaseUrl(hubInfo, hub.hub_url, identity.subkey_cert),
          pubkeyHex,
          seedHex,
          identity.security_nonce,
          identity.security_level,
          undefined,
          identity.subkey_cert,
        );
        token = authRes.token;
        scope = authRes.scope;
        canonical = authRes.canonicalPubkey || undefined;
        if (
          identity.subkey_cert &&
          authRes.canonicalPubkey &&
          authRes.canonicalPubkey !== pubkeyHex &&
          identity.canonical_pubkey !== authRes.canonicalPubkey
        ) {
          await saveIdentity({ ...identity, canonical_pubkey: authRes.canonicalPubkey });
        }
        saveToken(hub.hub_id, token, hub.remember_token);
      } else {
        scope = await probeSessionScope(hub.hub_url, token);
      }

      const ws = scope === "lobby" ? null : new HubWebSocket(hub.hub_url, token, hub.hub_id, handlers);
      setSession(hub.hub_id, {
        hub_id: hub.hub_id,
        hub_url: hub.hub_url,
        hub_pubkey: hub.hub_id,
        hub_name: hub.hub_name,
        hub_icon: hub.hub_icon,
        token,
        ws,
        scope,
        // Last known, from localStorage — this path deliberately skips /info
        // when a cached token makes it unnecessary, so seeding from the saved
        // list is the only way the UI is right before loadHubData's
        // refreshHubInfo lands. `undefined` (hub saved by an older build)
        // stays undefined so hubSupports() falls through to the saved record
        // rather than caching an empty list as fact.
        capabilities: hub.capabilities,
        hub_version: hub.hub_version,
        canonical_pubkey: canonical,
      });
      if (scope !== "lobby") applySavedCrest(hub.hub_url);

      result.push({
        hub_id: hub.hub_id,
        hub_name: hub.hub_name,
        hub_url: hub.hub_url,
        hub_icon: hub.hub_icon,
        is_active: hub.hub_id === savedActiveId,
      });
    } catch (e) {
      // Skip a hub we cannot reach on startup -- but say which, and why. A
      // silent drop here is indistinguishable from never having joined it,
      // and it is the only thing the user is shown: no session, no hub in the
      // list, and if it was the only one, the welcome screen back.
      const refusal = e instanceof HubApiError ? classifyHubRefusal(e.status, e.message) : null;
      if (refusal) {
        // The hub answered and said no. Dropping it would read as "never
        // joined"; keep it listed so the shell can show the reason.
        setSession(hub.hub_id, {
          hub_id: hub.hub_id,
          hub_url: hub.hub_url,
          hub_pubkey: hub.hub_id,
          hub_name: hub.hub_name,
          hub_icon: hub.hub_icon,
          token: "",
          ws: null,
          refusal,
          capabilities: hub.capabilities,
          hub_version: hub.hub_version,
        });
        result.push({
          hub_id: hub.hub_id,
          hub_name: hub.hub_name,
          hub_url: hub.hub_url,
          hub_icon: hub.hub_icon,
          is_active: hub.hub_id === savedActiveId,
        });
      }
      console.warn(`[restore] skipping ${hub.hub_url}:`, e);
    }
  }

  if (savedActiveId && getSession(savedActiveId)) {
    setActiveHubId(savedActiveId);
  } else if (result.length > 0) {
    setActiveHubId(result[0].hub_id);
  }

  return result;
}

/** Leave a hub for real: the hub clears this identity's profile and roles
 *  (`DELETE /me`), then the client forgets it locally like any removal.
 *
 *  Distinct from `removeHub`, which only forgets. Gated on the `hub.leave`
 *  capability at the call site — a hub without it answers 404, and offering
 *  the action there would leave someone believing they left.
 *
 *  Ordering matters on failure: the hub goes first, and a rejection (the owner
 *  gets 409) leaves the client untouched, so a refused leave is not silently
 *  half-done. */
export async function leaveHub(hub_id: string): Promise<void> {
  const s = getSession(hub_id);
  if (!s) throw new Error("Hub not connected");
  const res = await rawFetch(`${s.hub_url}/me`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${s.token}` },
  });
  if (!res.ok) throw new Error(await res.text());
  await removeHub(hub_id);
}
