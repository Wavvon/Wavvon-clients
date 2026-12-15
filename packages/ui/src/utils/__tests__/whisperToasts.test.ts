import { describe, it, expect } from "vitest";
import { whisperToasts, WHISPER_TOAST_DRAIN_MS } from "../whisperToasts";

describe("whisperToasts", () => {
  it("shows a whisper while it lasts and for the drain after, one per person", () => {
    const log = [
      { pubkey: "a", startedAt: 1, live: false, endedAt: 10 },
      { pubkey: "a", startedAt: 20, live: true },
      { pubkey: "b", startedAt: 5, live: false, endedAt: 100 },
    ];
    expect(whisperToasts(log, 101).map((e) => [e.pubkey, e.live])).toEqual([["b", false], ["a", true]]);
    expect(whisperToasts(log, 100 + WHISPER_TOAST_DRAIN_MS).map((e) => e.pubkey)).toEqual(["a"]);
    expect(whisperToasts([{ pubkey: "c", startedAt: 1, live: false }], 2)).toEqual([]);
  });
});
