import {
  acceptGuardianRole,
  friendFactor,
  friendGuardian,
  getHomeHubDesignation,
  verifyControlChain,
  type Factor,
  type FriendGuardian,
  type GuardianMessage,
  type RecoveryPolicy,
} from "@wavvon/sdk";
import i18n from "@wavvon/i18n";
import { withAnswer } from "@wavvon/ui";
import type { GuardianAnswer, GuardianInvite } from "@wavvon/ui";
import { activeIdentityKeys } from "@identity/index";
import { getScoped, setScoped } from "../utils/accountScope";
import { SESSION_RETRY } from "./hubClients";
import { readOwnHomeHubs } from "./commands/identity";
import { createConversation, getDmMessages, sendDmMessage } from "./commands/dms";
import { listFriends } from "./commands/friends";
import { addIdentityNotice, guardianNotes, saveGuardianNotes } from "./identityStatus";

// A friend as a recovery guardian (decisions.md, "A guardian invitation is a
// direct message"): the invitation and the answer are E2E DMs carrying a
// `guardian` object. What the master waits for, and the verified acceptances
// not yet in a signed policy, ride the synced prefs blob under INVITES_KEY so
// every device of the identity sees them; the friend's answers are kept the
// same way, so Accept does not come back on another device.

const INVITES_KEY = "wavvon.guardianInvites";
const ANSWERS_KEY = "wavvon.guardianAnswers";
const CALL = { retry: SESSION_RETRY };

interface StoredInvite {
  name: string;
  conversationId: string;
  invitedAt: number;
  /** Set once the friend's acceptance verified. */
  guardian?: FriendGuardian;
}

function read<T>(key: string): Record<string, T> {
  try {
    return JSON.parse(getScoped(key) ?? "{}") as Record<string, T>;
  } catch {
    return {};
  }
}

function write<T>(key: string, v: Record<string, T>): void {
  setScoped(key, JSON.stringify(v));
  for (const fn of listeners) fn();
}

const listeners = new Set<() => void>();

