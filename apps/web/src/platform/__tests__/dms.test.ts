import { describe, it, expect, vi } from "vitest";
import { DmError } from "@wavvon/sdk";
import { readDmsAgain, unreadableDmKey } from "../commands/dms";

const held = vi.hoisted(() => ({ home: [] as unknown[], others: [] as unknown[][] }));

function hub(hubUrl: string, messages: () => unknown[]) {
  return { hubUrl, dms: () => ({ devices: { invalidate: () => {} }, messages: async () => messages() }) };
}

vi.mock("../dmHub", () => ({ dmClient: async () => hub("https://a.example", () => held.home) }));
vi.mock("../commands/identity", () => ({
  otherHomeHubClients: async () => held.others.map((m, i) => hub(`https://${i}.example`, () => m)),
}));
vi.mock("../../identity/store", async (real) => ({ ...(await real<object>()), loadIdentity: async () => ({ id: "me" }) }));

describe("readDmsAgain", () => {
  const row = (over: object) => ({ id: "m1", conversationId: "c", sender: "peer", createdAt: 1, encrypted: true, content: null, error: null, deliveryFailed: false, ...over });
  const broken = row({ error: new DmError("not_signed_by_sender") });
  const good = row({ content: { content: "hello" } });

  it("takes the copy of another home hub for a message that does not open", async () => {
    held.home = [broken];
    held.others = [[broken], [good]];
    expect(await readDmsAgain("c", "peer")).toMatchObject([{ id: "m1", content: "hello", open_failed: false }]);
  });

  it("takes neither a readable copy, which nobody signed, nor one of another sender", async () => {
    held.home = [broken];
    held.others = [[{ ...good, encrypted: false }], [{ ...good, sender: "stranger" }], []];
    expect(await readDmsAgain("c", "peer")).toMatchObject([{ id: "m1", open_failed: true }]);
  });
});

describe("unreadableDmKey", () => {
  // A message sealed before this device was linked, or to a device the user
  // has not accepted yet, is not broken: say which, so nobody reports it as a bug.
  it("names the reasons a message is not readable here", () => {
    expect(unreadableDmKey(new DmError("not_for_this_device"))).toBe("dm.not_for_this_device");
    // One's own, from before a recovery.
    expect(unreadableDmKey(new DmError("not_signed_by_sender"), true)).toBe("dm.not_for_this_device");
    expect(unreadableDmKey(new DmError("not_signed_by_sender"))).toBe("dm.decryption_failed");
    expect(unreadableDmKey(new DmError("device_blocked"))).toBe("dm.device_blocked");
    expect(unreadableDmKey(new DmError("identity_conflict"))).toBe("dm.identity_conflict.unreadable");
  });

  it("reports anything else that will not open as a failure", () => {
    expect(unreadableDmKey(new DmError("decryption_failed"))).toBe("dm.decryption_failed");
    expect(unreadableDmKey(new DmError("not_signed_by_sender"))).toBe("dm.decryption_failed");
    expect(unreadableDmKey(null)).toBe("dm.decryption_failed");
  });
});
