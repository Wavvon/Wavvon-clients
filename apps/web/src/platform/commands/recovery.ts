import {
  RecoveryAttempt,
  RecoveryPhrase,
  adminFactor,
  anchorRecoveryPolicy,
  approveAsFriend,
  cancelRecovery,
  confirmRecoveryTotp,
  dropRecoveryTotp,
  decideAdminRecovery,
  decryptBackup,
  deviceFingerprint,
  enrolRecoveryTotp,
  friendFactor,
  fromEveryHub,
  toEveryHub,
  getRecoveryGuardians,
  getPasskeyLookup,
  getRecoveryPolicy,
  getRecoveryRequest,
  hubInfo,
  hubPubkey,
  listAdminRecoveryRequests,
  listRecoveryPasskeys,
  lookupRecoveryPhrase,
  passkeyFactor,
  policyHubs,
  postControlChain,
  publishRecoveryPolicy,
  putRecoveryFriends,
  putRecoveryPolicy,
  recoveryPolicies,
  recoveryCancellable,
  recoveryPolicyHash,
  replicateRecoveryTotp,
  startPasskeyLookup,
  startPasskeyRegistration,
  startRecovery,
  totpFactor,
  validateRecoveryPolicy,
  type Factor,
  type FriendGuardian,
  type IdentityKeys,
  type RecoveryAttemptState,
  type PolicyHub,
  type RecoveryPolicy,
  type RecoveryStart,
  type RecoveryRequestView,
  type WavvonClient,
} from "@wavvon/sdk";
import i18n from "@wavvon/i18n";
import { factorsForHubs } from "../policyFactors";
import { reviewPolicy } from "@wavvon/ui";
import type {
  BackupHint,
  DraftGuardian,
  PolicyReview,
  RecoverActions,
  RecoveryAttemptView,
  RecoveryQueueActions,
  RecoverySetupActions,
} from "@wavvon/ui";
import { activeIdentityKeys, identityDb, KEY_STORE, saveIdentityKeys, setActiveAccountId, updateIdentity } from "@identity/index";
import { clientForToken, SESSION_RETRY } from "../hubClients";
import { allSessions } from "../session";
import { addIdentityNotice, dropAcceptedGuardianNotices, dropApproval, guardianNotes, keepPolicy, keptPolicy, knownPolicySeq, refreshIdentityStatus, rememberPolicyMissed, rememberPolicySeq, saveGuardianNotes, setFriendRestorer, setPolicyResender, startIdentityLayer, stopIdentityLayer, type StoredApproval } from "../identityStatus";
import { getScoped, setScoped } from "../../utils/accountScope";
import { keepHomeHubs, answeringFirst, chooseHomeHubs, homeHubClient, isDown, notDown, readOwnHomeHubs, refreshOwnControl } from "./identity";
import { listFriends } from "./friends";
import { acceptedFriend, forgetGuardianInvite, friendInTable, friendsToRestore, guardianInvites, inviteGuardian, keepFriendGuardians, onGuardianInvitesChanged } from "../guardianInvites";

const CALL = { retry: SESSION_RETRY };
const trim = (u: string) => u.trim().replace(/\/+$/, "");
const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

async function ownKeys() {
  const keys = await activeIdentityKeys();
  if (!keys) throw new Error("No identity");
  return keys;
}

/** A client on `hubUrl` for this account, when it has a session there. */

