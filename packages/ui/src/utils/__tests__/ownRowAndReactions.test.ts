import { describe, expect, it } from "vitest";
import { toggleReaction } from "../toggleReaction";
import { withOwnRow } from "../ownRow";

describe("toggleReaction", () => {
  it("adds, joins, takes back, and drops one nobody holds", () => {
    const mine = toggleReaction(undefined, "👍");
    expect(mine).toEqual([{ emoji: "👍", count: 1, me: true }]);
    expect(toggleReaction(mine, "👍")).toEqual([]);
    const theirs = [{ emoji: "👍", count: 2, me: false }];
    expect(toggleReaction(theirs, "👍")).toEqual([{ emoji: "👍", count: 3, me: true }]);
    expect(toggleReaction(toggleReaction(theirs, "👍"), "👍")).toEqual(theirs);
  });
});

describe("withOwnRow", () => {
  const me = { public_key: "me", display_name: "Me" };
  const bea = { public_key: "bea", display_name: "Bea" };

  it("puts the member in the room they are in, once, and in no other", () => {
    expect(withOwnRow({ a: [bea], b: [bea] }, "a", me)).toEqual({ a: [bea, me], b: [bea] });
    expect(withOwnRow({}, "a", me)).toEqual({ a: [me] });
    const rooms = { a: [me] };
    expect(withOwnRow(rooms, "a", me)).toBe(rooms);
    expect(withOwnRow(rooms, null, me)).toBe(rooms);
  });
});
