import { describe, it, expect } from "vitest";
import { micTestVerdict, MIC_TEST_SILENCE_FLOOR } from "../micTestVerdict";

const GATE = 0.02;
const standard = { enabled: true, threshold: GATE };

describe("micTestVerdict", () => {
  it("calls a dead stream a dead stream, not a quiet one", () => {
    expect(micTestVerdict(0, standard)).toBe("silent");
    expect(micTestVerdict(MIC_TEST_SILENCE_FLOOR / 2, standard)).toBe("silent");
  });

  it("names heard-but-under-the-gate", () => {
    expect(micTestVerdict((GATE + MIC_TEST_SILENCE_FLOOR) / 2, standard)).toBe("below_gate");
  });

  it("is satisfied once the gate is crossed", () => {
    expect(micTestVerdict(GATE, standard)).toBe("ok");
    expect(micTestVerdict(0.5, standard)).toBe("ok");
  });

  it("is judged by the threshold in force", () => {
    expect(micTestVerdict(0.1, { enabled: true, threshold: 0.2 })).toBe("below_gate");
    expect(micTestVerdict(0.1, standard)).toBe("ok");
  });

  it("says nothing where there is no gate", () => {
    expect(micTestVerdict(0, { enabled: false, threshold: GATE })).toBeNull();
  });
});
