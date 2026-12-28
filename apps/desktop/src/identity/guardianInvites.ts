import { sendIds } from "@wavvon/core";
import { invoke } from "@tauri-apps/api/core";
import i18n from "@wavvon/i18n";
import { withAnswer } from "@wavvon/ui";
import type { GuardianAnswer, DmGuardian, GuardianInvite } from "@wavvon/ui";
import type { Conversation, DmMessageFull, Friend } from "../types";
import {
  addIdentityNotice,
  currentIdentityStatus,
  GUARDIAN_ANSWERS_KEY,
  GUARDIAN_INVITES_KEY,
  guardianNotes,
  readSynced,
  rememberPolicyFriends,
  saveGuardianNotes,
  setFriendRestorer,
  writeSynced,
} from "./status";

// A friend as a recovery guardian, the desktop half of web's
// platform/guardianInvites.ts (decisions.md, "A guardian invitation is a
// direct message"). Signing and verifying run in recovery.rs; what the master
// waits for and the verified acceptances ride the synced settings map.

/** The friend's acceptance and its salt, as recovery.rs makes and reads it. */
interface FriendGuardian {
  friend_id: string;
  salt: string;
  friend_hubs?: string[];
  acceptance: { accepted_at: number };
}

interface StoredInvite {
  name: string;
  conversationId: string;
  invitedAt: number;
  guardian?: FriendGuardian;
}

const listeners = new Set<() => void>();

