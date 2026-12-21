import { describe, expect, it, vi } from "vitest";
import type { Devices, KeyStore } from "@wavvon/sdk";
import { rememberLinkIdleDays, retireDetachedSelf, runOwnDeviceDuties } from "./deviceDuties";

function memoryStore(): KeyStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    get: (k) => map.get(k),
    set: (k, v) => void map.set(k, v),
    delete: (k) => void map.delete(k),
  };
}

const record = (id: string, subkey: string, label: string) =>
  ({ device_id: id, signer_pubkey: subkey, label }) as never;

function fakeDevices(opts: { isMaster: boolean }) {
  const setIdleDays = vi.fn(async () => ({}) as never);
  const unlink = vi.fn(async () => ({}) as never);
  const retire = vi.fn(async () => ({}) as never);
  const devices = {
    isMaster: opts.isMaster,
    ownCert: () => ({ subkey_pubkey: "master-sub" }),
    list: vi.fn(async () => ({
      devices: [
        { record: record("m", "master-sub", "Laptop"), isMaster: true },
        { record: record("p", "phone-sub", "Phone"), isMaster: false },
        { record: record("t", "tablet-sub", "Tablet"), isMaster: false, idlePolicy: { max_idle_days: 30 } },
        { record: record("w", "watch-sub", "Watch"), isMaster: false },
      ],
      detached: [{ record: record("o", "old-sub", "Old PC"), detachedAt: 5 }],
    })),
    setIdleDays,
    unlink,
    retire,
  };
  return { devices: devices as unknown as Devices, setIdleDays, unlink, retire };
}

describe("device duties (multi-device-dms-plan.md §2)", () => {
  it("the master signs the link choice, else 90 days, only for devices without a limit", async () => {
    const store = memoryStore();
    await rememberLinkIdleDays(store, "phone-sub", 7);
    const { devices, setIdleDays } = fakeDevices({ isMaster: true });
    await runOwnDeviceDuties(devices, store, "id");
    expect(setIdleDays.mock.calls).toEqual([["p", 7], ["w", 90]]);
    expect(store.map.has("client/idle-pending/phone-sub")).toBe(false);
  });

  it("the master unlinks a detached device once and reports it", async () => {
    const store = memoryStore();
    const { devices, unlink } = fakeDevices({ isMaster: true });
    expect(await runOwnDeviceDuties(devices, store, "id")).toEqual(["Old PC"]);
    expect(await runOwnDeviceDuties(devices, store, "id")).toEqual([]);
    expect(unlink.mock.calls).toEqual([["old-sub"]]);
  });

  it("a linked device does none of it", async () => {
    const { devices, setIdleDays, unlink } = fakeDevices({ isMaster: false });
    expect(await runOwnDeviceDuties(devices, memoryStore(), "id")).toEqual([]);
    expect(setIdleDays).not.toHaveBeenCalled();
    expect(unlink).not.toHaveBeenCalled();
  });

  it("a failed step is tried again on the next run", async () => {
    const store = memoryStore();
    await rememberLinkIdleDays(store, "phone-sub", 7);
    const { devices, setIdleDays } = fakeDevices({ isMaster: true });
    setIdleDays.mockRejectedValueOnce(new Error("hub down"));
    await runOwnDeviceDuties(devices, store, "id");
    expect(store.map.get("client/idle-pending/phone-sub")).toBe("7");
  });

  it("a detached device retires itself", async () => {
    const { devices, retire } = fakeDevices({ isMaster: false });
    await retireDetachedSelf(devices);
    expect(retire).toHaveBeenCalledWith();
  });
});
