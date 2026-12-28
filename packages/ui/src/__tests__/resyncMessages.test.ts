import { describe, expect, it } from "vitest";
import type { Message } from "../types";
import { MESSAGE_PAGE_SIZE } from "../hooks/useOlderPages";
import { resyncMessages } from "../utils/resyncMessages";

const msg = (id: string, created_at: number, content = "") => ({ id, created_at, content }) as unknown as Message;
const ids = (list: Message[]) => list.map((m) => m.id);
const asked = (list: Message[]) => new Set(ids(list));

describe("resyncMessages", () => {
  it("adds what was written while nothing arrived, in time order", () => {
    const prev = [msg("a", 1), msg("d", 4)];
    expect(ids(resyncMessages(prev, [msg("a", 1), msg("b", 2), msg("d", 4)], asked(prev)))).toEqual(["a", "b", "d"]);
  });

  it("drops what was deleted, the last message included, and takes edits", () => {
    const prev = [msg("a", 1, "old"), msg("b", 2), msg("c", 3)];
    const out = resyncMessages(prev, [msg("a", 1, "new")], asked(prev));
    expect(ids(out)).toEqual(["a"]);
    expect(out[0].content).toBe("new");
    expect(resyncMessages(prev, [], asked(prev))).toEqual([]);
  });

  it("keeps older pages the fresh page does not reach", () => {
    const page = Array.from({ length: MESSAGE_PAGE_SIZE }, (_, i) => msg(`p${i}`, 10 + i));
    const prev = [msg("older", 1), msg("gone", 12), ...page.slice(0, 2)];
    expect(ids(resyncMessages(prev, page, asked(prev)))).toEqual(["older", ...ids(page)]);
  });

  it("keeps a message that arrived while the page was being read", () => {
    const before = [msg("a", 1)];
    expect(ids(resyncMessages([...before, msg("new", 5)], [msg("a", 1)], asked(before)))).toEqual(["a", "new"]);
  });
});
