import { roomIsOn } from "../voiceRoom";
import { hubCall, hubCallWithToken, HubApiError } from "../http";
import { readInfo, readPublic } from "../publicHub";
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
import { loadIdentity } from "../../identity/store";
import { loginIdentity } from "../hubClients";
import { type HubLanding, classifyHubRefusal, type ChallengePrompt, type ChallengeResult } from "@wavvon/core";
import { HubIdentityChangedError, rotationAppliesTo, type HubKeyRotation, type WavvonClient } from "@wavvon/sdk";
import type { Hub } from "@shared/types";
import type { Survey } from "@wavvon/ui";
import { probeSessionScope } from "./lobby";
import { hubClient, loginToHub, readHubInfo, type HubTokenResult } from "./hubAuth";
import { forgetCertCopy, refreshCertCopy } from "./certifications";
import { applySavedCrest } from "./crest";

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
  /** SHA-256 hex of the LAN self-signed cert, present when lan_tls === "self". */
  lan_fingerprint?: string | null;
  /** Present while a key rotation's transition window is open: the old key's
   * signed endorsement of the new one. See `followKeyRotation`. */
  rotation?: HubKeyRotation | null;
}

/**
 * How much of a pubkey a log line carries. Enough to recognise which hub a
 * message is about, short enough to stay readable — never used to compare or
 * match anything, only to print.
 */
const LOG_KEY_CHARS = 8;
const logKey = (key: string): string => key.slice(0, LOG_KEY_CHARS);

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
  return moveToRotatedKey(hub_id, info.public_key);
}

function moveToRotatedKey(hub_id: string, newId: string): string {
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
  return readPublic<ChallengePrompt>(hubUrl, (h) => h.GET("/challenge/new", { params: { query: { pubkey } } }));
}

export async function submitAdmissionChallenge(
  hubUrl: string,
  id: string,
  pubkey: string,
  answer: string | null,
): Promise<ChallengeResult> {
  return readPublic<ChallengeResult>(hubUrl, (h) => h.POST("/challenge/verify", { body: { id, pubkey, answer: answer ?? undefined } }));
}

export async function addHub(
  hub_url: string,
  handlers: WsHandlers,
  opts?: { invite_code?: string; rememberMe?: boolean; challenge_token?: string },
): Promise<Hub> {
  const url = hub_url.replace(/\/$/, "");

  const identity = await loadIdentity();
  if (!identity) throw new Error("No identity — generate one first");

  const login = await loginIdentity(identity);
  const client = hubClient({
    hubUrl: url,
    identity: login,
    inviteCode: opts?.invite_code,
    challengeToken: opts?.challenge_token,
  });
  const info = await readHubInfo<InfoResponse>(client);
  // Whether this join needs the admission challenge is the hub's call — it
  // waives it for a member and for a named invite — so ask by trying, and
  // offer the challenge only when it says so. The refusal comes before the
  // hub writes anything, so the retry starts clean.
  const res = await loginToHub(client).catch((e: unknown) => {
    if (!opts?.challenge_token && isChallengeRequired(e)) {
      // The hub binds the token to the key /auth/verify presents, which is
      // this device's own subkey — not the identity id.
      throw new ChallengeRequiredError(url, login.keys.publicKey);
    }
    throw e;
  });
  const token = res.token;
  const scope = res.scope;
  const canonical = res.canonicalPubkey || undefined;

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
  void refreshCertCopy(url, identity.id, identity.id);

  const isActive = getActiveHubId() === info.public_key;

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
  await hubCall((rest) => rest.POST("/join/{code}", { params: { path: { code } } }));
}

/** Back into a hub that has turned this identity away: sign in again with the
 *  invite. `redeemInvite` cannot do it, since it needs the session the hub has
 *  just closed. */
