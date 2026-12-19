import { describe, it, expect } from "vitest";
import { DmError } from "@wavvon/sdk";
import { unreadableDmKey } from "../commands/dms";

describe("unreadableDmKey", () => {
  // A message sealed before this device was linked, or to a device the user
  // has not accepted yet, is not broken: say which, so nobody reports it as a bug.
  it("names the reasons a message is not readable here", () => {
    expect(unreadableDmKey(new DmError("not_for_this_device"))).toBe("dm.not_for_this_device");
    expect(unreadableDmKey(new DmError("device_blocked"))).toBe("dm.device_blocked");
    expect(unreadableDmKey(new DmError("identity_conflict"))).toBe("dm.identity_conflict.unreadable");
  });

  it("reports anything else that will not open as a failure", () => {
    expect(unreadableDmKey(new DmError("decryption_failed"))).toBe("dm.decryption_failed");
    expect(unreadableDmKey(new DmError("not_signed_by_sender"))).toBe("dm.decryption_failed");
    expect(unreadableDmKey(null)).toBe("dm.decryption_failed");
  });
});
