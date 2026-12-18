import { describe, expect, it } from "vitest";
import type { Message } from "../types";
import { mergeMissedMessages } from "../utils/mergeMissedMessages";

const msg = (id: string, created_at: number) => ({ id, created_at }) as unknown as Message;

describe("mergeMissedMessages", () => {
  it("adds the messages written while the socket was down, in time order", () => {
    const merged = mergeMissedMessages([msg("a", 1), msg("d", 4)], [msg("a", 1), msg("b", 2), msg("c", 3), msg("d", 4)]);
    expect(merged.map((m) => m.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("returns the same list when nothing was missed", () => {
    const prev = [msg("a", 1)];
    expect(mergeMissedMessages(prev, [msg("a", 1)])).toBe(prev);
  });

  it("keeps older pages the fresh page does not reach", () => {
    expect(mergeMissedMessages([msg("old", 1), msg("a", 5)], [msg("a", 5), msg("b", 6)]).map((m) => m.id)).toEqual(["old", "a", "b"]);
  });
});
