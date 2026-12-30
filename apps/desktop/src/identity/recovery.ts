import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-shell";
import { friendFactor, type Factor, type FriendGuardian, type PolicyHub } from "@wavvon/sdk";
import i18n from "@wavvon/i18n";
import { reviewPolicy } from "@wavvon/ui";
import type {
  BackupHint,
  DraftGuardian,
  GuardianKind,
  PolicyReview,
  RecoverActions,
  RecoveryAdminRequest,
  RecoveryAttemptView,
  RecoveryQueueActions,
  RecoverySetupActions,
} from "@wavvon/ui";
import type { AccountSummary } from "../accounts/store";
import type { Friend } from "../types";
import { acceptedFriend, forgetGuardianInvite, guardianInvites, inviteGuardian, onGuardianInvitesChanged } from "./guardianInvites";
import {
  addIdentityNotice,
  dropAcceptedGuardianNotices,
  dropApproval,
  guardianNotes,
  refreshIdentityStatus,
  rememberPolicyFriends,
  rememberPolicyPublish,
  saveGuardianNotes,
  type StoredApproval,
} from "./status";

// The recovery screens' actions over the Rust shell's recovery.rs, the
// desktop half of web's platform/commands/recovery.ts. The secrets of the
// guardians being added (a new phrase, passkey baselines) stay in Rust until
// the policy is signed.

function guardianArgs(guardians: DraftGuardian[]) {
  return guardians.map((g) => ({ factorId: g.factorId, kind: g.kind }));
}

interface PolicyCheck {
  refusal: string | null;
  factors: Factor[];
  home_hubs: PolicyHub[];
  /** The home hubs without `recovery.simple`, asked only when it matters. */
  older_hubs: string[];
}

// ---- the master's setup (identity-control-ux.md §3) ----

/** The shell names a home hub whose key is unknown as `hub_unreachable:<url>`. */
function hubDown(e: unknown): never {
  const down = /^hub_unreachable:(.+)$/.exec(String(e));
  throw down ? new Error(i18n.t("identity.wizard.error.hub_unreachable", { hub: down[1] })) : e;
}

