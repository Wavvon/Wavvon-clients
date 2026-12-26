import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerTo } from "@wavvon/ui";
import { friendFactor, friendGuardian, type RecoveryPolicy } from "@wavvon/sdk";

const ME = "a".repeat(64);
const ANNA = "b".repeat(64);
const OTHER = "c".repeat(64);

const sent = vi.hoisted(() => ({ list: [] as unknown[] }));
const notices = vi.hoisted(() => ({ list: [] as unknown[] }));
const createConversation = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => ({ id: "conv-anna" })));
const store = vi.hoisted(() => new Map<string, string>());

vi.mock("@wavvon/sdk", async (orig) => ({
  ...(await orig<typeof import("@wavvon/sdk")>()),
  friendGuardian: vi.fn(async (identityId: string, acceptance: { identity_id: string; friend_id: string; ok?: boolean }, hubs?: string[]) => {
    if (!acceptance.ok || acceptance.identity_id !== identityId) throw new Error("does not verify");
    return { friend_id: acceptance.friend_id, salt: "s".repeat(64), friend_hubs: hubs ?? [], acceptance };
  }),
  acceptGuardianRole: vi.fn((_keys: unknown, identityId: string) => ({ identity_id: identityId, friend_id: ME })),
  verifyControlChain: vi.fn(async () => { throw new Error("no chain"); }),
}));
vi.mock("@identity/index", () => ({ activeIdentityKeys: async () => ({ identityId: ME }) }));
vi.mock("../../utils/accountScope", () => ({
  getScoped: (k: string) => store.get(k) ?? null,
  setScoped: (k: string, v: string) => void store.set(k, v),
}));
vi.mock("../commands/identity", () => ({ readOwnHomeHubs: async () => [] }));
vi.mock("../commands/dms", () => ({
  createConversation,
  getDmMessages: async () => [],
  sendDmMessage: vi.fn(async (_conv: string, p: unknown) => void sent.list.push(p)),
}));
const friends = vi.hoisted(() => ({ list: [] as { public_key: string; hub_url?: string }[] }));
vi.mock("../commands/friends", () => ({ listFriends: async () => friends.list }));
const notes = vi.hoisted(() => ({ map: {} as Record<string, { label?: string; friendId?: string }> }));
vi.mock("../identityStatus", () => ({
  addIdentityNotice: (n: unknown) => void notices.list.push(n),
  guardianNotes: () => notes.map,
  saveGuardianNotes: (n: typeof notes.map) => void (notes.map = n),
}));

import { acceptedFriend, answerGuardianInvite, guardianAnswers, friendsToRestore, guardianInvites, inviteGuardian, keepFriendGuardians, takeGuardianAnswer } from "../guardianInvites";

beforeEach(() => {
  vi.mocked(friendGuardian).mockClear();
  store.clear();
  sent.list = [];
  notices.list = [];
  notes.map = {};
  friends.list = [];
});

describe("a friend on another hub", () => {
  it("is invited there, and keeps that address when no home hub list can be read", async () => {
    friends.list = [{ public_key: ANNA, hub_url: "https://b.example" }];
    await inviteGuardian(ANNA, "Anna");
    expect(createConversation).toHaveBeenLastCalledWith(ANNA, { hubUrl: "https://b.example" });
    await takeGuardianAnswer(ANNA, { type: "acceptance", acceptance: { identity_id: ME, friend_id: ANNA, accepted_at: 7, ok: true } } as never);
    expect(acceptedFriend(ANNA)?.friend_hubs).toEqual(["https://b.example"]);
  });
});

describe("a device that recovered the identity", () => {
  const salt = "5".repeat(32);
  const factor = friendFactor("f1", { salt, friend_id: ANNA });
  const policy = { factors: [factor] } as unknown as RecoveryPolicy;
  const row = (acceptance?: unknown) => ({ friend_id: ANNA, salt, friend_hubs: [], acceptance }) as never;
  const accepted = { identity_id: ME, friend_id: ANNA, accepted_at: 7, ok: true };

  it("takes its friend guardians back from the hub, under the salt the policy names", async () => {
    await keepFriendGuardians(policy, ME, [row(accepted)], () => "Anna");
    expect(acceptedFriend(ANNA)?.salt).toBe(salt);
    expect(notes.map.f1).toMatchObject({ label: "Anna", friendId: ANNA });
    expect(friendsToRestore(policy)).toEqual([]);
  });

  it("leaves out a row without an acceptance, or with one that does not verify", async () => {
    for (const a of [undefined, { ...accepted, ok: false }, { ...accepted, friend_id: OTHER }]) await keepFriendGuardians(policy, ME, [row(a)], () => "Anna");
    expect(acceptedFriend(ANNA)).toBeNull();
    expect(friendsToRestore(policy)).toHaveLength(1);
  });
});