export function onGuardianInvitesChanged(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

function save<T>(key: string, v: Record<string, T>): void {
  writeSynced(key, v);
  for (const fn of listeners) fn();
}

const invites = () => readSynced<StoredInvite>(GUARDIAN_INVITES_KEY);

/** The shell refuses a guardian DM to a peer with no device: say it in words. */
function sendError(e: unknown): Error {
  return new Error(String(e) === "dm:recipient_has_no_devices" ? i18n.t("identity.guardian_invite.no_devices") : String(e));
}

// ---- the master ----

export function guardianInvites(): GuardianInvite[] {
  return Object.entries(invites()).map(([friendId, i]) => ({ friendId, name: i.name, invitedAt: i.invitedAt, accepted: !!i.guardian }));
}

export function acceptedFriend(friendId: string): FriendGuardian | null {
  return invites()[friendId]?.guardian ?? null;
}

/** Keeps the friends `policy` names that this device does not hold: after a
 *  recovery the home hubs have the only copy. */
setFriendRestorer(async (policy) => {
  const missing = () => {
    const notes = guardianNotes();
    return policy.factors.filter((f) => f.kind === "friend" && !acceptedFriend(notes[f.factor_id]?.friendId ?? ""));
  };
  if (!missing().length) return;
  const table = await invoke<{ commitment: string; guardian: FriendGuardian }[]>("recovery_friend_table");
  const names = new Map((await invoke<Friend[]>("list_friends").catch(() => [])).map((f) => [f.public_key, f.display_name]));
  for (const factor of missing()) {
    const guardian = table.find((r) => r.commitment === factor.public_data[0])?.guardian;
    if (!guardian) continue;
    const friendId = guardian.friend_id;
    const at = guardian.acceptance.accepted_at;
    const held: StoredInvite | undefined = invites()[friendId];
    const name = held?.name ?? (names.get(friendId) || friendId.slice(0, 8));
    save(GUARDIAN_INVITES_KEY, { ...invites(), [friendId]: { conversationId: held?.conversationId ?? "", invitedAt: held?.invitedAt ?? at, name, guardian } });
    const notes = guardianNotes();
    saveGuardianNotes({ ...notes, [factor.factor_id]: { label: name, addedAt: at, ...notes[factor.factor_id], friendId } });
  }
  if (missing().length) return;
  // What a home hub left behind needs before this policy.
  const notes = guardianNotes();
  rememberPolicyFriends(policy.factors.filter((f) => f.kind === "friend").map((f) => acceptedFriend(notes[f.factor_id]?.friendId ?? "")));
});

function sendGuardian(conversationId: string, content: string, guardian: DmGuardian): Promise<number> {
  return sendIds.send(`dm-item/${conversationId}`, guardian, (id) => invoke<number>("send_dm_guardian", { id, conversationId, content, guardian }));
}

/** Where a friend is reached, as our home hub holds it; none for one local there. */
async function friendAddress(friendId: string): Promise<string | undefined> {
  const friends = await invoke<Friend[]>("list_friends").catch(() => []);
  return friends.find((f) => f.public_key === friendId)?.hub_url ?? undefined;
}

export async function inviteGuardian(friendId: string, name: string): Promise<void> {
  const me = currentIdentityStatus()?.identityId;
  if (!me) throw new Error("No identity");
  const hubUrl = await friendAddress(friendId);
  const conv = await invoke<Conversation>("create_conversation", { members: [friendId], memberHubs: hubUrl ? { [friendId]: hubUrl } : undefined });
  const guardian: DmGuardian = { type: "invitation", identity_id: me };
  // The hub's time: the answer is dated by the hub too.
  const invitedAt = await sendGuardian(conv.id, i18n.t("identity.guardian_invite.dm.invitation"), guardian).catch((e: unknown) => {
    throw sendError(e);
  });
  save(GUARDIAN_INVITES_KEY, { ...invites(), [friendId]: { name, conversationId: conv.id, invitedAt } });
}

export function forgetGuardianInvite(friendId: string): void {
  const all = invites();
  delete all[friendId];
  save(GUARDIAN_INVITES_KEY, all);
}

// One at a time: two home hubs deliver the same answer twice, and each run
// would draw its own salt.
let answers: Promise<void> = Promise.resolve();

/** Reads one answer from a DM. Only an answer to an invitation this identity sent counts. */
export function takeGuardianAnswer(sender: string, g: DmGuardian): Promise<void> {
  const run = answers.then(() => takeAnswer(sender, g));
  answers = run.catch(() => undefined);
  return run;
}

async function takeAnswer(sender: string, g: DmGuardian): Promise<void> {
  if (g.type === "invitation") return;
  const all = invites();
  const invite = all[sender];
  const me = currentIdentityStatus()?.identityId;
  if (!invite || invite.guardian || !me) return;
  if (g.type === "decline") {
    if (g.identity_id !== me) return;
    delete all[sender];
    save(GUARDIAN_INVITES_KEY, all);
    addIdentityNotice({ id: crypto.randomUUID(), kind: "guardian_answered", name: invite.name, accepted: false });
    return;
  }
  if (g.acceptance.friend_id !== sender) return;
  let guardian: FriendGuardian;
  try {
    guardian = await invoke<FriendGuardian>("recovery_friend_guardian", { acceptance: g.acceptance, friendHub: await friendAddress(sender) });
  } catch {
    return;
  }
  // Read again: the user may have withdrawn the invitation meanwhile.
  const held = invites()[sender];
  if (!held || held.guardian || held.invitedAt !== invite.invitedAt) return;
  save(GUARDIAN_INVITES_KEY, { ...invites(), [sender]: { ...held, guardian } });
  addIdentityNotice({ id: crypto.randomUUID(), kind: "guardian_answered", name: invite.name, accepted: true });
}

/** Looks for answers in the conversations of every friend still waited for. */
export async function checkGuardianAnswers(conversationId?: string): Promise<void> {
  const waiting = Object.values(invites()).filter((i) => !i.guardian && (!conversationId || i.conversationId === conversationId));
  for (const invite of waiting) {
    const msgs = await invoke<DmMessageFull[]>("get_dm_messages", { conversationId: invite.conversationId }).catch(() => []);
    for (const m of msgs) {
      if (m.guardian && m.created_at >= invite.invitedAt) await takeGuardianAnswer(m.sender, m.guardian);
    }
  }
}

// ---- the friend ----

/** How this identity answered each inviter, invitation by invitation. */
export function guardianAnswers(): Record<string, GuardianAnswer[]> {
  // One answer per person was kept before.
  return Object.fromEntries(Object.entries(readSynced<unknown>(GUARDIAN_ANSWERS_KEY)).filter((e): e is [string, GuardianAnswer[]] => Array.isArray(e[1])));
}

export async function answerGuardianInvite(conversationId: string, inviterId: string, accept: boolean, invitedAt: number): Promise<void> {
  const guardian: DmGuardian = accept
    ? { type: "acceptance", acceptance: await invoke<{ identity_id: string; friend_id: string }>("recovery_accept_guardian", { inviterId }) }
    : { type: "decline", identity_id: inviterId };
  await sendGuardian(
    conversationId,
    i18n.t(accept ? "identity.guardian_invite.dm.accepted" : "identity.guardian_invite.dm.declined"),
    guardian,
  ).catch((e: unknown) => {
    throw sendError(e);
  });
  save(GUARDIAN_ANSWERS_KEY, { ...guardianAnswers(), [inviterId]: withAnswer(guardianAnswers()[inviterId], { answer: accept ? "accepted" : "declined", invitedAt }) });
}
