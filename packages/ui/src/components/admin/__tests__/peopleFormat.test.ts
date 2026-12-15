import { describe, expect, it } from "vitest";
import { remainingText, roleName, thresholdText } from "../peopleFormat";

const t = (key: string, values?: Record<string, unknown>) =>
  values ? `${key.split(".").pop()}:${Object.values(values).join(",")}` : key.split(".").pop()!;

describe("remainingText", () => {
  it("counts minutes under an hour", () => {
    expect(remainingText(t, 50 * 60)).toBe("minutes:50");
  });

  it("switches to hours at sixty minutes", () => {
    expect(remainingText(t, 3600)).toBe("hours:1");
  });

  it("counts days from a day on", () => {
    expect(remainingText(t, 3 * 86400)).toBe("days:3");
  });
});

describe("thresholdText", () => {
  it("says from the start for a zero threshold", () => {
    expect(thresholdText(t, "member_age", 0)).toBe("from_start");
  });

  it("words a time threshold in months and years", () => {
    expect(thresholdText(t, "member_age", 90 * 86400)).toBe("after:months:3");
    expect(thresholdText(t, "member_age", 365 * 86400)).toBe("after:years:1");
  });

  it("counts messages and active days as they are", () => {
    expect(thresholdText(t, "messages", 500)).toBe("after_messages:500");
    expect(thresholdText(t, "active_days", 30)).toBe("after_active_days:30");
  });
});

describe("roleName", () => {
  it("prefixes only the built-in everyone role", () => {
    expect(roleName({ id: "builtin-everyone", name: "everyone" })).toBe("@everyone");
    expect(roleName({ id: "r1", name: "Pilota" })).toBe("Pilota");
  });
});
