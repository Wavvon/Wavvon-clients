import { beforeEach, describe, expect, it, vi } from "vitest";
import { HubError, type Devices, type KeyStore } from "@wavvon/sdk";

const revocations = vi.hoisted(() => ({ list: [] as { subkey_pubkey: string }[] }));
vi.mock("@wavvon/sdk", async (orig) => ({
  ...(await orig<typeof import("@wavvon/sdk")>()),
  listDeviceRevocations: vi.fn(async () => revocations.list),
}));

import { rememberLinkIdleDays, retireDetachedSelf, retireIfDetachedWhileAway, runOwnDeviceDuties } from "./deviceDuties";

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

const LIVE = [
  { record: record("m", "master-sub", "Laptop"), isMaster: true },
  { record: record("p", "phone-sub", "Phone"), isMaster: false },
  { record: record("t", "tablet-sub", "Tablet"), isMaster: false, idlePolicy: { max_idle_days: 30 } },
  { record: record("w", "watch-sub", "Watch"), isMaster: false },
];

function fakeDevices(opts: { isMaster: boolean; selfId?: string }) {
  const setIdleDays = vi.fn(async () => ({}) as never);
  const unlink = vi.fn(async () => ({}) as never);
  const retire = vi.fn(async () => ({}) as never);
  const state = {
    devices: LIVE as unknown[],
    detached: [{ record: record("o", "old-sub", "Old PC"), detachedAt: 5, idlePolicy: { max_idle_days: 30 } }] as unknown[],
    retired: [] as string[],
  };
  const devices = {
    isMaster: opts.isMaster,
    ownCert: () => ({ subkey_pubkey: "master-sub" }),
    ownKey: async () => ({ deviceId: opts.selfId ?? "m" }),
    list: vi.fn(async () => ({ ...state, chain: { masterSubkey: "master-sub" } })),
    setIdleDays,
    unlink,
    retire,
  };
  return { devices: devices as unknown as Devices, state, setIdleDays, unlink, retire };
}

const run = (devices: Devices, store: KeyStore) => runOwnDeviceDuties(devices, store, "id", "https://hub.test");

describe("device duties (multi-device-dms-plan.md §2)", () => {
  beforeEach(() => {
    revocations.list = [];
  });

  it("the master signs only the limit the user chose in the link dialog, never a default", async () => {
    const store = memoryStore();
    await rememberLinkIdleDays(store, "phone-sub", 7);
    const { devices, setIdleDays } = fakeDevices({ isMaster: true });
    await run(devices, store);
    expect(setIdleDays.mock.calls).toEqual([["p", 7]]);
    expect(store.map.has("client/idle-pending/phone-sub")).toBe(false);
  });

  it("the master unlinks a detached device once and reports it", async () => {
    const store = memoryStore();
    const { devices, unlink } = fakeDevices({ isMaster: true });
    expect(await run(devices, store)).toEqual(["Old PC"]);
    expect(await run(devices, store)).toEqual([]);
    expect(unlink.mock.calls).toEqual([["old-sub"]]);
  });

  it("the master unlinks a device that retired itself before the master ran, by the key it remembers", async () => {
    const store = memoryStore();
    const { devices, state, unlink } = fakeDevices({ isMaster: true });
    state.detached = [];
    await run(devices, store);
    expect(unlink).not.toHaveBeenCalled();
    state.devices = LIVE.filter((d) => d.record !== LIVE[1]!.record);
    state.retired = ["p"];
    expect(await run(devices, store)).toEqual(["Phone"]);
    expect(unlink.mock.calls).toEqual([["phone-sub"]]);
  });

  it("signs nothing for a device that is already revoked, and does not report it", async () => {
    revocations.list = [{ subkey_pubkey: "old-sub" }];
    const store = memoryStore();
    const { devices, unlink } = fakeDevices({ isMaster: true });
    expect(await run(devices, store)).toEqual([]);
    expect(unlink).not.toHaveBeenCalled();
    expect(store.map.get("client/revoked/old-sub")).toBe("1");
  });

  it("a linked device does none of it", async () => {
    const { devices, setIdleDays, unlink } = fakeDevices({ isMaster: false });
    expect(await run(devices, memoryStore())).toEqual([]);
    expect(setIdleDays).not.toHaveBeenCalled();
    expect(unlink).not.toHaveBeenCalled();
  });

  it("a failed step is tried again on the next run", async () => {
    const store = memoryStore();
    await rememberLinkIdleDays(store, "phone-sub", 7);
    const { devices, setIdleDays } = fakeDevices({ isMaster: true });
    setIdleDays.mockRejectedValueOnce(new Error("hub down"));
    await run(devices, store);
    expect(store.map.get("client/idle-pending/phone-sub")).toBe("7");
  });

  it("a detached device retires itself", async () => {
    const { devices, retire } = fakeDevices({ isMaster: false });
    await retireDetachedSelf(devices);
    expect(retire).toHaveBeenCalledWith();
  });

  it("a device detached while it was closed retires when its home hub refuses it for that, and only then", async () => {
    const make = (login: () => Promise<unknown>) => {
      const { devices, retire } = fakeDevices({ isMaster: false });
      return { client: { login, devices: () => devices } as never, retire };
    };
    const away = make(async () => { throw new HubError(401, "Device was detached after being unused"); });
    expect(await retireIfDetachedWhileAway(away.client)).toEqual({ mustRelink: true });
    expect(away.retire).toHaveBeenCalledOnce();
    // Unlinked by the master while it was closed: the hub says revoked first.
    const unlinked = make(async () => { throw new HubError(401, "Key has been revoked"); });
    expect(await retireIfDetachedWhileAway(unlinked.client)).toEqual({ mustRelink: true });
    for (const login of [async () => ({}), async () => { throw new HubError(401, "Invalid cert"); }, async () => { throw new HubError(503, "detached after being unused"); }]) {
      const other = make(login);
      expect(await retireIfDetachedWhileAway(other.client)).toBeNull();
      expect(other.retire).not.toHaveBeenCalled();
    }
  });

});