// A home hub that was down when the policy was signed gets the friend table
// and the policy as signed, after the control chain that carries it, once it
// answers. The others already hold it and refuse it as not newer.
setPolicyResender(async (hubs) => {
  const keys = await ownKeys();
  if (!keys.isMaster) return;
  const { policy: kept, friends: keptFriends } = keptPolicy(keys.chain);
  // The newest one there is: the hubs may hold one signed since this device
  // kept its copy, or none at all when every one missed it.
  const held = await currentPolicy(keys.identityId, await readOwnHomeHubs());
  const policy = kept && kept.sequence > (held?.sequence ?? 0) ? kept : held;
  if (!policy) return;
  // On a device that recovered the identity, the ones read back from the hubs.
  const notes = guardianNotes();
  const friends = keptFriends ?? policy.factors.filter((f) => f.kind === "friend").flatMap((f) => acceptedFriend(notes[f.factor_id]?.friendId ?? "") ?? []);
  for (const hub of hubs) {
    const client = await clientOn(hub);
    if (client && friends.length) await putRecoveryFriends(client, keys.identityId, friends).catch(() => undefined);
  }
  await copyTotpSecrets(policy, keys.identityId, await readOwnHomeHubs());
  // Only to the hubs that missed it.
  await toEveryHub(hubs, async (hub) => {
    await postControlChain(hub, keys.identityId, keys.controlChain, CALL);
    await putRecoveryPolicy(hub, policy, CALL);
  });
});

setFriendRestorer(async (policy, hubs) => {
  if (!friendsToRestore(policy).length) return;
  const keys = await ownKeys();
  const tables = await onEveryClient(hubs, (c) => getRecoveryGuardians(c, keys.identityId));
  const names = new Map((await listFriends().catch(() => [])).map((f) => [f.public_key, f.display_name]));
  for (const { value } of tables) {
    await keepFriendGuardians(policy, keys.identityId, value.friends, (id) => names.get(id) || id.slice(0, 8));
  }
});

async function clientOn(hubUrl: string): Promise<WavvonClient | null> {
  const s = allSessions().find((x) => trim(x.hub_url) === trim(hubUrl) && x.scope !== "lobby");
  return s ? clientForToken(s.hub_url, s.token) : null;
}

/**
 * `{url, hub_pubkey}` for each home hub, all asked at once. A home hub that
 * does not answer keeps the key the current policy names for it, so one hub
 * down does not stop a new policy; only a hub never named before needs to answer.
 */
async function homeHubKeys(identityId: string): Promise<PolicyHub[]> {
  const urls = await readOwnHomeHubs();
  const answers = await fromEveryHub(urls, (url) => (isDown(trim(url)) ? Promise.reject(new Error(`${url} is down`)) : hubPubkey(url, CALL)));
  const norm = (u: string) => u.replace(/\/+$/, "");
  const known = answers.every((a) => a.ok) ? null : await currentPolicy(identityId, urls);
  return answers.map((a) => {
    if (a.ok) return { url: norm(a.hubUrl), hub_pubkey: a.value };
    const named = known?.home_hubs.find((h) => norm(h.url) === norm(a.hubUrl));
    if (!named) throw new Error(i18n.t("identity.wizard.error.hub_unreachable", { hub: norm(a.hubUrl) }));
    return { url: norm(a.hubUrl), hub_pubkey: named.hub_pubkey };
  });
}

/** Has the authenticator secrets of `policy` copied to the home hubs that lack
 *  them, which would refuse the policy. */
async function copyTotpSecrets(policy: RecoveryPolicy, identityId: string, hubs: string[]): Promise<void> {
  for (const f of policy.factors.filter((x) => x.kind === "totp")) {
    await onEveryClient(notDown(hubs), (c) => replicateRecoveryTotp(c, identityId, f.factor_id));
  }
}

async function currentPolicy(identityId: string, hubs: string[]): Promise<RecoveryPolicy | null> {
  let best: RecoveryPolicy | null = null;
  for (const a of await fromEveryHub(notDown(hubs), (h) => getRecoveryPolicy(h, identityId, CALL))) {
    const p = a.ok ? a.value : null;
    if (p && (!best || p.sequence > best.sequence)) best = p;
  }
  return best;
}

