import { beforeEach, describe, expect, it, vi } from "vitest";

const ME = "a".repeat(64);
const ANNA = "b".repeat(64);
const OTHER = "c".repeat(64);

const sent = vi.hoisted(() => ({ list: [] as unknown[] }));
const notices = vi.hoisted(() => ({ list: [] as unknown[] }));
const store = vi.hoisted(() => new Map<string, string>());

vi.mock("@wavvon/sdk", async (orig) => ({
  ...(await orig<typeof import("@wavvon/sdk")>()),
  friendGuardian: vi.fn(async (identityId: string, acceptance: { identity_id: string; friend_id: string; ok?: boolean }) => {
    if (!acceptance.ok || acceptance.identity_id !== identityId) throw new Error("does not verify");
    return { friend_id: acceptance.friend_id, salt: "s".repeat(64), friend_hubs: [], acceptance };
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
  createConversation: async () => ({ id: "conv-anna" }),
  getDmMessages: async () => [],
  sendDmMessage: vi.fn(async (_conv: string, p: unknown) => void sent.list.push(p)),
}));
vi.mock("../identityStatus", () => ({ addIdentityNotice: (n: unknown) => void notices.list.push(n) }));

import { acceptedFriend, answerGuardianInvite, guardianAnswers, guardianInvites, inviteGuardian, takeGuardianAnswer } from "../guardianInvites";

beforeEach(() => {
  store.clear();
  sent.list = [];
  notices.list = [];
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
    await answerGuardianInvite("conv-anna", ANNA, true);
    expect(sent.list).toEqual([expect.objectContaining({ guardian: { type: "acceptance", acceptance: { identity_id: ANNA, friend_id: ME } } })]);
    expect(guardianAnswers()).toEqual({ [ANNA]: "accepted" });
  });

  it("sends a decline naming the inviter", async () => {
    await answerGuardianInvite("conv-anna", ANNA, false);
    expect(sent.list).toEqual([expect.objectContaining({ guardian: { type: "decline", identity_id: ANNA } })]);
    expect(guardianAnswers()).toEqual({ [ANNA]: "declined" });
  });
});
