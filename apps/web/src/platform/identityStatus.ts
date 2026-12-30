import {
  DeviceDetachedError,
  WavvonClient,
  type HistoryMessage,
  fromEveryHub,
  getEarlierRecoveryPolicies,
  getRecoveryPolicy,
  recoveryPolicyHash,
  getRecoveryRequest,
  HubError,
  listRecoveryRequests,
  parsePasskeyDatum,
  type ControlChain,
  type DeviceEvent,
  type Devices,
  type FriendGuardian,
  type RecoveryPolicy,
  recoveryCancellable,
  type RecoveryRequestView,
  type IdentityKeys,
  deviceFingerprint,
} from "@wavvon/sdk";
import type {
  FriendApprovalView,
  GuardianKind,
  GuardianView,
  IdentityNotice,
  IdentityStatus,
  RecoveryPolicyView,
  PendingRecoveryView,
} from "@wavvon/ui";
import { readsAgain, RECOVERY_QUEUE_CHANGED, systemNotice } from "@wavvon/ui";
import i18n from "@wavvon/i18n";
import { identityDb, identityKeys, KEY_STORE, loadIdentity, onAccountsChanged } from "../identity/store";
import { getScoped, setScoped } from "../utils/accountScope";
import { recordDeviceEvent } from "./commands/dms";
import { listHubs } from "./commands/hubs";
import { answeringFirst, homeHubSession, isDown, listOwnDevices, NotOnHomeHubError, onHubDown, readOwnHomeHubs, refreshOwnControl, resetOwnHomeHubs } from "./commands/identity";
import { clientForToken, loginIdentity, SESSION_RETRY } from "./hubClients";
import { retireDetachedSelf, retireIfDetachedWhileAway, runOwnDeviceDuties } from "./deviceDuties";
import { keyStoreFor } from "./keyStore";
import { loadSavedHubs } from "./storage";
import { activeKeyStore } from "./keyStore";

// The identity as every screen reads it (identity-control-ux.md §2-§6): the
// home hubs, the recovery policy, recoveries running, who the master is, and
// the notices each device shows once. One copy per page, refreshed on the
// events that change it; the settings dot, the banners and the Identity &
// recovery page all read this.

const CALL = { retry: SESSION_RETRY };
const NOTICES_KEY = "wavvon.identityNotices";
const APPROVALS_KEY = "wavvon.friendApprovals";
const GUARDIANS_KEY = "wavvon.recoveryGuardians";
const POLICY_SEQ_KEY = "wavvon.recoveryPolicySeq";
const POLICY_MISSED_KEY = "wavvon.recoveryPolicyMissed";

/** The home hubs that did not take the policy just signed (#1061). */
export function rememberPolicyMissed(sequence: number, hubs: string[]): void {
  setScoped(POLICY_MISSED_KEY, JSON.stringify({ sequence, hubs }));
}

function policyMissed(sequence: number): string[] {
  try {
    const m = JSON.parse(getScoped(POLICY_MISSED_KEY) ?? "null") as { sequence: number; hubs: string[] } | null;
    return m?.sequence === sequence ? m.hubs : [];
  } catch {
    return [];
  }
}

const POLICY_RESEND_KEY = "wavvon.recoveryPolicyResend";

/** The policy just signed here and the friend table it needs, until every home hub holds them. */
export function keepPolicy(policy: RecoveryPolicy, friends: FriendGuardian[]): void {
  setScoped(POLICY_RESEND_KEY, JSON.stringify({ policy, friends }));
}

/** What `keepPolicy` kept. A policy the control chain does not carry is no policy. */
export function keptPolicy(chain: ControlChain): { policy: RecoveryPolicy | null; friends?: FriendGuardian[] } {
  const { policy, friends } = JSON.parse(getScoped(POLICY_RESEND_KEY) ?? "{}") as { policy?: RecoveryPolicy; friends?: FriendGuardian[] };
  return { policy: policy && chain.anchorsPolicy(recoveryPolicyHash(policy)) ? policy : null, friends };
}

let resendPolicy: ((hubs: string[]) => Promise<void>) | null = null;
/** How a home hub left behind gets the current policy again: set by the recovery commands. */
export function setPolicyResender(fn: (hubs: string[]) => Promise<void>): void {
  resendPolicy = fn;
}
let resending = false;