/** What `f` answers on every home hub with a session, all asked at once; a hub that fails is left out. */
async function onEveryClient<T>(hubs: string[], f: (client: WavvonClient) => Promise<T>): Promise<{ hub: string; value: T }[]> {
  const clients = new Map<string, WavvonClient>();
  for (const hub of hubs) {
    const client = await clientOn(hub);
    if (client) clients.set(hub, client);
  }
  const answers = await fromEveryHub([...clients.keys()], (hub) => f(clients.get(hub)!));
  const keys = [...clients.keys()];
  return answers.flatMap((a, i) => (a.ok ? [{ hub: keys[i]!, value: a.value }] : []));
}

/**
 * After the home hubs change, the policy is signed again over the new list
 * with the same guardians, threshold and wait, so recovery runs at the hubs
 * the user now chose (identity-recovery-guardians.md §3). False when that
 * could not be done everywhere.
 */
async function resignForHubs(keys: IdentityKeys, policy: RecoveryPolicy, urls: string[]): Promise<boolean> {
  const norm = (u: string) => u.replace(/\/+$/, "");
  const named = new Set(policy.home_hubs.map((h) => norm(h.url)));
  const wanted = new Set(urls.map(norm));
  if (named.size === wanted.size && [...wanted].every((u) => named.has(u))) return true;
  try {
    const home_hubs = await policyHubs(urls, CALL);
    const out = await publishRecoveryPolicy(keys, {
      sequence: Math.max(policy.sequence, knownPolicySeq()) + 1,
      threshold: policy.threshold,
      wait_seconds: policy.wait_seconds,
      home_hubs,
      // A passkey credential or an admin guardian on a hub that left the list
      // goes with it; if that leaves fewer guardians than the threshold, the
      // policy is refused and the page asks for a review.
      factors: factorsForHubs(policy.factors, home_hubs),
    }, CALL);
    if (out.accepted.length) rememberPolicySeq(out.policy.sequence);
    return out.failed.length === 0 && out.accepted.length > 0;
  } catch {
    return false;
  }
}

// ---- the master's setup (identity-control-ux.md §3) ----

/** The actions behind the setup wizard. One object per wizard: it holds the
 *  secrets of the guardians being added (the phrase, passkey baselines)
 *  until the policy is signed. */
