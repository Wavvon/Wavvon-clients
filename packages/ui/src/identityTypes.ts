// What both apps tell the shared identity screens (identity-control-ux.md):
// plain data, so the web app fills it from @wavvon/sdk and the desktop app
// from its Rust shell, and the screens cannot tell the two apart.

export type GuardianKind = "phrase" | "totp" | "passkey" | "friend" | "admin";

/** The i18n key naming each guardian kind. */
export const GUARDIAN_KIND_KEY = {
  phrase: "identity.guardian.kind.phrase",
  totp: "identity.guardian.kind.totp",
  passkey: "identity.guardian.kind.passkey",
  friend: "identity.guardian.kind.friend",
  admin: "identity.guardian.kind.admin",
} as const satisfies Record<GuardianKind, string>;

/** The same names where they stand alone as a title. */
export const GUARDIAN_KIND_TITLE_KEY = {
  phrase: "identity.wizard.card.phrase.title",
  totp: "identity.wizard.card.totp.title",
  passkey: "identity.wizard.card.passkey.title",
  friend: "identity.wizard.card.friend.title",
  admin: "identity.wizard.card.admin.title",
} as const satisfies Record<GuardianKind, string>;

/** One guardian of the published policy, as the guardians page lists it. */
export interface GuardianView {
  factorId: string;
  kind: GuardianKind;
  /** The user's own words for it ("Bitwarden", "paper"); from the prefs blob. */
  label?: string;
  /** Where the user said it is kept; from the prefs blob, used for the warnings only. */
  place?: string;
  /** When it was added, unix seconds; from the prefs blob when known. */
  addedAt?: number;
  /** A passkey: the home hubs it is registered on, and those that no longer answer. */
  passkeyHubs?: string[];
  unreachableHubs?: string[];
  /** A friend: their identity id, when this device knows it. */
  friendId?: string;
  /** An admin guardian: the home hub whose admin decides. */
  adminHubUrl?: string;
}

/** The published recovery policy, in words. */
export interface RecoveryPolicyView {
  threshold: number;
  waitDays: number;
  guardians: GuardianView[];
  /** The home hubs it names. */
  homeHubs: string[];
  issuedAt: number;
  /** Home hubs that still hold an older policy, or none: the current one is
   *  sent to each again once it answers. */
  behindHubs?: string[];
  /** The control chain does not carry it (saved before `recovery.anchored`):
   *  a recovery cannot use it until the master saves it again. */
  saveAgain?: boolean;
}

/** A recovery request open on the home hubs (identity-recovery-flow.md §1). */
export interface PendingRecoveryView {
  requestId: string;
  requestHash: string;
  /** The home hub running it. */
  runningHub: string;
  /** The new device's own description ("Chrome on Windows"). */
  deviceLabel: string;
  openedAt: number;
  /** When it completes unless cancelled; null until the hub started its clock. */
  waitEndsAt: number | null;
  /** Kinds of the factors proven so far. */
  provenKinds: GuardianKind[];
  /** Every guardian is proven: nobody can cancel it any more. */
  locked: boolean;
  /** The master may still cancel it. */
  cancellable: boolean;
  /** It uses the guardians from before the last change: it needs all of them. */
  earlier?: boolean;
}

/** A notice every device of the identity shows once. */
export type IdentityNotice =
  | { id: string; kind: "master_changed"; masterLabel: string }
  | { id: string; kind: "recovery_cancelled"; provenKinds: GuardianKind[] }
  | { id: string; kind: "idle_warning"; label: string; detachesAt: number }
  /** This device was unlinked (by the master, for being unused, or by a recovery): it must be linked again. */
  | { id: string; kind: "device_detached"; idleDays?: number }
  | { id: string; kind: "upgrade_unlinked"; labels: string[] }
  /** On the master: the devices its home hubs detached for going unused, now unlinked for good. */
  | { id: string; kind: "devices_unlinked"; labels: string[] }
  /** A friend answered the invitation to be a recovery guardian. */
  | { id: string; kind: "guardian_answered"; name: string; accepted: boolean }
  /** A recovery waits for this user's decision as the admin of a hub it names as guardian. */
  | { id: string; kind: "recovery_admin_pending"; hubId: string; hubName: string };

/** A friend asked to be a recovery guardian, as the master's wizard shows them. */
export interface GuardianInvite {
  friendId: string;
  name: string;
  invitedAt: number;
  /** Their signed acceptance arrived and verified: they can go in the policy. */
  accepted: boolean;
}

/** How this identity answered an inviter, and when the invitation it answers was sent. */
export interface GuardianAnswer {
  answer: "accepted" | "declined";
  invitedAt: number;
}

/** The answer to the invitation sent at `sentAt`: its own, or the next one
 *  given if it was passed over. A newer invitation still waits for its own. */
export function answerTo(answers: GuardianAnswer[] | undefined, sentAt: number): GuardianAnswer["answer"] | undefined {
  return answers?.filter((a) => a.invitedAt >= sentAt).sort((a, b) => a.invitedAt - b.invitedAt)[0]?.answer;
}

/** What was answered before, with this answer added. */
export function withAnswer(answers: GuardianAnswer[] | undefined, given: GuardianAnswer): GuardianAnswer[] {
  return [...(answers ?? []).filter((a) => a.invitedAt !== given.invitedAt), given];
}

