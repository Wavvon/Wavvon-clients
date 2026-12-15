import { describe, it, expect } from "vitest";
import { groupFlagsBySubject } from "../useFlaggedMembers";
import type { BanlistFlag } from "../../types";

const flag = (id: string, subject: string, source: string): BanlistFlag => ({
  id, subject_pubkey: subject, source_hub_pubkey: source, reason: null, listed_at: 1, raised_at: 2, status: "pending",
});

describe("groupFlagsBySubject", () => {
  it("groups several sources under one member", () => {
    const g = groupFlagsBySubject([flag("1", "a", "h1"), flag("2", "b", "h1"), flag("3", "a", "h2")]);
    expect(g.get("a")?.map((f) => f.source_hub_pubkey)).toEqual(["h1", "h2"]);
    expect(g.get("b")).toHaveLength(1);
    expect(g.has("c")).toBe(false);
  });
});