export function recoverySetupActions(): RecoverySetupActions {
  // `keep`: the credentials a passkey already published, when it is being
  // registered on home hubs added since.
  const pending = new Map<string, { factor?: Factor; friend?: FriendGuardian; baseline?: Map<string, Set<string>>; hubs?: string[]; keep?: string[] }>();
  // Authenticators enrolled here whose secret the hubs hold.
  const enrolled = new Set<string>();

  async function passkeyBaseline(identityId: string): Promise<Map<string, Set<string>>> {
    const baseline = new Map<string, Set<string>>();
    for (const { hub, value } of await onEveryClient(await readOwnHomeHubs(), (c) => listRecoveryPasskeys(c, identityId))) {
      baseline.set(hub, new Set(value.map((p) => p.credential.credential_id_hex)));
    }
    return baseline;
  }

  async function factorsFor(guardians: DraftGuardian[]): Promise<Factor[]> {
    const keys = await ownKeys();
    const hubs = await readOwnHomeHubs();
    const published = await currentPolicy(keys.identityId, hubs);
    return guardians.map((g) => {
      const fresh = pending.get(g.factorId)?.factor;
      if (fresh) return fresh;
      if (g.kind === "totp") return totpFactor(g.factorId);
      const old = published?.factors.find((f) => f.factor_id === g.factorId);
      if (!old) throw new Error(i18n.t("identity.wizard.error.lost_guardian"));
      return old;
    });
  }

  async function body(guardians: DraftGuardian[], threshold: number, waitDays: number) {
    const keys = await ownKeys();
    // One probe, all at once: a home hub that does not answer is not asked
    // again by any step of this signing.
    await answeringFirst(await readOwnHomeHubs());
    const home_hubs = await homeHubKeys(keys.identityId);
    let seen = knownPolicySeq();
    for (const a of await fromEveryHub(notDown(home_hubs.map((h) => h.url)), (h) => getRecoveryPolicy(h, keys.identityId, CALL))) {
      if (a.ok) seen = Math.max(seen, a.value?.sequence ?? 0);
    }
    return {
      keys,
      body: {
        sequence: seen + 1,
        threshold,
        wait_seconds: waitDays * 86_400,
        home_hubs,
        factors: factorsForHubs(await factorsFor(guardians), home_hubs),
      },
    };
  }

  return {
    async saveHomeHubs(urls) {
      const keys = await ownKeys();
      const before = await readOwnHomeHubs().catch(() => [] as string[]);
      await chooseHomeHubs(urls);
      // The list is saved: the policy follows in the background, as on the
      // desktop, so a home hub that is down does not hold the button.
      void (async () => {
        const policy = await currentPolicy(keys.identityId, [...new Set([...before, ...urls])]);
        if (policy) {
          // A home hub added later gets the authenticator secret too (identity-recovery-guardians.md §2).
          const client = await homeHubClient();
          for (const f of policy.factors.filter((x) => x.kind === "totp")) {
            await replicateRecoveryTotp(client, keys.identityId, f.factor_id).catch(() => undefined);
          }
          // When this fails the page shows the policy naming other hubs.
          await resignForHubs(keys, policy, urls);
        }
        // Started again even when running, so this device's DM key reaches a
        // home hub just added now rather than at the next daily report
        // (Wavvon-clients#1053).
        stopIdentityLayer();
        await startIdentityLayer();
        await refreshIdentityStatus();
      })().catch(() => undefined);
      void refreshIdentityStatus();
    },
    async adminHubs(urls) {
      const keys = await ownKeys();
      const out: { url: string; text: string | null }[] = [];
      const answers = await onEveryClient(urls, (c) => getRecoveryGuardians(c, keys.identityId));
      for (const { hub, value: g } of answers) {
        if (g.offers_admin_guardian) out.push({ url: hub, text: g.admin_guardian_text ?? null });
      }
      if (!out.length && answers.length < urls.length) throw new Error("hub unreachable");
      return out;
    },
    async newPhrase() {
      const phrase = RecoveryPhrase.generate();
      const factorId = randomId();
      pending.set(factorId, { factor: phrase.factor(factorId) });
      return { factorId, words: phrase.words.split(" ") };
    },
    async enrolTotp() {
      const keys = await ownKeys();
      const client = await homeHubClient();
      const e = await enrolRecoveryTotp(client, keys.identityId);
      enrolled.add(e.factor_id);
      pending.set(e.factor_id, { factor: totpFactor(e.factor_id) });
      return { factorId: e.factor_id, otpauthUri: e.otpauth_uri, secret: e.secret_base32 };
    },
    async confirmTotp(factorId, code) {
      const keys = await ownKeys();
      const client = await homeHubClient();
      await confirmRecoveryTotp(client, keys.identityId, factorId, code);
    },
    dropTotps(kept) {
      for (const id of enrolled) {
        if (kept.includes(id)) continue;
        // Tried once: a hub drops by itself, after a day, one no policy names.
        enrolled.delete(id);
        void (async () => {
          const keys = await ownKeys();
          await dropRecoveryTotp(await homeHubClient(), keys.identityId, id);
        })().catch(() => undefined);
      }
    },
    async startPasskey() {
      const keys = await ownKeys();
      const factorId = randomId();
      pending.set(factorId, { baseline: await passkeyBaseline(keys.identityId), hubs: [] });
      return factorId;
    },
    async extendPasskey(factorId) {
      const keys = await ownKeys();
      const policy = await currentPolicy(keys.identityId, await readOwnHomeHubs());
      const keep = policy?.factors.find((f) => f.factor_id === factorId)?.public_data ?? [];
      pending.set(factorId, { baseline: await passkeyBaseline(keys.identityId), hubs: [], keep });
    },
    async registerPasskey(_factorId, hubUrl) {
      const keys = await ownKeys();
      const client = await clientOn(hubUrl);
      if (!client) throw new Error(i18n.t("identity.wizard.passkey.no_session", { hub: hubUrl }));
      const reg = await startPasskeyRegistration(client, keys.identityId);
      window.open(reg.page_url, "_blank", "noopener");
    },
    async passkeyHubs(factorId) {
      const keys = await ownKeys();
      const entry = pending.get(factorId);
      if (!entry?.baseline) return [];
      const data: string[] = [];
      const hubs: string[] = [];
      for (const { hub, value: list } of await onEveryClient(await readOwnHomeHubs(), (c) => listRecoveryPasskeys(c, keys.identityId))) {
        const known = entry.baseline.get(hub) ?? new Set<string>();
        const fresh = list.find((p) => !known.has(p.credential.credential_id_hex));
        if (fresh) {
          data.push(fresh.datum);
          hubs.push(hub);
        }
      }
      if (data.length) pending.set(factorId, { ...entry, factor: passkeyFactor(factorId, [...(entry.keep ?? []), ...data]), hubs });
      return hubs;
    },
    async adminGuardian(hubUrl) {
      const factorId = randomId();
      pending.set(factorId, { factor: adminFactor(factorId, await hubPubkey(hubUrl, CALL)) });
      return factorId;
    },
    friendUnavailable: null,
    friends: {
      async candidates() {
        const me = (await ownKeys()).identityId;
        return (await listFriends())
          .filter((f) => f.public_key !== me)
          .map((f) => ({ id: f.public_key, name: f.display_name || f.public_key.slice(0, 8) }));
      },
      invites: guardianInvites,
      invite: inviteGuardian,
      forget: forgetGuardianInvite,
      async add(friendId) {
        const guardian = acceptedFriend(friendId);
        if (!guardian) throw new Error(i18n.t("identity.wizard.error.lost_guardian"));
        const factorId = randomId();
        pending.set(factorId, { factor: friendFactor(factorId, guardian), friend: guardian });
        return factorId;
      },
      subscribe: onGuardianInvitesChanged,
    },
    async review(guardians, threshold, waitDays): Promise<PolicyReview> {
      const { keys, body: b } = await body(guardians, threshold, waitDays);
      let refusal: string | null = null;
      try {
        validateRecoveryPolicy({ ...b, identity_id: keys.identityId, control_seq: keys.chain.sequence, sequence: 1, issued_at: 0 });
      } catch (e) {
        refusal = e instanceof Error ? e.message : String(e);
      }
      return reviewPolicy(i18n.t, { threshold, factors: b.factors, home_hubs: b.home_hubs, refusal }, guardians, async () => {
        const answers = await fromEveryHub(notDown(b.home_hubs.map((h) => h.url)), (h) => hubInfo(h, CALL));
        return answers.flatMap((x) => (x.ok && !x.value.capabilities?.includes("recovery.simple") ? [x.hubUrl] : []));
      });
    },
    async sign(guardians, threshold, waitDays) {
      // Another tab may have moved the chain: sign on the head it left.
      await refreshOwnControl().catch(() => undefined);
      const { keys, body: b } = await body(guardians, threshold, waitDays);
      // The hubs refuse a policy naming a friend their table does not hold,
      // and the table is replaced whole: write every friend of this policy first.
      // The very acceptance each factor was made from: one kept since may have
      // another salt, and the hubs would refuse the policy (#1132).
      const friends: FriendGuardian[] = [];
      let tables: Awaited<ReturnType<typeof getRecoveryGuardians>>["friends"] | null = null;
      for (const g of guardians.filter((x) => x.kind === "friend")) {
        const factor = b.factors.find((x) => x.factor_id === g.factorId);
        const held = [pending.get(g.factorId)?.friend, g.friendId ? acceptedFriend(g.friendId) : null];
        let f = factor && held.find((x) => x && friendFactor(factor.factor_id, x).public_data[0] === factor.public_data[0]);
        if (factor && !f) {
          tables ??= (await onEveryClient(notDown(await readOwnHomeHubs()), (c) => getRecoveryGuardians(c, keys.identityId))).flatMap((a) => a.value.friends);
          f = await friendInTable(factor, keys.identityId, tables);
        }
        if (!f) throw new Error(i18n.t("identity.wizard.error.lost_guardian"));
        friends.push(f);
      }
      // Every home hub at once: one that is down misses the table, then
      // refuses the policy, and the page shows the policy naming it.
      const clients = new Map<string, WavvonClient>();
      for (const hub of notDown(await readOwnHomeHubs())) {
        const client = await clientOn(hub);
        if (client) clients.set(hub, client);
      }
      const put = await toEveryHub([...clients.keys()], (hub) => putRecoveryFriends(clients.get(hub)!, keys.identityId, friends));
      if (!put.accepted.length) throw put.failed[0]?.error ?? new Error(i18n.t("identity.wizard.passkey.no_session", { hub: "" }));
      // Signed here and written to the home hubs that answer: one found down
      // is not waited on, and is named as behind.
      const policy = keys.signRecoveryPolicy({ ...b, issued_at: Math.floor(Date.now() / 1000) });
      const hubUrls = policy.home_hubs.map((h) => h.url);
      const up = notDown(hubUrls);
      // With one down, the copying hub would wait on it: the resend does it later.
      if (up.length === hubUrls.length) await copyTotpSecrets(policy, keys.identityId, up);
      // What a home hub that misses it needs once it is back: the friend table
      // and this very policy (#1061). Kept first: the page may close from here on.
      keepPolicy(policy, friends);
      // With today's notes until a hub holds the new policy.
      const notes = guardianNotes();
      const next: typeof notes = {};
      for (const g of guardians) {
        next[g.factorId] = { ...notes[g.factorId], label: g.label, place: g.place, addedAt: g.addedAt ?? notes[g.factorId]?.addedAt, friendId: g.friendId };
      }
      saveGuardianNotes({ ...notes, ...next });
      await anchorRecoveryPolicy(keys, policy, up, CALL);
      const out = await toEveryHub(up, (hub) => putRecoveryPolicy(hub, policy, CALL));
      if (!out.accepted.length) throw out.failed[0]?.error ?? new Error("no home hub took the policy");
      rememberPolicySeq(policy.sequence);
      const took = new Set(out.accepted.map(trim));
      rememberPolicyMissed(policy.sequence, [...new Set([...hubUrls.filter((h) => !took.has(trim(h))), ...put.failed.map((f) => f.hubUrl)])]);
      dropAcceptedGuardianNotices();
      saveGuardianNotes(next);
      await updateIdentity(keys.identityId, { recovery_review: false });
      await refreshIdentityStatus();
    },
  };
}