/** This device was unlinked from the identity: what it still holds is no longer its own. */
export function isCutOff(s: IdentityStatus | null | undefined): boolean {
  return !!s?.notices.some((n) => n.kind === "device_detached");
}

/** The identity as the settings and the banners read it. */
export interface IdentityStatus {
  identityId: string;
  /** This device holds the controller key. */
  isMaster: boolean;
  /** This device's name in the device list. */
  deviceLabel: string;
  /** The master device's name, when known ("Laptop"). */
  masterLabel: string | null;
  /** The chosen home hubs; null while they could not be read. */
  homeHubs: string[] | null;
  /** The published recovery policy; null when there is none, undefined while unknown. */
  policy: RecoveryPolicyView | null | undefined;
  /** After a completed recovery, until the master signs a policy again. */
  reviewPending: boolean;
  /** Requests open right now. */
  recoveries: PendingRecoveryView[];
  notices: IdentityNotice[];
  /** Friends' recoveries waiting for this user's approval, as Activity lists them. */
  approvals: FriendApprovalView[];
}

/** What the hubs hold changes without a word to this device while a recovery
 *  runs or a home hub misses the guardians, and nothing says when the hubs
 *  answer again: the app has to read the state again by itself. */
export function readsAgain(s: IdentityStatus | null): boolean {
  return !!s && (s.policy === undefined || s.recoveries.length > 0 || !!s.policy?.behindHubs?.length || s.approvals.some((a) => !a.over));
}

/** "Marco is recovering his identity on a new device, via hub A." (identity-control-ux.md §6) */
export interface FriendApprovalView {
  requestHash: string;
  /** The identity being recovered: the app resolves the name. */
  identityId: string;
  runningHubUrl: string;
  deviceLabel: string;
  openedAt: number;
  /** What the recovering device shows for this request; unknown until its hub answered. */
  fingerprint?: string;
  /** Cancelled, replaced, completed or expired: nothing is left to approve. */
  over?: boolean;
}

/** The attention dot on the Settings entry: no home hub, no recovery, the post-recovery review, or a policy naming other home hubs. */
export function identityNeedsAttention(s: IdentityStatus | null | undefined): boolean {
  if (!s) return false;
  return (s.homeHubs !== null && s.homeHubs.length === 0) || s.policy === null || s.reviewPending || !!s.policy?.saveAgain || policyNamesOtherHubs(s);
}

/** The signed policy names other home hubs than the chosen ones, so recovery
 *  would run where the user no longer wants it (identity-recovery-guardians.md §3). */
export function policyNamesOtherHubs(s: IdentityStatus | null | undefined): boolean {
  if (!s?.policy || !s.homeHubs) return false;
  const norm = (u: string) => u.replace(/\/+$/, "");
  const named = new Set(s.policy.homeHubs.map(norm));
  const chosen = new Set(s.homeHubs.map(norm));
  return named.size !== chosen.size || [...chosen].some((u) => !named.has(u));
}

/** No home hub holds the guardians shown: they cannot recover anything yet (#1132). */
export function policyOnNoHub(s: IdentityStatus | null | undefined): boolean {
  if (!s?.policy?.behindHubs?.length) return false;
  const norm = (u: string) => u.replace(/\/+$/, "");
  const behind = new Set(s.policy.behindHubs.map(norm));
  return s.policy.homeHubs.every((u) => behind.has(norm(u)));
}

/** Why something that needs a home hub is off, or null when it is on. */
export function homeHubMissing(s: IdentityStatus | null | undefined): boolean {
  return !!s && s.homeHubs !== null && s.homeHubs.length === 0;
}

/** A device of the identity, as Settings → Devices lists it. */
export interface DeviceView {
  deviceId: string;
  /** The device subkey; what Unlink revokes. */
  subkey: string;
  label: string;
  isMaster: boolean;
  isThisDevice: boolean;
  /** Unix seconds; absent when no home hub has seen it. */
  lastSeenAt?: number;
  /** 0 = never; undefined = not set yet. */
  idleDays?: number;
  /** Unix seconds: when it was linked (its record). */
  linkedAt: number;
  /** Its key changed and it is left out until accepted. */
  blocked?: boolean;
}

/** What one conversation shows about devices (multi-device-dms.md §7). */
export interface DmSecurityState {
  /** The other member, the identity the banners name. */
  peer: string | null;
  /** Two transfers of the peer's identity: the whole conversation is blocked until accepted. */
  conflict: boolean;
  /** Devices left out of every message because their key changed, until accepted. */
  blockedDevices: { identityId: string; deviceId: string; label: string; own: boolean }[];
  /** Lines in the conversation, oldest first. */
  notices: DmNotice[];
}

export interface DmNotice {
  id: string;
  at: number;
  kind: "device_added" | "device_removed" | "recovered" | "key_changed";
  /** The notice is about one of our own devices. */
  own: boolean;
  label?: string;
  reason?: "retired" | "detached" | "gone";
  idleDays?: number;
  /** A recovery: the key of the hub that vouched for it. */
  vouchedBy?: string;
  /** That hub's name, when this client knows it. */
  vouchedByName?: string;
}

export const IDLE_DAY_CHOICES = [7, 30, 90, 180, 365, 0] as const;
export const DEFAULT_IDLE_DAYS = 90;
export const WAIT_DAY_CHOICES = [1, 3, 7, 14, 30] as const;
