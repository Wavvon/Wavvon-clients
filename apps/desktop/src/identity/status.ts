import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { parsePasskeyDatum } from "@wavvon/sdk";
import i18n from "@wavvon/i18n";
import { readsAgain, RECOVERY_QUEUE_CHANGED, systemNotice } from "@wavvon/ui";
import type {
  DmNotice,
  FriendApprovalView,
  GuardianKind,
  GuardianView,
  IdentityNotice,
  IdentityStatus,
  PendingRecoveryView,
  RecoveryPolicyView,
} from "@wavvon/ui";

// The identity as every screen reads it (identity-control-ux.md §2-§6): the
// home hubs, the recovery policy, recoveries running, who the master is, and
// the notices each device shows once. One copy per window, refreshed on the
// events that change it; the settings dot, the banners and the Identity &
// recovery page all read this. The hub reads happen in the Rust shell
// (identity_layer.rs); this assembles them like web's identityStatus.ts.

const NOTICES_KEY = "wavvon.identityNotices";
const APPROVALS_KEY = "wavvon.friendApprovals";
const GUARDIANS_KEY = "wavvon.recoveryGuardians";
const DM_NOTICES_KEY = "wavvon:dm_notices";
const DM_NOTICE_CAP = 50;

/** The refusals the Rust shell answers with when no home hub can be used. */
export const NO_HOME_HUB = "no_home_hub";
export const NOT_ON_HOME_HUB = "not_on_home_hub";

export interface IdentityInfo {
  identity_id: string;
  is_master: boolean;
  device_label: string;
  recovery_review: boolean;
  has_blob_key: boolean;
}

interface RawFactor {
  factor_id: string;
  kind: GuardianKind;
  admin_hub?: string | null;
  public_data: string[];
}

interface RawPolicy {
  threshold: number;
  wait_seconds: number;
  home_hubs: { url: string; hub_pubkey: string }[];
  factors: RawFactor[];
  issued_at: number;
  sequence: number;
}

interface RawRecovery {
  running_hub: string;
  request: { request_id: string; device_label: string; opened_at: number };
  request_hash: string;
  wait_ends_at?: number | null;
  proven_factor_ids: string[];
  locked: boolean;
  cancellable?: boolean;
  earlier?: boolean;
  /** The guardians it is proven by, when they are not today's. */
  policy: RawPolicy | null;
}

interface RawState {
  info: IdentityInfo;
  home_hubs: string[] | null;
  policy_known: boolean;
  policy_carried: boolean;
  policy: RawPolicy | null;
  unreachable: string[];
  /** Home hubs that answered with an older policy, or none. */
  behind: string[];
  recoveries: RawRecovery[];
  master_label: string | null;
  /** This device was cut off and has to be linked again. */
  cut_off: boolean;
}

let status: IdentityStatus | null = null;
let ownId: string | null = null;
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

// ---- per-account storage, web's `wavvon:acct:<id>:*` convention ----

function scoped(key: string, accountId: string | null = ownId): string {
  return accountId ? `wavvon:acct:${accountId}:${key}` : key;
}

function readList<T>(key: string): T[] {
  try {
    return JSON.parse(localStorage.getItem(scoped(key)) ?? "[]") as T[];
  } catch {
    return [];
  }
}

const POLICY_MISSED_KEY = "wavvon.recoveryPolicyMissed";
const POLICY_FRIENDS_KEY = "wavvon.recoveryPolicyFriends";

/** The home hubs that did not take the policy just signed (#1061). */
export function rememberPolicyPublish(sequence: number, missed: string[]): void {
  writeJson(POLICY_MISSED_KEY, { sequence, hubs: missed });
}

/** Kept before the policy is signed: the app may close from there on. */
export function rememberPolicyFriends(friends: unknown[]): void {
  writeJson(POLICY_FRIENDS_KEY, friends);
}