let restoreFriends: ((policy: RecoveryPolicy, hubs: string[]) => Promise<void>) | null = null;
/** How the friends a policy names are read back from the home hubs: set by the recovery commands. */
export function setFriendRestorer(fn: (policy: RecoveryPolicy, hubs: string[]) => Promise<void>): void {
  restoreFriends = fn;
}

/** The highest recovery policy sequence this identity has been seen at. */
export function knownPolicySeq(): number {
  return Number(getScoped(POLICY_SEQ_KEY) ?? 0) || 0;
}

/** A hub that left the home hubs keeps an older policy: the next one signed
 *  is numbered above every policy seen, so the sequence never goes back. */
export function rememberPolicySeq(sequence: number): void {
  if (sequence > knownPolicySeq()) setScoped(POLICY_SEQ_KEY, String(sequence));
}

let status: IdentityStatus | null = null;
const listeners = new Set<(s: IdentityStatus | null) => void>();

export function currentIdentityStatus(): IdentityStatus | null {
  return status;
}

export function onIdentityStatus(fn: (s: IdentityStatus | null) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** When `readsAgain` asks for it. Longer than a hub found down is passed over. */
const READ_AGAIN_MS = 35_000;
let readAgain: ReturnType<typeof setTimeout> | undefined;

function publish(next: IdentityStatus | null): void {
  status = next;
  clearTimeout(readAgain);
  if (readsAgain(next)) {
    readAgain = setTimeout(() => void refreshIdentityStatus().catch(() => undefined), READ_AGAIN_MS);
  }
  for (const fn of listeners) fn(next);
}

// ---- the guardians' notes, riding the synced prefs blob ----

export interface GuardianNote {
  label?: string;
  place?: string;
  addedAt?: number;
  friendId?: string;
}

export function guardianNotes(): Record<string, GuardianNote> {
  try {
    return JSON.parse(getScoped(GUARDIANS_KEY) ?? "{}") as Record<string, GuardianNote>;
  } catch {
    return {};
  }
}

export function saveGuardianNotes(notes: Record<string, GuardianNote>): void {
  setScoped(GUARDIANS_KEY, JSON.stringify(notes));
}

// ---- notices shown once on this device ----

function readList<T>(key: string): T[] {
  try {
    return JSON.parse(getScoped(key) ?? "[]") as T[];
  } catch {
    return [];
  }
}

export function addIdentityNotice(notice: IdentityNotice): void {
  const before = readList<IdentityNotice>(NOTICES_KEY);
  // A second unlink before the first banner was read adds to it, never hides it.
  if (notice.kind === "devices_unlinked") {
    const prev = before.find((n) => n.kind === "devices_unlinked");
    if (prev?.kind === "devices_unlinked") notice = { ...notice, labels: [...new Set([...prev.labels, ...notice.labels])] };
  }
  // An idle warning about a device that is now gone says nothing any more.
  const gone = notice.kind === "devices_unlinked" ? new Set(notice.labels) : null;
  // One admin notice per hub, one guardian answer per friend; every other
  // kind keeps its newest only.
  const otherHub = (n: IdentityNotice) => n.kind === "recovery_admin_pending" && notice.kind === "recovery_admin_pending" && n.hubId !== notice.hubId;
  const otherFriend = (n: IdentityNotice) => n.kind === "guardian_answered" && notice.kind === "guardian_answered" && n.name !== notice.name;
  const list = before.filter((n) => (n.kind !== notice.kind || n.kind === "idle_warning" || otherHub(n) || otherFriend(n)) && !(gone && n.kind === "idle_warning" && gone.has(n.label)));
  setScoped(NOTICES_KEY, JSON.stringify([...list, notice].slice(-20)));
  if (status) publish({ ...status, notices: readList<IdentityNotice>(NOTICES_KEY) });
}

/** A device of this identity is gone: its idle warning goes with it. */
function dropIdleWarning(label: string): void {
  const before = readList<IdentityNotice>(NOTICES_KEY);
  const list = before.filter((n) => !(n.kind === "idle_warning" && n.label === label));
  if (list.length === before.length) return;
  setScoped(NOTICES_KEY, JSON.stringify(list));
  if (status) publish({ ...status, notices: list });
}

export function dismissIdentityNotice(id: string): void {
  setScoped(NOTICES_KEY, JSON.stringify(readList<IdentityNotice>(NOTICES_KEY).filter((n) => n.id !== id)));
  if (status) publish({ ...status, notices: readList<IdentityNotice>(NOTICES_KEY) });
}

/** A signed policy holds the friends who accepted: their "add them to finish" notices are done. */
export function dropAcceptedGuardianNotices(): void {
  setScoped(NOTICES_KEY, JSON.stringify(readList<IdentityNotice>(NOTICES_KEY).filter((n) => !(n.kind === "guardian_answered" && n.accepted))));
  if (status) publish({ ...status, notices: readList<IdentityNotice>(NOTICES_KEY) });
}

// ---- friends' recoveries waiting for this user ----

export interface StoredApproval extends FriendApprovalView {
  requestId: string;
  factorId: string;
  salt: string;
}

export function pendingApprovals(): StoredApproval[] {
  return readList<StoredApproval>(APPROVALS_KEY);
}


const ANSWERED_KEY = "wavvon.friendApprovalsAnswered";

/** The friend's hub sends an open request on every connection (Wavvon-server#758):
 *  one approved, declined or dismissed here must not come back. */
export function dropApproval(requestHash: string): void {
  setScoped(ANSWERED_KEY, JSON.stringify([...readList<string>(ANSWERED_KEY).filter((h) => h !== requestHash), requestHash].slice(-50)));
  setScoped(APPROVALS_KEY, JSON.stringify(pendingApprovals().filter((a) => a.requestHash !== requestHash)));
  if (status) publish({ ...status, approvals: pendingApprovals() });
}

function rememberApproval(a: StoredApproval): void {
  const list = pendingApprovals().filter((x) => x.requestHash !== a.requestHash);
  setScoped(APPROVALS_KEY, JSON.stringify([...list, a]));
  if (status) publish({ ...status, approvals: pendingApprovals() });
}

/** What the hub running a request says of it: "answered" when another device
 *  of this user approved it, "open" when the hub does not answer. */
async function approvalState(a: StoredApproval): Promise<{ state: "open" | "answered" | "over"; fingerprint?: string }> {
  try {
    const v = await getRecoveryRequest(a.runningHubUrl, a.identityId, a.requestId, CALL);
    if (v.state !== "open") return { state: "over" };
    return { state: v.proven_factor_ids.includes(a.factorId) ? "answered" : "open", fingerprint: deviceFingerprint(v.request.new_controller) };
  } catch (e) {
    return { state: e instanceof HubError && e.status === 404 ? "over" : "open" };
  }
}

/** A request the hub sent, live or because this app was closed when it came. */
async function takeApproval(a: StoredApproval, friendId: string): Promise<void> {
  if (!pendingApprovals().some((p) => p.requestHash === a.requestHash)) {
    const { state, fingerprint } = await approvalState(a);
    if (state !== "open") return;
    // The account may have been switched meanwhile, and another tab may have answered.
    if ((await loadIdentity())?.id !== friendId || readList<string>(ANSWERED_KEY).includes(a.requestHash)) return;
    rememberApproval({ ...a, fingerprint });
    systemNotice(i18n.t("push.recovery_approval"), `recovery_approval:${a.requestHash}`);
  }
  // A new request often replaces one shown before.
  await refreshIdentityStatus();
}

/** Asks the hub running each request whether it is still open: a guardian is
 *  told when one starts, never when it ends. */
async function checkApprovals(): Promise<void> {
  const open = pendingApprovals().filter((a) => !a.over);
  if (!open.length) return;
  const learnt = new Map<string, Partial<StoredApproval>>();
  await Promise.all(open.map(async (a) => {
    const { state, fingerprint } = await approvalState(a);
    if (state === "over") learnt.set(a.requestHash, { over: true });
    else if (state === "answered") dropApproval(a.requestHash);
    else if (fingerprint && !a.fingerprint) learnt.set(a.requestHash, { fingerprint });
  }));
  if (learnt.size) setScoped(APPROVALS_KEY, JSON.stringify(pendingApprovals().map((a) => ({ ...a, ...learnt.get(a.requestHash) }))));
}

// ---- reading the state ----

function policyView(policy: RecoveryPolicy, unreachable: Set<string>, behindHubs: string[]): RecoveryPolicyView {
  const notes = guardianNotes();
  const urlOf = new Map(policy.home_hubs.map((h) => [h.hub_pubkey, h.url]));
  const guardians: GuardianView[] = policy.factors.map((f) => {
    const note = notes[f.factor_id] ?? {};
    const view: GuardianView = { factorId: f.factor_id, kind: f.kind, label: note.label, place: note.place, addedAt: note.addedAt, friendId: note.friendId };
    if (f.kind === "passkey") {
      const hubs = f.public_data.map((d) => {
        try {
          return urlOf.get(parsePasskeyDatum(d).hub_pubkey) ?? "";
        } catch {
          return "";
        }
      }).filter(Boolean);
      view.passkeyHubs = hubs;
      view.unreachableHubs = hubs.filter((h) => unreachable.has(h));
    }
    if (f.kind === "admin" && f.admin_hub) view.adminHubUrl = urlOf.get(f.admin_hub);
    return view;
  });
  rememberPolicySeq(policy.sequence);
  return {
    threshold: policy.threshold,
    waitDays: Math.round(policy.wait_seconds / 86_400),
    guardians,
    homeHubs: policy.home_hubs.map((h) => h.url),
    issuedAt: policy.issued_at,
    behindHubs,
  };
}

function kindsOf(policy: RecoveryPolicy | null, ids: string[]): GuardianKind[] {
  return ids.map((id) => policy?.factors.find((f) => f.factor_id === id)?.kind).filter((k): k is GuardianKind => !!k);
}

function recoveryView(v: RecoveryRequestView, policy: RecoveryPolicy | null, runningHub: string): PendingRecoveryView {
  return {
    requestId: v.request.request_id,
    requestHash: v.request_hash,
    runningHub,
    deviceLabel: v.request.device_label,
    openedAt: v.request.opened_at,
    waitEndsAt: v.wait_ends_at ?? null,
    provenKinds: kindsOf(policy, v.proven_factor_ids),
    locked: v.locked,
    cancellable: recoveryCancellable(v),
    earlier: !!v.earlier,
  };
}

let reading: Promise<IdentityStatus | null> | null = null;
let next: Promise<IdentityStatus | null> | null = null;

/** Reads everything again and tells every screen. A call during a read gets the
 *  one after it, shared with the others that wait: the running one may have
 *  started before the change the caller made. */
export function refreshIdentityStatus(): Promise<IdentityStatus | null> {
  if (!reading) {
    reading = read().finally(() => { reading = null; });
    return reading;
  }
  next ??= reading.catch(() => null).then(() => {
    next = null;
    return refreshIdentityStatus();
  });
  return next;
}

/** A recovery on another device (or an unlink) ended this one: said once, and
 *  its device layer stays stopped. The hubs close its sessions before any
 *  event can reach it, so only the chain tells. */
function giveUpIfCutOff(keys: IdentityKeys): boolean {
  if (keys.chain.verifyCert(keys.subkeyCert)) return false;
  if (!getScoped(relinkKey(keys.publicKey))) {
    setScoped(relinkKey(keys.publicKey), "1");
    stopIdentityLayer();
    addIdentityNotice({ id: crypto.randomUUID(), kind: "device_detached" });
  }
  return true;
}

async function read(): Promise<IdentityStatus | null> {
  if (!(await loadIdentity())) {
    publish(null);
    return null;
  }
  await refreshOwnControl().catch(() => undefined);
  const rec = await loadIdentity();
  if (!rec) {
    publish(null);
    return null;
  }
  const keys = await identityKeys(rec);
  giveUpIfCutOff(keys);
  await checkApprovals();
  const homeHubs = await readOwnHomeHubs(true).catch(() => null);
  let policy: RecoveryPolicy | null | undefined = homeHubs ? null : undefined;
  const unreachable = new Set<string>();
  const recoveries = new Map<string, PendingRecoveryView>();
  let behindHubs: string[] = [];
  if (homeHubs?.length) {
    let answered = false;
    // One probe, all at once; a hub that does not answer is unreachable for
    // this read and is not asked again.
    await answeringFirst(homeHubs);
    const policies = await fromEveryHub(homeHubs, (hub) =>
      isDown(hub.trim().replace(/\/+$/, "")) ? Promise.reject(new Error(`${hub} is down`)) : getRecoveryPolicy(hub, keys.identityId, CALL),
    );
    const seqOf = new Map<string, number>();
    policies.forEach((a, i) => {
      if (!a.ok) {
        unreachable.add(homeHubs[i]!);
        return;
      }
      answered = true;
      const p = a.value;
      seqOf.set(homeHubs[i]!, p?.sequence ?? 0);
      if (p && (!policy || p.sequence > policy.sequence)) policy = p;
    });
    if (!answered) policy = undefined;
    // Signed here and taken by no home hub yet: it is the current one, and
    // every hub that answered is behind.
    const kept = keys.isMaster && answered ? keptPolicy(keys.chain).policy : null;
    if (kept && kept.sequence > ((policy as RecoveryPolicy | null | undefined)?.sequence ?? 0)) policy = kept;
    // A home hub that answered with an older policy is behind; one that does
    // not answer is behind when it missed the last publish (#1061).
    const current = policy as RecoveryPolicy | null | undefined;
    if (current) {
      const named = new Set(current.home_hubs.map((h) => h.url.replace(/\/+$/, "")));
      const missed = new Set(policyMissed(current.sequence).map((h) => h.replace(/\/+$/, "")));
      const answeredBehind = [...seqOf].filter(([h, seq]) => seq < current.sequence && named.has(h.replace(/\/+$/, ""))).map(([h]) => h);
      behindHubs = [...answeredBehind, ...[...unreachable].filter((h) => missed.has(h.replace(/\/+$/, "")))];
      if (keys.isMaster && answeredBehind.length && resendPolicy && !resending) {
        resending = true;
        void resendPolicy(answeredBehind)
          .then(() => refreshIdentityStatus())
          .catch(() => undefined)
          .finally(() => { resending = false; });
      }
    }
    const reachable = homeHubs.filter((hub) => !unreachable.has(hub));
    if (current && keys.isMaster) await restoreFriends?.(current, reachable).catch(() => undefined);
    const lists = await fromEveryHub(reachable, (hub) => listRecoveryRequests(hub, keys.identityId, CALL));
    for (const [i, a] of lists.entries()) {
      // another home hub answers for the same requests
      if (!a.ok) continue;
      const hub = reachable[i]!;
      const open = a.value.filter((v) => v.state === "open" && !recoveries.has(v.request_hash));
      // One from before a change is proven by the guardians of that time.
      const before = open.some((v) => v.earlier) ? await getEarlierRecoveryPolicies(hub, keys.identityId, CALL).catch(() => []) : [];
      for (const v of open) {
        const under = before.find((e) => recoveryPolicyHash(e.policy) === v.request.policy_hash)?.policy;
        // The hub that answered may only have a copy.
        const named = under ?? (policy as RecoveryPolicy | null | undefined) ?? null;
        const runs = named?.home_hubs.find((h) => h.hub_pubkey === v.request.running_hub)?.url;
        recoveries.set(v.request_hash, recoveryView(v, named, runs ?? hub));
      }
    }
  }
  let masterLabel: string | null = keys.isMaster ? keys.deviceLabel : null;
  if (!keys.isMaster && homeHubs?.length) {
    try {
      const list = await listOwnDevices();
      masterLabel = list.devices.find((d) => d.isMaster)?.record.label ?? null;
    } catch {
      // unknown until the home hub answers
    }
  }
  const next: IdentityStatus = {
    identityId: rec.id,
    isMaster: keys.isMaster,
    deviceLabel: keys.deviceLabel,
    masterLabel,
    homeHubs,
    policy:
      policy === undefined
        ? undefined
        : policy
          ? { ...policyView(policy, unreachable, behindHubs), saveAgain: !keys.chain.anchorsPolicy(recoveryPolicyHash(policy)) }
          : null,
    reviewPending: !!rec.recovery_review,
    recoveries: [...recoveries.values()],
    notices: readList<IdentityNotice>(NOTICES_KEY),
    approvals: pendingApprovals(),
  };
  // An account switch during the read: the newer read wins.
  if ((await loadIdentity())?.id === rec.id) publish(next);
  return next;
}

// ---- history handed over at linking ----

const historyKey = (accountId: string) => `${accountId}\u0000pending-history`;

/** The history the master sent when this device was linked: imported once
 *  the device reaches its home hub, where its DM layer lives. */
export async function rememberPairedHistory(accountId: string, history: HistoryMessage[]): Promise<void> {
  const db = await identityDb();
  await db.put(KEY_STORE, history, historyKey(accountId));
}

async function importPendingHistory(accountId: string, dms: { importHistory: (h: HistoryMessage[]) => Promise<number> }): Promise<void> {
  const db = await identityDb();
  const pending = (await db.get(KEY_STORE, historyKey(accountId))) as HistoryMessage[] | undefined;
  if (!pending?.length) return;
  await dms.importHistory(pending);
  await db.delete(KEY_STORE, historyKey(accountId));
}

// ---- the device layer on the home hub connection ----

let layer: { accountId: string; devices: Devices; off: () => void; hubUrl: string } | null = null;
let starting: Promise<void> | null = null;

/**
 * Starts the SDK's device layer on the first connected home hub: publishes
 * this device's DM key, reports it as used, and follows device and chain
 * changes. Safe to call on every connect; with no home hub it does nothing
 * (DMs, linking and synced preferences then show the reason instead).
 */
// The hub the layer runs on stopped answering: it moves to a home hub that answers.
onHubDown((hub) => {
  if (!layer || layer.hubUrl.replace(/\/+$/, "") !== hub) return;
  stopIdentityLayer();
  void startIdentityLayer();
});

export function startIdentityLayer(): Promise<void> {
  if (!starting) starting = start().finally(() => { starting = null; });
  return starting;
}

async function start(): Promise<void> {
  const rec = await loadIdentity();
  if (!rec) return;
  if (layer?.accountId === rec.id) {
    void refreshIdentityStatus();
    return;
  }
  stopIdentityLayer();
  // A linked device that gave itself up stays out until it is linked again
  // (a new link is a new subkey): starting would publish a fresh DM key under
  // the old subkey and seat it again (multi-device-dms-plan.md §2).
  let keys = await identityKeys(rec);
  if (!keys.isMaster && getScoped(relinkKey(keys.publicKey))) {
    void refreshIdentityStatus();
    return;
  }
  // A transfer or recovery while this device was closed: adopt the chain first.
  await refreshOwnControl().catch(() => undefined);
  keys = await identityKeys((await loadIdentity()) ?? rec);
  if (giveUpIfCutOff(keys)) {
    void refreshIdentityStatus();
    return;
  }
  let session;
  try {
    session = await homeHubSession();
  } catch (e) {
    if (!keys.isMaster) await checkDetachedWhileAway(rec, e instanceof NotOnHomeHubError ? e.hubs : null);
    void refreshIdentityStatus();
    return;
  }
  const client = await clientForToken(session.hub_url, session.token);
  const devices = client.devices();
  const accountId = rec.id;
  const off = devices.onEvent((e) => onDeviceEvent(accountId, e));
  layer = { accountId, devices, off, hubUrl: session.hub_url };
  await importPendingHistory(accountId, client.dms({ canonicalPubkey: accountId })).catch(() => undefined);
  try {
    await devices.start(session.ws ? await session.ws.eventStream() : undefined);
  } catch (e) {
    if (!(e instanceof DeviceDetachedError)) console.warn("[identity] device layer:", e);
  }
  runDuties(accountId);
  void refreshIdentityStatus();
}

/** Set once this linked device gave itself up; per subkey, so a device
 *  linked again (a new subkey) starts clean. */
const relinkKey = (subkey: string) => `wavvon.detachedRetired.${subkey}`;

/** Signed in to no home hub: maybe because they detached (or unlinked) this
 *  device while it was closed, which also ends its sessions. Asked at the
 *  home hubs when they are known, else at every hub this device had joined:
 *  signing in anywhere else could seat it as a new member. */
async function checkDetachedWhileAway(rec: NonNullable<Awaited<ReturnType<typeof loadIdentity>>>, hubs: string[] | null): Promise<void> {
  const trimmed = (u: string) => u.replace(/\/+$/, "");
  const wanted = hubs ? new Set(hubs.map(trimmed)) : null;
  const candidates = loadSavedHubs().map((h) => trimmed(h.hub_url)).filter((u) => !wanted || wanted.has(u));
  try {
    const login = await loginIdentity(rec);
    if (getScoped(relinkKey(login.keys.publicKey))) return;
    for (const hubUrl of [...new Set(candidates)]) {
      const client = new WavvonClient({ hubUrl, identity: login.keys, retry: SESSION_RETRY, keyStore: keyStoreFor(login.accountId) });
      const found = await retireIfDetachedWhileAway(client).catch(() => null);
      if (!found) continue;
      setScoped(relinkKey(login.keys.publicKey), "1");
      addIdentityNotice({ id: crypto.randomUUID(), kind: "device_detached" });
      return;
    }
  } catch (e) {
    console.warn("[identity] could not check whether this device was detached:", e);
  }
}

/** The master's steps on its own list (deviceDuties.ts); one run at a time. */
let duties: Promise<void> | null = null;
function runDuties(accountId: string): void {
  const current = layer;
  if (!current || current.accountId !== accountId || duties) return;
  duties = runOwnDeviceDuties(current.devices, activeKeyStore(), accountId, current.hubUrl)
    .then((labels) => {
      if (labels.length) addIdentityNotice({ id: crypto.randomUUID(), kind: "devices_unlinked", labels });
    })
    .catch((e) => console.warn("[identity] device duties:", e))
    .finally(() => { duties = null; });
}

export function stopIdentityLayer(): void {
  layer?.off();
  layer?.devices.stop();
  layer = null;
}

onAccountsChanged(() => {
  stopIdentityLayer();
  resetOwnHomeHubs();
  publish(null);
});

function onDeviceEvent(accountId: string, e: DeviceEvent): void {
  recordDeviceEvent(accountId, e);
  switch (e.type) {
    case "identity_changed":
      if (!e.own) return;
      void refreshOwnControl().catch(() => undefined).then(async () => {
        const before = status?.isMaster;
        const next = await refreshIdentityStatus();
        if (e.kind === "transfer" && next) {
          const label = next.isMaster ? next.deviceLabel : next.masterLabel;
          if (label && before !== undefined) addIdentityNotice({ id: crypto.randomUUID(), kind: "master_changed", masterLabel: label });
        }
      });
      return;
    case "device_idle_warning":
      addIdentityNotice({ id: crypto.randomUUID(), kind: "idle_warning", label: e.label, detachesAt: e.detachesAt });
      return;
    case "device_detached": {
      const devices = layer?.devices;
      const subkey = devices?.ownCert().subkey_pubkey;
      stopIdentityLayer();
      // Marked before the retirement goes out, so no restart in between
      // publishes a fresh key under this subkey.
      if (e.mustRelink && subkey) setScoped(relinkKey(subkey), "1");
      void (devices ? retireDetachedSelf(devices) : Promise.resolve()).then(() => {
        // The master gives up the detached device and publishes a fresh one;
        // any other device has to be linked again.
        if (e.mustRelink) addIdentityNotice({ id: crypto.randomUUID(), kind: "device_detached", idleDays: e.idleDays });
        else void startIdentityLayer();
      });
      return;
    }
    case "device_added":
      if (e.own) runDuties(accountId);
      return;
    case "device_removed":
      if (e.own) dropIdleWarning(e.label);
      return;
    case "devices_changed":
      if (e.identityId === status?.identityId) {
        runDuties(accountId);
        void refreshIdentityStatus();
      }
      return;
    default:
      return;
  }
}

/** The socket's identity frames (ws.ts `onIdentityEvent`). */
export function onIdentitySocketEvent(e: { type: string } & Record<string, unknown>, hubId?: string): void {
  const own = status?.identityId;
  switch (e.type) {
    case "identity_control_changed":
      if (e.identity_id === own) void refreshOwnControl().catch(() => undefined).then(() => refreshIdentityStatus());
      return;
    case "identity_recovery_requested":
      if (e.identity_id === own) void refreshIdentityStatus();
      return;
    case "recovery_approval_requested":
      void takeApproval({
        requestHash: String(e.request_hash),
        requestId: String(e.request_id),
        identityId: String(e.identity_id),
        factorId: String(e.factor_id),
        salt: String(e.salt),
        runningHubUrl: String(e.running_hub_url),
        deviceLabel: String(e.device_label ?? ""),
        openedAt: Number(e.opened_at ?? 0),
      }, String(e.friend_id)).catch(() => undefined);
      return;
    case "recovery_admin_decision_needed":
      // This user decides as the admin of `hubId` (identity-control-ux.md §6):
      // one notice per hub, which opens that hub's queue.
      if (hubId) {
        window.dispatchEvent(new CustomEvent(RECOVERY_QUEUE_CHANGED, { detail: hubId }));
        const hubName = listHubs().find((h) => h.hub_id === hubId)?.hub_name ?? hubId;
        addIdentityNotice({ id: crypto.randomUUID(), kind: "recovery_admin_pending", hubId, hubName });
        systemNotice(i18n.t("push.identity_recovery_admin", { hub: hubName }), `identity_recovery_admin:${hubId}`);
      }
      return;
    default:
      return;
  }
}