describe("the master's invitation", () => {
  it("is sent as a DM naming this identity, and waits", async () => {
    await inviteGuardian(ANNA, "Anna");
    expect(sent.list).toEqual([expect.objectContaining({ guardian: { type: "invitation", identity_id: ME } })]);
    expect(guardianInvites()).toEqual([{ friendId: ANNA, name: "Anna", invitedAt: expect.any(Number), accepted: false }]);
  });

  it("takes a verified acceptance from the friend asked", async () => {
    await inviteGuardian(ANNA, "Anna");
    await takeGuardianAnswer(ANNA, { type: "acceptance", acceptance: { identity_id: ME, friend_id: ANNA, ok: true } as never });
    expect(guardianInvites()[0].accepted).toBe(true);
    expect(acceptedFriend(ANNA)?.friend_id).toBe(ANNA);
    expect(notices.list).toEqual([expect.objectContaining({ kind: "guardian_answered", accepted: true, name: "Anna" })]);
  });

  it("takes an answer delivered twice once: a second run would draw another salt", async () => {
    await inviteGuardian(ANNA, "Anna");
    const answer = { type: "acceptance", acceptance: { identity_id: ME, friend_id: ANNA, ok: true } as never } as const;
    await Promise.all([takeGuardianAnswer(ANNA, answer), takeGuardianAnswer(ANNA, answer)]);
    expect(vi.mocked(friendGuardian)).toHaveBeenCalledTimes(1);
    expect(notices.list).toHaveLength(1);
  });

  it("ignores an acceptance that does not verify, one signed by someone else, and answers nobody was asked for", async () => {
    await inviteGuardian(ANNA, "Anna");
    await takeGuardianAnswer(ANNA, { type: "acceptance", acceptance: { identity_id: ME, friend_id: ANNA, ok: false } as never });
    await takeGuardianAnswer(ANNA, { type: "acceptance", acceptance: { identity_id: ME, friend_id: OTHER, ok: true } as never });
    await takeGuardianAnswer(OTHER, { type: "acceptance", acceptance: { identity_id: ME, friend_id: OTHER, ok: true } as never });
    await takeGuardianAnswer(ANNA, { type: "decline", identity_id: OTHER });
    expect(guardianInvites()).toEqual([expect.objectContaining({ friendId: ANNA, accepted: false })]);
    expect(notices.list).toEqual([]);
  });

  it("stops waiting on a decline", async () => {
    await inviteGuardian(ANNA, "Anna");
    await takeGuardianAnswer(ANNA, { type: "decline", identity_id: ME });
    expect(guardianInvites()).toEqual([]);
    expect(notices.list).toEqual([expect.objectContaining({ kind: "guardian_answered", accepted: false })]);
  });
});

describe("the friend's answer", () => {
  it("sends the signed acceptance back and remembers it", async () => {
    await answerGuardianInvite("conv-anna", ANNA, true, 50);
    expect(sent.list).toEqual([expect.objectContaining({ guardian: { type: "acceptance", acceptance: { identity_id: ANNA, friend_id: ME } } })]);
    expect(guardianAnswers()).toEqual({ [ANNA]: [{ answer: "accepted", invitedAt: 50 }] });
    expect(answerTo(guardianAnswers()[ANNA], 50)).toBe("accepted");
    expect(answerTo(guardianAnswers()[ANNA], 51)).toBeUndefined();
  });

  it("keeps the answer each invitation got", async () => {
    await answerGuardianInvite("conv-anna", ANNA, false, 50);
    await answerGuardianInvite("conv-anna", ANNA, true, 90);
    const given = guardianAnswers()[ANNA];
    expect([answerTo(given, 50), answerTo(given, 90), answerTo(given, 91)]).toEqual(["declined", "accepted", undefined]);
  });

  it("sends a decline naming the inviter", async () => {
    await answerGuardianInvite("conv-anna", ANNA, false, 50);
    expect(sent.list).toEqual([expect.objectContaining({ guardian: { type: "decline", identity_id: ANNA } })]);
    expect(guardianAnswers()).toEqual({ [ANNA]: [{ answer: "declined", invitedAt: 50 }] });
  });
});