export function recoverySetupActions(): RecoverySetupActions {
  // The acceptance each friend factor added here was made from.
  const added = new Map<string, unknown>();
  // Authenticators enrolled here whose secret the hubs hold.
  const enrolled = new Set<string>();
  const names = (factor: Factor) => (friend: unknown) =>
    !!friend && friendFactor(factor.factor_id, friend as FriendGuardian).public_data[0] === factor.public_data[0];

  return {
    async saveHomeHubs(urls) {
      await invoke("recovery_save_home_hubs", { urls });
      // Not awaited: the refresh asks every home hub, and one that is down
      // would hold the wizard on a list that is already signed.
      void refreshIdentityStatus();
    },
    adminHubs: (urls) => invoke<{ url: string; text: string | null }[]>("recovery_admin_hubs", { urls }),
    newPhrase: () => invoke<{ factorId: string; words: string[] }>("recovery_new_phrase"),
    async enrolTotp() {
      const started = await invoke<{ factorId: string; otpauthUri: string; secret: string }>("recovery_enrol_totp");
      enrolled.add(started.factorId);
      return started;
    },
    dropTotps(kept) {
      for (const factorId of enrolled) {
        if (kept.includes(factorId)) continue;
        // One that fails is tried again with the next; the hub drops it by itself after a day.
        void invoke("recovery_drop_totp", { factorId }).then(() => enrolled.delete(factorId), () => undefined);
      }
    },
    async confirmTotp(factorId, code) {
      await invoke("recovery_confirm_totp", { factorId, code });
    },
    startPasskey: () => invoke<string>("recovery_start_passkey"),
    // The ceremony runs on the hub's own page, in the system browser.
    async registerPasskey(_factorId, hubUrl) {
      const page = await invoke<string>("recovery_register_passkey", { hubUrl }).catch((e: unknown) => {
        throw new Error(String(e).startsWith("no_session") ? i18n.t("identity.wizard.passkey.no_session", { hub: hubUrl }) : String(e));
      });
      await open(page);
    },
    passkeyHubs: (factorId) => invoke<string[]>("recovery_passkey_hubs", { factorId }),
    async extendPasskey(factorId) {
      await invoke("recovery_extend_passkey", { factorId });
    },
    adminGuardian: (hubUrl) => invoke<string>("recovery_admin_guardian", { hubUrl }),
    friendUnavailable: null,
    friends: {
      async candidates() {
        return (await invoke<Friend[]>("list_friends")).map((f) => ({ id: f.public_key, name: f.display_name || f.public_key.slice(0, 8) }));
      },
      invites: guardianInvites,
      invite: inviteGuardian,
      forget: forgetGuardianInvite,
      async add(friendId) {
        const friend = acceptedFriend(friendId);
        if (!friend) throw new Error(i18n.t("identity.wizard.error.lost_guardian"));
        const factorId = await invoke<string>("recovery_friend_add", { friend });
        added.set(factorId, friend);
        return factorId;
      },
      subscribe: onGuardianInvitesChanged,
    },
    async review(guardians, threshold, waitDays): Promise<PolicyReview> {
      const check = await invoke<PolicyCheck>("recovery_review", { guardians: guardianArgs(guardians), threshold, waitDays }).catch(hubDown);
      return reviewPolicy(i18n.t, { ...check, threshold }, guardians, async () => check.older_hubs);
    },
    async sign(guardians, threshold, waitDays) {
      // The hubs refuse a policy naming a friend their table does not hold,
      // and the table is replaced whole: the shell writes every friend first.
      // The very acceptance each factor was made from: one kept since may have
      // another salt, and the hubs would refuse the policy (#1132).
      const friends: unknown[] = [];
      const withFriend = guardians.filter((g) => g.kind === "friend");
      if (withFriend.length) {
        const { factors } = await invoke<PolicyCheck>("recovery_review", { guardians: guardianArgs(guardians), threshold, waitDays }).catch(hubDown);
        let table: unknown[] | null = null;
        for (const g of withFriend) {
          const factor = factors.find((x) => x.factor_id === g.factorId);
          let f = factor && [added.get(g.factorId), g.friendId ? acceptedFriend(g.friendId) : null].find(names(factor));
          if (factor && !f) {
            table ??= (await invoke<{ guardian: unknown }[]>("recovery_friend_table")).map((r) => r.guardian);
            f = table.find(names(factor));
          }
          if (!f) throw new Error(i18n.t("identity.wizard.error.lost_guardian"));
          friends.push(f);
        }
      }
      rememberPolicyFriends(friends);
      // With today's notes until a hub holds the new policy.
      const notes = guardianNotes();
      const next: typeof notes = {};
      for (const g of guardians) {
        next[g.factorId] = { ...notes[g.factorId], label: g.label, place: g.place, addedAt: g.addedAt ?? notes[g.factorId]?.addedAt, friendId: g.friendId };
      }
      saveGuardianNotes({ ...notes, ...next });
      const out = await invoke<{ sequence: number; missed: string[] }>("recovery_sign", { guardians: guardianArgs(guardians), threshold, waitDays, friends }).catch(hubDown);
      if (out) rememberPolicyPublish(out.sequence, out.missed);
      dropAcceptedGuardianNotices();
      saveGuardianNotes(next);
      await refreshIdentityStatus();
    },
  };
}

// ---- the master's answer to a recovery (identity-control-ux.md §6) ----

export async function cancelOwnRecovery(requestHash: string, provenKinds: GuardianKind[]): Promise<void> {
  // What is proven by now, not when the banner was drawn: the notice names those guardians.
  const now = (await refreshIdentityStatus().catch(() => null))?.recoveries.find((r) => r.requestHash === requestHash);
  const proven = now?.provenKinds ?? provenKinds;
  await invoke("recovery_cancel", { requestHash });
  if (proven.length) addIdentityNotice({ id: crypto.randomUUID(), kind: "recovery_cancelled", provenKinds: proven });
  await refreshIdentityStatus();
}

