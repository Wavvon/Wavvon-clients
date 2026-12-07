import { describe, expect, it } from "vitest";
import { timeZoneOptions, zoneOffset } from "../timeZones";

const winter = new Date(Date.UTC(2026, 0, 15, 12));
const summer = new Date(Date.UTC(2026, 6, 15, 12));

describe("zoneOffset", () => {
  it("labels the current offset and follows daylight saving", () => {
    expect(zoneOffset("Europe/Rome", winter)).toEqual({ minutes: 60, label: "UTC+01:00" });
    expect(zoneOffset("Europe/Rome", summer)).toEqual({ minutes: 120, label: "UTC+02:00" });
    expect(zoneOffset("America/New_York", winter)).toEqual({ minutes: -300, label: "UTC-05:00" });
    expect(zoneOffset("Asia/Kolkata", winter)).toEqual({ minutes: 330, label: "UTC+05:30" });
  });

  it("reads zero and unknown zones as UTC", () => {
    expect(zoneOffset("UTC", winter)).toEqual({ minutes: 0, label: "UTC+00:00" });
    expect(zoneOffset("Not/AZone", winter)).toEqual({ minutes: 0, label: "UTC+00:00" });
  });
});

describe("timeZoneOptions", () => {
  it("sorts by offset, then by name", () => {
    const zones = ["Europe/Rome", "America/New_York", "Europe/Berlin", "UTC", "Asia/Kolkata"];
    expect(timeZoneOptions(winter, zones)?.map((o) => o.zone)).toEqual([
      "America/New_York",
      "UTC",
      "Europe/Berlin",
      "Europe/Rome",
      "Asia/Kolkata",
    ]);
  });
});