export async function rejoinHub(hub_id: string, code: string, handlers: WsHandlers): Promise<void> {
  const refused = getSession(hub_id);
  if (!refused) throw new Error("Hub not connected");
  const rememberMe = loadSavedHubs().find((h) => h.hub_id === hub_id)?.remember_token;
  await addHub(refused.hub_url, handlers, { invite_code: code, rememberMe });
  refused.ws?.close();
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
    const info = await readInfo<InfoResponse & { timezone?: string | null }>(s.hub_url);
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

    // As it is now: removed, or signed in again, while this was asked.
    const now = getSession(hub_id);
    if (!now) return null;
    setSession(hub_id, {
      ...now,
      hub_url: movedTo ?? now.hub_url,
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
    const there = await readInfo<InfoResponse>(target);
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
  // Out of the sessions first: a socket closing is a lost hub only while we have one there.
  removeSession(hub_id);
  s?.ws?.close();
  const hubUrl = s?.hub_url ?? loadSavedHubs().find((h) => h.hub_id === hub_id)?.hub_url;
  if (hubUrl) forgetCertCopy(hubUrl);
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
  await readPublic(s.hub_url, (h) => h.GET("/health"));
  return Date.now() - start;
}

export async function reauthorizeHub(
  hub_id: string,
  handlers: WsHandlers,
): Promise<void> {
  const s = getSession(hub_id);
  if (!s) throw new Error("Hub not connected");

  const identity = await loadIdentity();
  if (!identity) throw new Error("No identity");

  const client = hubClient({ hubUrl: s.hub_url, identity: await loginIdentity(identity), hubPublicKey: hub_id });
  try {
    await readHubInfo<InfoResponse>(client);
  } catch (e) {
    if (e instanceof HubIdentityChangedError) {
      await forgetReinstalledHub(hub_id, s.hub_url, s.hub_name);
      throw new Error("hub_reinstalled");
    }
    throw e;
  }
  // A room on this socket ends with it. The SDK is reconnecting already and
  // joins the room again.
  if (roomIsOn(s.hub_url) && s.ws?.isRetrying()) return;
  const { token, scope, canonicalPubkey } = await loginToHub(client).catch((e: unknown) => {
    // Silent since the start, and now it answers no: say that instead.
    const refusal = e instanceof HubApiError ? classifyHubRefusal(e.status, e.message) : null;
    const now = getSession(hub_id);
    if (refusal && now?.token === "") setSession(hub_id, { ...now, refusal });
    throw e;
  });
  // Removed while it was signing in.
  if (!getSession(hub_id)) return;

  s.ws?.close();
  // A fresh handshake landing back in "lobby" (e.g. min_security_level was
  // raised after the original join) must not reopen
  // the WS — that's exactly the reconnect storm this scope check prevents.
  const ws = scope === "lobby" ? null : new HubWebSocket(s.hub_url, token, hub_id, handlers);
  setSession(hub_id, { ...s, token, ws, scope, refusal: undefined, canonical_pubkey: canonicalPubkey || s.canonical_pubkey });
}

export function reconnectHubWebSocket(hub_id: string): void {
  getSession(hub_id)?.ws?.reconnectNow();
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

interface InvitePreview {
  hub_name: string;
  description?: string | null;
  member_count?: number;
  online_count?: number;
  landing?: { image?: string; colors?: [string, string] };
}

/** The public invite preview: how the hub looks and how busy it is. Null
 *  when the hub does not answer; fields a hub is too old to send are absent. */
export async function previewInvite(hub_url: string, code: string): Promise<InvitePreview | null> {
  const url = hub_url.replace(/\/$/, "");
  return readPublic<InvitePreview>(url, (h) => h.GET("/join/{code}", { params: { path: { code } }, headers: { accept: "application/json" } }));
}

export async function previewHubInfo(hub_url: string): Promise<{
  name: string;
  public_key: string;
  icon: string | null;
  lan_fingerprint: string | null;
}> {
  const url = hub_url.replace(/\/$/, "");
  const info = await readInfo<InfoResponse>(url);
  return {
    name: info.name,
    public_key: info.public_key,
    icon: info.icon,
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
    const info = await readInfo<InfoResponse>(url);
    if (!info.capabilities?.includes("admission.application")) return null;
    return await readPublic<Survey | null>(url, (h) => h.GET("/application"));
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

async function authenticateForRestore(client: WavvonClient): Promise<HubTokenResult> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await loginToHub(client);
    } catch (e) {
      if (attempt >= RESTORE_RETRY_DELAYS_MS.length || !isTransient(e)) throw e;
      await new Promise((r) => setTimeout(r, RESTORE_RETRY_DELAYS_MS[attempt]));
    }
  }
}

/** How long the start waits for every hub: once one of them is in, and while
 *  none is. The second leaves room for a rate-limited sign-in to go through. */
const PATIENCE_WITH_ONE_MS = 3000;
const PATIENCE_WITH_NONE_MS = 15_000;

/** The hub said no, or did not answer. Dropping it would read as "never
 *  joined": it stays listed, with the reason or as unreachable, and the socket
 *  signs in again once the hub is back. */
function listWithoutSession(hub: SavedHub, e: unknown, handlers: WsHandlers): void {
  const refusal = e instanceof HubApiError ? classifyHubRefusal(e.status, e.message) : null;
  setSession(hub.hub_id, {
    hub_id: hub.hub_id,
    hub_url: hub.hub_url,
    hub_pubkey: hub.hub_id,
    hub_name: hub.hub_name,
    hub_icon: hub.hub_icon,
    token: "",
    ws: refusal ? null : new HubWebSocket(hub.hub_url, "", hub.hub_id, handlers),
    refusal: refusal ?? undefined,
    capabilities: hub.capabilities,
    hub_version: hub.hub_version,
  });
  console.warn(`[restore] no session with ${hub.hub_url}:`, e);
}

export async function restorePersistedHubs(handlers: WsHandlers): Promise<Hub[]> {
  const { loadSavedHubs, loadToken, loadActiveHubId } = await import("../storage");
  const saved = loadSavedHubs();

  const identity = await loadIdentity();
  if (!identity) return [];

  const login = await loginIdentity(identity);
  const savedActiveId = loadActiveHubId();
  // Every saved hub, including one that no longer lets us in: the read is
  // public, and a hub that removed us answers without its certificates, so
  // the copy stops claiming them (Wavvon-clients#565).
  for (const hub of saved) void refreshCertCopy(hub.hub_url, identity.id, identity.id);

  const restoreOne = async (hub: SavedHub, givenUp: () => boolean): Promise<boolean> => {
    try {
      let token = loadToken(hub.hub_id);
      // Cached tokens don't carry a scope, so it has to be re-probed on
      // every restore — a stale "member" assumption for a cached lobby
      // token would open a WS the hub immediately rejects.
      let scope: "member" | "lobby" = "member";
      let canonical: string | undefined;
      if (token) {
        const probed = await probeSessionScope(hub.hub_url, token);
        // Signing in again tells at once whether the hub still wants us; the
        // socket would only find out after its retries.
        if (probed === "ended") token = null;
        else scope = probed;
      }
      if (!token) {
        // This branch re-authenticates from scratch, which is exactly where an
        // unfollowed rotation would file the same hub a second time.
        const client = hubClient({
          hubUrl: hub.hub_url,
          identity: login,
          hubPublicKey: hub.hub_id,
          onHubKeyRotation: (oldId, newId) => {
            hub.hub_id = moveToRotatedKey(oldId, newId);
          },
        });
        try {
          await readHubInfo<InfoResponse>(client);
        } catch (e) {
          if (!(e instanceof HubIdentityChangedError)) throw e;
          await forgetReinstalledHub(hub.hub_id, hub.hub_url, hub.hub_name);
          return false;
        }
        const authRes = await authenticateForRestore(client);
        token = authRes.token;
        scope = authRes.scope;
        canonical = authRes.canonicalPubkey || undefined;
        saveToken(hub.hub_id, token, hub.remember_token);
      }

      // Its socket is already trying on its own.
      if (givenUp()) return true;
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

      return true;
    } catch (e) {
      if (!givenUp()) listWithoutSession(hub, e, handlers);
      return true;
    }
  };

  // All at once: one that never answers must not keep the others off screen.
  // After a while whoever is in shows, and the rest are listed as not
  // answering while their sockets go on trying.
  const kept = new Map<string, boolean>();
  let over = false;
  const tries = saved.map(async (hub) => {
    const keep = await restoreOne(hub, () => over);
    if (!over) kept.set(hub.hub_url, keep);
  });
  const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
  const first = Promise.race(saved.map(async (hub, i) => {
    await tries[i];
    if (!getSession(hub.hub_id)?.token) await Promise.all(tries);
  }));
  await Promise.race([
    Promise.all(tries),
    Promise.all([pause(PATIENCE_WITH_ONE_MS), first]),
    pause(PATIENCE_WITH_NONE_MS),
  ]);
  over = true;
  const result: Hub[] = [];
  for (const hub of saved) {
    if (kept.get(hub.hub_url) === false) continue;
    if (!kept.has(hub.hub_url)) {
      listWithoutSession(hub, new Error("no answer yet"), handlers);
      handlers.onStatusChange?.(false, hub.hub_id);
    }
    result.push({
      hub_id: hub.hub_id,
      hub_name: hub.hub_name,
      hub_url: hub.hub_url,
      hub_icon: hub.hub_icon,
      is_active: hub.hub_id === savedActiveId,
    });
  }

  if (savedActiveId && getSession(savedActiveId)) {
    setActiveHubId(savedActiveId);
  } else if (result.length > 0) {
    setActiveHubId(result[0].hub_id);
  }

  return result;
}

/** Leave a hub for real: the hub clears this identity's profile and roles
 *  (`DELETE /me`). The caller then forgets the hub locally like any removal.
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
  await hubCallWithToken(s.hub_url, s.token, (rest) => rest.DELETE("/me"));
}