// ---- the master's answer to a recovery (identity-control-ux.md §6) ----

export async function cancelOwnRecovery(requestHash: string, provenKinds: import("@wavvon/ui").GuardianKind[]): Promise<void> {
  // What is proven by now, not when the banner was drawn: the notice names those guardians.
  const now = (await refreshIdentityStatus().catch(() => null))?.recoveries.find((r) => r.requestHash === requestHash);
  const proven = now?.provenKinds ?? provenKinds;
  const keys = await ownKeys();
  const out = await cancelRecovery(keys, requestHash, await readOwnHomeHubs(), CALL);
  if (!out.accepted.length) throw out.failed[0]?.error ?? new Error("no home hub took the cancel");
  if (proven.length) addIdentityNotice({ id: crypto.randomUUID(), kind: "recovery_cancelled", provenKinds: proven });
  await refreshIdentityStatus();
}

// ---- a friend's approval (identity-control-ux.md §6) ----

export async function approveFriendRecovery(a: StoredApproval): Promise<void> {
  const keys = await ownKeys();
  await approveAsFriend(keys, {
    identity_id: a.identityId,
    request_id: a.requestId,
    request_hash: a.requestHash,
    factor_id: a.factorId,
    salt: a.salt,
    running_hub_url: a.runningHubUrl,
  }, CALL);
  dropApproval(a.requestHash);
}

