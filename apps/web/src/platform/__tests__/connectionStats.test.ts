import { describe, it, expect } from "vitest";
import { lossPercent, trackPacket, type LossTracker } from "../connectionStats";

describe("trackPacket / lossPercent", () => {
  function feed(ctrs: bigint[]): LossTracker | undefined {
    let t: LossTracker | undefined;
    for (const c of ctrs) t = trackPacket(t, c);
    return t;
  }

  it("reports nothing from a single packet — a span of one proves nothing", () => {
    expect(lossPercent(feed([5n]))).toBeNull();
    expect(lossPercent(undefined)).toBeNull();
  });

  it("reports zero on an unbroken run", () => {
    expect(lossPercent(feed([1n, 2n, 3n, 4n, 5n]))).toBe(0);
  });

  it("counts a gap as loss", () => {
    // 1..10 expected, 8 arrived: 2 lost of 10.
    expect(lossPercent(feed([1n, 2n, 3n, 4n, 5n, 6n, 9n, 10n]))).toBe(20);
  });

  it("does not read reordering as loss", () => {
    // Same five packets, shuffled. QUIC datagrams reorder routinely, and
    // treating that as loss would show a permanent fake percentage.
    expect(lossPercent(feed([3n, 1n, 5n, 2n, 4n]))).toBe(0);
  });

  it("never lets a late packet move the highest mark backwards", () => {
    const t = feed([10n, 11n, 4n]);
    expect(t?.highestCtr).toBe(11n);
    expect(t?.firstCtr).toBe(4n);
  });

  it("does not report loss for a sender who is simply silent", () => {
    // Two packets far apart in time but adjacent in counter: silence between
    // them is not loss, which is why expected comes from the counter span and
    // not from elapsed time.
    expect(lossPercent(feed([100n, 101n]))).toBe(0);
  });

  it("handles counters far beyond 32 bits, since ctr is 8 bytes", () => {
    const big = 9_007_199_254_740_993n; // past Number.MAX_SAFE_INTEGER
    expect(lossPercent(feed([big, big + 1n, big + 3n]))).toBe(25);
  });
});