function policyMissed(sequence: number): string[] {
  try {
    const m = JSON.parse(localStorage.getItem(scoped(POLICY_MISSED_KEY)) ?? "null") as { sequence: number; hubs: string[] } | null;
    return m?.sequence === sequence ? m.hubs : [];
  } catch {
    return [];
  }
}

let resending = false;

let restoreFriends: ((policy: RawPolicy) => Promise<void>) | null = null;
/** How the friends a policy names are read back from the home hubs: set by guardianInvites.ts. */
export function setFriendRestorer(fn: (policy: RawPolicy) => Promise<void>): void {
  restoreFriends = fn;
}

function writeJson(key: string, value: unknown, accountId: string | null = ownId): void {
  try {
    localStorage.setItem(scoped(key, accountId), JSON.stringify(value));
  } catch {
    // storage full: kept for this session only
  }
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
    return JSON.parse(localStorage.getItem(scoped(GUARDIANS_KEY)) ?? "{}") as Record<string, GuardianNote>;
  } catch {
    return {};
  }
}

/** Kept locally and in the synced settings map, so every device names the
 *  guardians the same way. With no home hub the copy stays here. */
export function saveGuardianNotes(notes: Record<string, GuardianNote>): void {
  const raw = JSON.stringify(notes);
  writeJson(GUARDIANS_KEY, notes);
  invoke("synced_setting_set", { key: GUARDIANS_KEY, value: raw }).catch(() => undefined);
}

/** The friends asked to be a guardian and their verified acceptances, and how
 *  this identity answered others (guardianInvites.ts). */
export const GUARDIAN_INVITES_KEY = "wavvon.guardianInvites";
export const GUARDIAN_ANSWERS_KEY = "wavvon.guardianAnswers";

/** A per-account map kept locally and in the synced settings map. */
export function readSynced<T>(key: string): Record<string, T> {
  try {
    return JSON.parse(localStorage.getItem(scoped(key)) ?? "{}") as Record<string, T>;
  } catch {
    return {};
  }
}

export function writeSynced<T>(key: string, value: Record<string, T>): void {
  writeJson(key, value);
  invoke("synced_setting_set", { key, value: JSON.stringify(value) }).catch(() => undefined);
}

async function pullGuardianNotes(): Promise<void> {
  for (const key of [GUARDIANS_KEY, GUARDIAN_INVITES_KEY, GUARDIAN_ANSWERS_KEY]) {
    const raw = await invoke<string | null>("synced_setting_get", { key }).catch(() => null);
    if (raw === null) continue;
    try {
      localStorage.setItem(scoped(key), raw);
    } catch {
      // keep the local copy
    }
  }
}

// ---- notices shown once on this device ----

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
  writeJson(NOTICES_KEY, [...list, notice].slice(-20));
  if (status) publish({ ...status, notices: readList<IdentityNotice>(NOTICES_KEY) });
}

/** A device of this identity is gone: its idle warning goes with it. */
function dropIdleWarning(label: string): void {
  const before = readList<IdentityNotice>(NOTICES_KEY);
  const list = before.filter((n) => !(n.kind === "idle_warning" && n.label === label));
  if (list.length === before.length) return;
  writeJson(NOTICES_KEY, list);
  if (status) publish({ ...status, notices: list });
}

export function dismissIdentityNotice(id: string): void {
  writeJson(NOTICES_KEY, readList<IdentityNotice>(NOTICES_KEY).filter((n) => n.id !== id));
  if (status) publish({ ...status, notices: readList<IdentityNotice>(NOTICES_KEY) });
}

/** A signed policy holds the friends who accepted: their "add them to finish" notices are done. */
export function dropAcceptedGuardianNotices(): void {
  writeJson(NOTICES_KEY, readList<IdentityNotice>(NOTICES_KEY).filter((n) => !(n.kind === "guardian_answered" && n.accepted)));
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
  writeJson(ANSWERED_KEY, [...readList<string>(ANSWERED_KEY).filter((h) => h !== requestHash), requestHash].slice(-50));
  writeJson(APPROVALS_KEY, pendingApprovals().filter((a) => a.requestHash !== requestHash));
  if (status) publish({ ...status, approvals: pendingApprovals() });
}