export function declineFriendRecovery(requestHash: string): void {
  dropApproval(requestHash);
}

// ---- a hub admin's queue (identity-recovery-guardians.md §2) ----

export function adminRecoveryQueue(client: () => Promise<WavvonClient>): RecoveryQueueActions {
  return {
    list: async () => listAdminRecoveryRequests(await client()),
    decide: async (r, decision) => {
      await decideAdminRecovery(await client(), r.request_hash, r.factor_id, decision);
    },
    code: async (r) =>
      deviceFingerprint((await getRecoveryRequest((await client()).hubUrl, r.identity_id, r.request_id, CALL)).request.new_controller),
  };
}

// ---- the recovering device (identity-control-ux.md §7) ----

const ATTEMPT_KEY = "\u0000recovery-attempt";
/** An attempt given up while its request may still be open: the next one of the same identity takes its place. */
const GIVEN_UP_KEY = "\u0000recovery-attempt-given-up";

async function loadAttempt(key = ATTEMPT_KEY): Promise<RecoveryAttempt | null> {
  const db = await identityDb();
  const raw = (await db.get(KEY_STORE, key)) as RecoveryAttemptState | undefined;
  return raw ? RecoveryAttempt.fromJSON(raw) : null;
}

async function saveAttempt(a: RecoveryAttempt | null, key = ATTEMPT_KEY): Promise<void> {
  const db = await identityDb();
  if (a) await db.put(KEY_STORE, a.toJSON(), key);
  else await db.delete(KEY_STORE, key);
}

