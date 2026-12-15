import { describe, it, expect } from "vitest";
import { pubkeysToCheck } from "../../hooks/useFormerMembers";
import { isKickedFromCurrentVoice } from "../voiceKicked";

describe("pubkeysToCheck", () => {
  it("asks only about keys missing from the roster that were not asked yet", () => {
    expect(pubkeysToCheck(["a", "b", "c"], new Set(["a"]), new Set(["b"]))).toEqual(["c"]);
  });
  it("never treats absence from a roster as an answer", () => {
    expect(pubkeysToCheck(["x"], new Set(), new Set())).toEqual(["x"]);
  });
});

describe("isKickedFromCurrentVoice", () => {
  it("matches only the channel we are still in", () => {
    expect(isKickedFromCurrentVoice({ channel_id: "v1" }, "v1")).toBe(true);
    expect(isKickedFromCurrentVoice({ channel_id: "v1" }, "v2")).toBe(false);
    expect(isKickedFromCurrentVoice({ channel_id: "v1" }, null)).toBe(false);
    expect(isKickedFromCurrentVoice({}, "v1")).toBe(false);
    expect(isKickedFromCurrentVoice(null, "v1")).toBe(false);
  });
});
