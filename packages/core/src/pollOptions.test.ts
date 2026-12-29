import { describe, expect, it } from "vitest";
import { pollOptionsOf } from "./pollOptions";

describe("pollOptionsOf (Wavvon-server#718)", () => {
  const list = [{ id: "a", text: "A" }, { id: "b", text: "B" }];
  it("reads a newer hub's list and an older hub's string the same", () => {
    expect(pollOptionsOf(list)).toEqual(list);
    expect(pollOptionsOf(JSON.stringify(list))).toEqual(list);
  });
  it("reads anything else as no options", () => {
    expect(pollOptionsOf(undefined)).toEqual([]);
  });
});