function attemptView(a: RecoveryAttempt, v: RecoveryRequestView): RecoveryAttemptView {
  return {
    identityId: a.identityId,
    runningHub: a.state.running_hub_url,
    threshold: v.threshold,
    factors: a.factors.map((f) => ({
      factorId: f.factor_id,
      kind: f.kind,
      proven: v.proven_factor_ids.includes(f.factor_id),
      passkeyPages: f.kind === "passkey" ? a.passkeyPages(f.factor_id).length : undefined,
    })),
    state: v.state,
    waitEndsAt: v.wait_ends_at ?? null,
    final: v.state === "open" && !recoveryCancellable(v),
    earlier: !!a.state.earlier,
    vouched: !!v.vouch,
    fingerprint: deviceFingerprint(a.newController),
  };
}

/** The attempt running on this device, as its status page shows it; null when there is none. */
export async function currentRecoveryAttempt(): Promise<RecoveryAttemptView | null> {
  const a = await loadAttempt();
  if (!a) return null;
  try {
    return attemptView(a, await a.status(CALL));
  } catch {
    return {
      identityId: a.identityId,
      runningHub: a.state.running_hub_url,
      threshold: a.guardiansNeeded,
      factors: a.factors.map((f) => ({ factorId: f.factor_id, kind: f.kind, proven: false })),
      unknown: true,
      state: "open",
      waitEndsAt: null,
      vouched: false,
      fingerprint: deviceFingerprint(a.newController),
    };
  }
}

function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}