export function onGuardianInvitesChanged(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

async function ownKeys() {
  const keys = await activeIdentityKeys();
  if (!keys) throw new Error("No identity");
  return keys;
}

// ---- the master ----

/** Every friend asked, with where each stands. */
export function guardianInvites(): GuardianInvite[] {
  return Object.entries(read<StoredInvite>(INVITES_KEY)).map(([friendId, i]) => ({
    friendId,
    name: i.name,
    invitedAt: i.invitedAt,
    accepted: !!i.guardian,
  }));
}

/** The verified acceptance of `friendId`, for the policy and the friend table. */
export function acceptedFriend(friendId: string): FriendGuardian | null {
  return read<StoredInvite>(INVITES_KEY)[friendId]?.guardian ?? null;
}

type TableRow = Omit<FriendGuardian, "acceptance"> & { acceptance?: FriendGuardian["acceptance"] };

/** The friend `factor` names, among `table` as a home hub answers it. A row
 *  from an older hub has no acceptance. */
export async function friendInTable(factor: Factor, identityId: string, table: TableRow[]): Promise<FriendGuardian | null> {
  const row = table.find((r) => friendFactor(factor.factor_id, r).public_data[0] === factor.public_data[0]);
  if (!row?.acceptance || row.acceptance.friend_id !== row.friend_id) return null;
  const checked = await friendGuardian(identityId, row.acceptance, row.friend_hubs).catch(() => null);
  return checked && { ...checked, salt: row.salt };
}

/** The friend guardians `policy` names that this device does not hold: after a
 *  recovery the home hubs have the only copy. */
export function friendsToRestore(policy: RecoveryPolicy): RecoveryPolicy["factors"] {
  const notes = guardianNotes();
  return policy.factors.filter((f) => f.kind === "friend" && !acceptedFriend(notes[f.factor_id]?.friendId ?? ""));
}

/** Keeps the friends of `table`, as a home hub answers it, that `policy` names
 *  and this device does not hold. A row from an older hub has no acceptance. */
export async function keepFriendGuardians(
  policy: RecoveryPolicy,
  identityId: string,
  table: TableRow[],
  nameOf: (friendId: string) => string,
): Promise<void> {
  for (const factor of friendsToRestore(policy)) {
    const guardian = await friendInTable(factor, identityId, table);
    if (!guardian) continue;
    const friendId = guardian.friend_id;
    const at = guardian.acceptance.accepted_at;
    const all = read<StoredInvite>(INVITES_KEY);
    const held: StoredInvite | undefined = all[friendId];
    const name = held?.name ?? nameOf(friendId);
    all[friendId] = {
      conversationId: held?.conversationId ?? "",
      invitedAt: held?.invitedAt ?? at,
      name,
      guardian,
    };
    write(INVITES_KEY, all);
    const notes = guardianNotes();
    saveGuardianNotes({ ...notes, [factor.factor_id]: { label: name, addedAt: at, ...notes[factor.factor_id], friendId } });
  }
}

/** Where a friend is reached, as our home hub holds it; none for one local there. */
async function friendAddress(friendId: string): Promise<string | undefined> {
  const friends = await listFriends().catch(() => []);
  return friends.find((f) => f.public_key === friendId)?.hub_url ?? undefined;
}

/** Sends the invitation. It needs an encrypted conversation: the answer carries a signature only the friend's devices make. */
export async function inviteGuardian(friendId: string, name: string): Promise<void> {
  const keys = await ownKeys();
  const hubUrl = await friendAddress(friendId);
  const conv = await createConversation(friendId, hubUrl ? { hubUrl } : undefined);
  // The hub's time: the answer is dated by the hub too.
  const invitedAt = await sendDmMessage(conv.id, {
    content: i18n.t("identity.guardian_invite.dm.invitation"),
    guardian: { type: "invitation", identity_id: keys.identityId },
  });
  const all = read<StoredInvite>(INVITES_KEY);
  all[friendId] = { name, conversationId: conv.id, invitedAt };
  write(INVITES_KEY, all);
}

/** Stops waiting for a friend, or forgets an acceptance the user no longer wants. */
export function forgetGuardianInvite(friendId: string): void {
  const all = read<StoredInvite>(INVITES_KEY);
  delete all[friendId];
  write(INVITES_KEY, all);
}

/** The friend's home hubs, where a recovery's approval request must reach
 *  them. Our own home hubs may never have heard of someone on another hub; the
 *  address on the friend row is kept when no list can be read now. */
async function friendHubs(acceptance: FriendGuardian["acceptance"]): Promise<string[]> {
  const address = await friendAddress(acceptance.friend_id);
  try {
    const chain = await verifyControlChain(acceptance.friend_id, acceptance.signer_chain);
    for (const hub of [...(await readOwnHomeHubs()), ...(address ? [address] : [])]) {
      const list = await getHomeHubDesignation(hub, acceptance.friend_id, { ...CALL, chain }).catch(() => null);
      if (list?.hubs.length) return list.hubs;
    }
  } catch {
    // An unreadable chain fails verification below anyway.
  }
  return address ? [address] : [];
}

// One at a time: two home hubs deliver the same answer twice, and each run
// would draw its own salt.
let answers: Promise<void> = Promise.resolve();

/** Reads one answer from a DM. Only an answer to an invitation this identity sent counts. */
export function takeGuardianAnswer(sender: string, g: GuardianMessage): Promise<void> {
  const run = answers.then(() => takeAnswer(sender, g));
  answers = run.catch(() => undefined);
  return run;
}

async function takeAnswer(sender: string, g: GuardianMessage): Promise<void> {
  if (g.type === "invitation") return;
  const all = read<StoredInvite>(INVITES_KEY);
  const invite = all[sender];
  if (!invite || invite.guardian) return;
  const keys = await ownKeys();
  if (g.type === "decline") {
    if (g.identity_id !== keys.identityId) return;
    delete all[sender];
    write(INVITES_KEY, all);
    addIdentityNotice({ id: crypto.randomUUID(), kind: "guardian_answered", name: invite.name, accepted: false });
    return;
  }
  if (g.acceptance.friend_id !== sender) return;
  let guardian: FriendGuardian;
  try {
    guardian = await friendGuardian(keys.identityId, g.acceptance, await friendHubs(g.acceptance));
  } catch {
    return;
  }
  // Read again: another tab may have taken this answer meanwhile, or the user
  // may have withdrawn the invitation.
  const now = read<StoredInvite>(INVITES_KEY);
  const held = now[sender];
  if (!held || held.guardian || held.invitedAt !== invite.invitedAt) return;
  write(INVITES_KEY, { ...now, [sender]: { ...held, guardian } });
  addIdentityNotice({ id: crypto.randomUUID(), kind: "guardian_answered", name: invite.name, accepted: true });
}

/** Looks for answers in the conversations of every friend still waited for:
 *  at start, and when a DM arrives in one of them. */
export async function checkGuardianAnswers(conversationId?: string): Promise<void> {
  const waiting = Object.values(read<StoredInvite>(INVITES_KEY)).filter((i) => !i.guardian && (!conversationId || i.conversationId === conversationId));
  for (const invite of waiting) {
    const msgs = await getDmMessages(invite.conversationId).catch(() => []);
    for (const m of msgs) {
      if (m.guardian && m.created_at >= invite.invitedAt) await takeGuardianAnswer(m.sender, m.guardian as GuardianMessage);
    }
  }
}

// ---- the friend ----

/** How this identity answered each inviter, invitation by invitation. */
export function guardianAnswers(): Record<string, GuardianAnswer[]> {
  // One answer per person was kept before.
  return Object.fromEntries(Object.entries(read<unknown>(ANSWERS_KEY)).filter((e): e is [string, GuardianAnswer[]] => Array.isArray(e[1])));
}

/** Answers an invitation from `inviterId`, in the conversation it came in. */
export async function answerGuardianInvite(conversationId: string, inviterId: string, accept: boolean, invitedAt: number): Promise<void> {
  const keys = await ownKeys();
  const guardian: GuardianMessage = accept
    ? { type: "acceptance", acceptance: acceptGuardianRole(keys, inviterId) }
    : { type: "decline", identity_id: inviterId };
  await sendDmMessage(conversationId, {
    content: i18n.t(accept ? "identity.guardian_invite.dm.accepted" : "identity.guardian_invite.dm.declined"),
    guardian,
  });
  write(ANSWERS_KEY, { ...guardianAnswers(), [inviterId]: withAnswer(guardianAnswers()[inviterId], { answer: accept ? "accepted" : "declined", invitedAt }) });
}