function rememberApproval(a: StoredApproval): void {
  writeJson(APPROVALS_KEY, [...pendingApprovals().filter((x) => x.requestHash !== a.requestHash), a]);
  if (status) publish({ ...status, approvals: pendingApprovals() });
}

/** What the hub running a request says of it: "answered" when another device
 *  of this user approved it, "open" when the hub does not answer. */
function approvalState(a: StoredApproval): Promise<{ state: "open" | "answered" | "over"; fingerprint?: string | null }> {
  return invoke<{ state: "open" | "answered" | "over"; fingerprint: string | null }>("recovery_approval_state", {
    hubUrl: a.runningHubUrl, identityId: a.identityId, requestId: a.requestId, factorId: a.factorId,
  }).catch(() => ({ state: "open" }));
}

/** A request the hub sent, live or because this app was closed when it came. */
async function takeApproval(a: StoredApproval, friendId: string): Promise<void> {
  // It can come before the first read of who this is.
  if (!ownId) await refreshIdentityStatus();
  if (!pendingApprovals().some((p) => p.requestHash === a.requestHash)) {
    const { state, fingerprint } = await approvalState(a);
    if (state !== "open") return;
    // The account may have been switched meanwhile.
    if (ownId !== friendId || readList<string>(ANSWERED_KEY).includes(a.requestHash)) return;
    rememberApproval({ ...a, fingerprint: fingerprint ?? undefined });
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
  if (learnt.size) writeJson(APPROVALS_KEY, pendingApprovals().map((a) => ({ ...a, ...learnt.get(a.requestHash) })));
}

// ---- reading the state ----

function policyView(policy: RawPolicy, unreachable: Set<string>, behindHubs: string[]): RecoveryPolicyView {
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
  return {
    threshold: policy.threshold,
    waitDays: Math.round(policy.wait_seconds / 86_400),
    guardians,
    homeHubs: policy.home_hubs.map((h) => h.url),
    issuedAt: policy.issued_at,
    behindHubs,
  };
}

function recoveryView(r: RawRecovery, policy: RawPolicy | null): PendingRecoveryView {
  return {
    requestId: r.request.request_id,
    requestHash: r.request_hash,
    runningHub: r.running_hub,
    deviceLabel: r.request.device_label,
    openedAt: r.request.opened_at,
    waitEndsAt: r.wait_ends_at ?? null,
    provenKinds: r.proven_factor_ids
      .map((id) => (r.policy ?? policy)?.factors.find((f) => f.factor_id === id)?.kind)
      .filter((k): k is GuardianKind => !!k),
    locked: r.locked,
    cancellable: r.cancellable ?? (!r.locked && !r.earlier),
    earlier: !!r.earlier,
  };
}

let reading: Promise<IdentityStatus | null> | null = null;
let next: Promise<IdentityStatus | null> | null = null;

/** Reads everything again and tells every screen. Concurrent calls share one read. */
export function refreshIdentityStatus(): Promise<IdentityStatus | null> {
  if (!reading) {
    reading = read().finally(() => { reading = null; });
    return reading;
  }
  // The running read may have started before the change the caller made.
  next ??= reading.catch(() => null).then(() => {
    next = null;
    return refreshIdentityStatus();
  });
  return next;
}

async function read(): Promise<IdentityStatus | null> {
  let raw: RawState;
  try {
    raw = await invoke<RawState>("identity_state");
  } catch {
    publish(null);
    return null;
  }
  ownId = raw.info.identity_id;
  if (raw.cut_off && !readList<IdentityNotice>(NOTICES_KEY).some((n) => n.kind === "device_detached")) addIdentityNotice({ id: crypto.randomUUID(), kind: "device_detached" });
  await pullGuardianNotes();
  await checkApprovals();
  if (raw.policy && raw.info.is_master) await restoreFriends?.(raw.policy).catch(() => undefined);
  const unreachable = new Set(raw.unreachable);
  // Behind: a home hub that answered with an older policy, or one that does
  // not answer and missed the last publish (#1061).
  const norm = (u: string) => u.replace(/\/+$/, "");
  const missed = new Set(raw.policy ? policyMissed(raw.policy.sequence).map(norm) : []);
  const behindHubs = [...raw.behind, ...raw.unreachable.filter((h) => missed.has(norm(h)))];
  if (raw.info.is_master && raw.behind.length && !resending) {
    resending = true;
    const friends = readList<unknown>(POLICY_FRIENDS_KEY);
    void invoke("recovery_resend_policy", { hubs: raw.behind, friends })
      .then(() => refreshIdentityStatus())
      .catch(() => undefined)
      .finally(() => { resending = false; });
  }
  const policy: IdentityStatus["policy"] = !raw.policy_known ? undefined : raw.policy ? { ...policyView(raw.policy, unreachable, behindHubs), saveAgain: !raw.policy_carried } : null;
  const next: IdentityStatus = {
    identityId: raw.info.identity_id,
    isMaster: raw.info.is_master,
    deviceLabel: raw.info.device_label,
    masterLabel: raw.master_label,
    homeHubs: raw.home_hubs,
    policy: raw.home_hubs ? policy : undefined,
    reviewPending: raw.info.recovery_review,
    recoveries: raw.recoveries.map((r) => recoveryView(r, raw.policy)),
    notices: readList<IdentityNotice>(NOTICES_KEY),
    approvals: pendingApprovals(),
  };
  publish(next);
  return next;
}

/** Called on an account switch: the next read is about another identity. */
export function resetIdentityStatus(): void {
  ownId = null;
  publish(null);
}

// ---- the device layer (Rust) and its notices ----

/** Starts the SDK's device layer on the first connected home hub. Safe to
 *  call on every connect; with no home hub it does nothing. */
export async function startIdentityLayer(): Promise<void> {
  await invoke("identity_start_layer").catch(() => undefined);
  void refreshIdentityStatus();
}

/** A device notice, as identity_layer.rs `event_json` shapes it. */
type DeviceEventJson =
  | { type: "device_added"; identityId: string; own: boolean; label: string }
  | { type: "device_removed"; identityId: string; own: boolean; label: string; reason: "retired" | "detached" | "gone"; idleDays?: number | null }
  | { type: "device_key_changed"; identityId: string; own: boolean; label: string }
  | { type: "identity_changed"; identityId: string; own: boolean; kind: "transfer" | "recovery"; vouchedBy?: string | null }
  | { type: "device_detached"; idleDays?: number | null; mustRelink: boolean }
  | { type: "devices_unlinked"; labels: string[] }
  | { type: "device_idle_warning"; label: string; detachesAt: number }
  | { type: "devices_changed"; identityId: string }
  | { type: "identity_conflict" | "control_behind" };

const dmNoticeListeners = new Set<(identityId: string) => void>();

/** Called when a notice is recorded for `identityId`'s conversations. */
export function onDmNotice(fn: (identityId: string) => void): () => void {
  dmNoticeListeners.add(fn);
  return () => dmNoticeListeners.delete(fn);
}

export function dmNotices(): Record<string, DmNotice[]> {
  try {
    return JSON.parse(localStorage.getItem(scoped(DM_NOTICES_KEY)) ?? "{}") as Record<string, DmNotice[]>;
  } catch {
    return {};
  }
}

function recordDmNotice(identityId: string, notice: Omit<DmNotice, "id" | "at">): void {
  const all = dmNotices();
  all[identityId] = [...(all[identityId] ?? []), { ...notice, id: crypto.randomUUID(), at: Math.floor(Date.now() / 1000) }].slice(-DM_NOTICE_CAP);
  writeJson(DM_NOTICES_KEY, all);
  for (const fn of dmNoticeListeners) fn(identityId);
}

/** Turns device notices into lines in the conversations they concern
 *  (multi-device-dms.md §7). A transfer shows nothing to contacts. */
function recordDeviceEvent(e: DeviceEventJson): void {
  switch (e.type) {
    case "device_added":
      recordDmNotice(e.identityId, { kind: "device_added", own: e.own, label: e.label });
      break;
    case "device_removed":
      recordDmNotice(e.identityId, { kind: "device_removed", own: e.own, label: e.label, reason: e.reason, idleDays: e.idleDays ?? undefined });
      if (e.own) dropIdleWarning(e.label);
      break;
    case "identity_changed":
      if (e.kind === "recovery") {
        const vouchedBy = e.vouchedBy ?? undefined;
        const { identityId, own } = e;
        void invoke<{ hub_id: string; hub_name: string }[]>("list_hubs").catch(() => []).then((hubs) =>
          recordDmNotice(identityId, { kind: "recovered", own, vouchedBy, vouchedByName: hubs.find((h) => h.hub_id === vouchedBy)?.hub_name }));
      }
      break;
    case "device_key_changed":
      recordDmNotice(e.identityId, { kind: "key_changed", own: e.own, label: e.label });
      break;
    default:
      break;
  }
}

function onDeviceEvent(e: DeviceEventJson): void {
  recordDeviceEvent(e);
  switch (e.type) {
    case "identity_changed":
      if (!e.own) return;
      void invoke("identity_refresh_control").catch(() => undefined).then(async () => {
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
    case "device_detached":
      // The shell retires this device; the master then publishes a fresh one,
      // any other device has to be linked again.
      if (e.mustRelink) addIdentityNotice({ id: crypto.randomUUID(), kind: "device_detached", idleDays: e.idleDays ?? undefined });
      return;
    case "devices_unlinked":
      addIdentityNotice({ id: crypto.randomUUID(), kind: "devices_unlinked", labels: e.labels });
      return;
    case "devices_changed":
      if (e.identityId === status?.identityId) void refreshIdentityStatus();
      return;
    default:
      return;
  }
}

/** The socket's identity frames, forwarded by ws.rs from every hub session. */
function onSocketEvent(e: { type: string } & Record<string, unknown>): void {
  const own = status?.identityId;
  switch (e.type) {
    case "identity_control_changed":
      if (e.identity_id === own) void invoke("identity_refresh_control").catch(() => undefined).then(() => refreshIdentityStatus());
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
    case "recovery_admin_decision_needed": {
      // This user decides as the admin of that hub (identity-control-ux.md §6):
      // one notice per hub, which opens that hub's queue.
      const hubId = String(e.hub_id ?? "");
      if (!hubId) return;
      window.dispatchEvent(new CustomEvent(RECOVERY_QUEUE_CHANGED, { detail: hubId }));
      void invoke<{ hub_id: string; hub_name: string }[]>("list_hubs")
        .catch(() => [])
        .then((hubs) => {
          const hubName = hubs.find((h) => h.hub_id === hubId)?.hub_name ?? hubId;
          addIdentityNotice({ id: crypto.randomUUID(), kind: "recovery_admin_pending", hubId, hubName });
          systemNotice(i18n.t("push.identity_recovery_admin", { hub: hubName }), `identity_recovery_admin:${hubId}`);
        });
      return;
    }
    default:
      return;
  }
}

let listening = false;

/** Subscribes once per window to the shell's identity events. */
export function listenIdentityEvents(): void {
  if (listening) return;
  listening = true;
  void listen<DeviceEventJson>("identity-device-event", (ev) => onDeviceEvent(ev.payload));
  void listen<{ type: string } & Record<string, unknown>>("identity-socket-event", (ev) => onSocketEvent(ev.payload));
  // The policy followed a home hub change in the background (recovery.rs).
  void listen("identity-recovery-policy-followed", () => void refreshIdentityStatus());
}