export function recoverActions(): RecoverActions {
  async function current(): Promise<RecoveryAttempt> {
    const a = await loadAttempt();
    if (!a) throw new Error("no recovery in progress");
    return a;
  }
  return {
    async openBackup(password): Promise<BackupHint | null> {
      const file = await pickFile(".wavvon-backup,application/json");
      if (!file) return null;
      const account = await decryptBackup(await file.text(), password);
      return { identityId: account.identity_id, label: account.label, homeHubs: account.home_hubs.map(trim) };
    },
    async findByPhrase(hubUrl, words) {
      const phrase = RecoveryPhrase.fromWords(words);
      return (await lookupRecoveryPhrase(trim(hubUrl), phrase, CALL)).map((h) => h.identity_id);
    },
    async passkeyLookupAvailable(hubUrl) {
      return ((await hubInfo(trim(hubUrl), CALL)).capabilities ?? []).includes("recovery.passkey.lookup");
    },
    async startPasskeyLookup(hubUrl) {
      // The tab opens before the call so a popup blocker sees the click.
      const tab = window.open("", "_blank");
      // The hub's page gets no handle on this app's tab.
      if (tab) tab.opener = null;
      try {
        const l = await startPasskeyLookup(trim(hubUrl), CALL);
        if (tab) tab.location.href = l.page_url;
        else window.open(l.page_url, "_blank", "noopener");
        return l.lookup_id;
      } catch (e) {
        tab?.close();
        throw e;
      }
    },
    async readPasskeyLookup(hubUrl, lookupId) {
      return (await getPasskeyLookup(trim(hubUrl), lookupId, CALL)).identity_ids;
    },
    async start(identityId, hubs, deviceLabel, words) {
      // Under the policy that holds these words, which may have been replaced
      // since; else the first there is.
      const phrase = words ? RecoveryPhrase.fromWords(words) : null;
      const from = phrase
        ? (await recoveryPolicies(identityId, hubs.map(trim), CALL)).find((s) => s.policy.factors.some((f) => f.public_data[0] === phrase.publicKey))
        : undefined;
      const givenUp = await loadAttempt(GIVEN_UP_KEY);
      const replaces = givenUp?.identityId === identityId ? givenUp : undefined;
      const a = await startRecovery(identityId, hubs.map(trim), { ...CALL, deviceLabel, from, replaces });
      await saveAttempt(a);
      await saveAttempt(null, GIVEN_UP_KEY);
      let view = await a.status(CALL);
      if (phrase) {
        try {
          view = await a.provePhrase(phrase, CALL);
        } catch {
          // the phrase found the identity but is not its guardian any more: prove the rest
        }
      }
      return attemptView(a, view);
    },
    async provePhrase(words) {
      const a = await current();
      return attemptView(a, await a.provePhrase(RecoveryPhrase.fromWords(words), CALL));
    },
    async proveTotp(factorId, code) {
      const a = await current();
      return attemptView(a, await a.proveTotp(factorId, code, CALL));
    },
    async openPasskeyPage(factorId, index) {
      const a = await current();
      const url = a.passkeyPages(factorId)[index];
      if (url) window.open(url, "_blank", "noopener");
    },
    async refresh() {
      const a = await current();
      return attemptView(a, await a.status(CALL));
    },
    async complete() {
      const a = await current();
      const { keys } = await a.complete(CALL);
      const { account } = await saveIdentityKeys(keys, { recovery_review: true });
      await keepHomeHubs(account.id, a.state.policy.home_hubs);
      setActiveAccountId(account.id);
      await saveAttempt(null);
    },
    async otherGuardians() {
      const a = await current();
      const now = await a.status(CALL);
      if (now.proven_factor_ids.length >= now.threshold) return attemptView(a, now);
      const { request, read_from, home_hub_urls, device_label } = a.state;
      const hubs = read_from ?? home_hub_urls;
      const all = await recoveryPolicies(a.identityId, hubs, CALL);
      const same = (s: RecoveryStart) => s.chain.sequence === request.based_on_seq && recoveryPolicyHash(s.policy) === request.policy_hash;
      const from = all[(all.findIndex(same) + 1) % all.length];
      if (!from || same(from)) return null;
      const next = await startRecovery(a.identityId, hubs, { ...CALL, deviceLabel: device_label, from, replaces: a });
      await saveAttempt(next);
      return attemptView(next, await next.status(CALL));
    },
    async abandon(mayBeOpen) {
      if (mayBeOpen) await saveAttempt(await current(), GIVEN_UP_KEY);
      await saveAttempt(null);
    },
  };
}