// ---- a friend's approval (identity-control-ux.md §6) ----

export async function approveFriendRecovery(a: StoredApproval): Promise<void> {
  await invoke("recovery_approve_friend", {
    approval: {
      identityId: a.identityId,
      requestId: a.requestId,
      requestHash: a.requestHash,
      factorId: a.factorId,
      salt: a.salt,
      runningHubUrl: a.runningHubUrl,
    },
  });
  dropApproval(a.requestHash);
}

export function declineFriendRecovery(requestHash: string): void {
  dropApproval(requestHash);
}

// ---- a hub admin's queue (identity-recovery-guardians.md §2) ----

export function adminRecoveryQueue(hubUrl: string): RecoveryQueueActions {
  return {
    list: () => invoke<RecoveryAdminRequest[]>("recovery_admin_list", { hubUrl }),
    decide: async (r, decision) => {
      await invoke("recovery_admin_decide", { hubUrl, requestHash: r.request_hash, factorId: r.factor_id, approve: decision === "approve" });
    },
    code: (r) =>
      invoke<{ fingerprint: string | null }>("recovery_approval_state", {
        hubUrl, identityId: r.identity_id, requestId: r.request_id, factorId: r.factor_id,
      }).then((s) => s.fingerprint),
  };
}

// ---- the recovering device (identity-control-ux.md §7) ----

/** The attempt running on this device, as its status page shows it; null when there is none. */
export function currentRecoveryAttempt(): Promise<RecoveryAttemptView | null> {
  return invoke<RecoveryAttemptView | null>("recovery_current").catch(() => null);
}

/** `onRecovered` gets the new account: the caller switches to it. */
export function recoverActions(onRecovered: (account: AccountSummary) => void): RecoverActions {
  return {
    openBackup: (password): Promise<BackupHint | null> =>
      invoke<BackupHint | null>("open_account_backup", { passphrase: password, filterName: i18n.t("settings.account.identity_backup.file_filter") }),
    findByPhrase: (hubUrl, words) => invoke<string[]>("recovery_find_by_phrase", { hubUrl, words }),
    passkeyLookupAvailable: (hubUrl) => invoke<boolean>("recovery_passkey_lookup_available", { hubUrl }),
    async startPasskeyLookup(hubUrl) {
      const l = await invoke<{ lookup_id: string; page_url: string }>("recovery_passkey_lookup_start", { hubUrl });
      await open(l.page_url);
      return l.lookup_id;
    },
    readPasskeyLookup: (hubUrl, lookupId) => invoke<string[] | null>("recovery_passkey_lookup_read", { hubUrl, lookupId }),
    start: (identityId, hubs, deviceLabel, words) =>
      invoke<RecoveryAttemptView>("recovery_start", { identityId, hubs, deviceLabel, words: words ?? null }),
    provePhrase: (words) => invoke<RecoveryAttemptView>("recovery_prove_phrase", { words }),
    proveTotp: (factorId, code) => invoke<RecoveryAttemptView>("recovery_prove_totp", { factorId, code }),
    async openPasskeyPage(factorId, index) {
      const url = await invoke<string | null>("recovery_passkey_page", { factorId, index });
      if (url) await open(url);
    },
    refresh: () => invoke<RecoveryAttemptView>("recovery_refresh"),
    async complete() {
      onRecovered(await invoke<AccountSummary>("recovery_complete"));
    },
    otherGuardians: () => invoke<RecoveryAttemptView | null>("recovery_other_guardians"),
    async abandon(mayBeOpen) {
      await invoke("recovery_abandon", { mayBeOpen: !!mayBeOpen });
    },
  };
}
