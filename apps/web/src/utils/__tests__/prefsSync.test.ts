import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  buildHomeHubList,
  buildPrefsBlob,
  decryptPrefsBlob,
  derivePrefsBlobKey,
  encryptPrefsBlob,
  type PrefsBlobContents,
  type SavedSticker,
  type SignedPrefsBlob,
} from "@wavvon/sdk";
import { masterPublicKeyHex, masterSeedHex } from "../../identity/master";
import { setSession, setActiveHubId, resetHubSessions } from "../../platform/session";
import { stubFetch } from "../../platform/__tests__/fetchStub";

const loadIdentity = vi.fn();

vi.mock("../../identity/store", async (orig) => ({
  ...(await orig<typeof import("../../identity/store")>()),
  loadIdentity: () => loadIdentity(),
}));

const { startPrefsSync } = await import("../prefsSync");

const HUB = "https://home.example";
const seed = "11".repeat(32);
const cert = (master: string) => ({ master_pubkey: master }) as never;

const master = masterPublicKeyHex(seed);
const masterSeed = masterSeedHex(seed);
const key = derivePrefsBlobKey(masterSeed);

function sticker(n: string): SavedSticker {
  return { sha256: n.repeat(64).slice(0, 64), name: n, origin_hub_url: "https://a.example", origin_hub_name: "A", saved_at: 1 };
}

function blobOf(version: number, contents: PrefsBlobContents): SignedPrefsBlob {
  return buildPrefsBlob(masterSeed, version, encryptPrefsBlob(contents, key));
}

interface FakeHub {
  contents: () => PrefsBlobContents;
  writeFromAnotherDevice: (c: PrefsBlobContents) => void;
  puts: SignedPrefsBlob[];
  refuseWrites: boolean;
  down: boolean;
}

// One hub with its own rule: a write must beat the stored version.
function fakeHub(initial: SignedPrefsBlob | null, designation: string[] | null = null): FakeHub {
  let stored = initial;
  const hub: FakeHub = {
    contents: () => decryptPrefsBlob(stored!.ciphertext_hex, key),
    writeFromAnotherDevice: (c) => { stored = blobOf((stored?.blob_version ?? 0) + 1, c); },
    puts: [],
    refuseWrites: false,
    down: false,
  };
  stubFetch(async (url: string, init?: RequestInit) => {
    const { pathname } = new URL(url);
    if (hub.down) return new Response("down", { status: 400 });
    if (pathname.endsWith("/designation")) {
      return designation
        ? new Response(JSON.stringify(buildHomeHubList(masterSeed, designation, 1, 1)), { status: 200 })
        : new Response("none", { status: 404 });
    }
    if (pathname.endsWith("/prefs") && (init?.method ?? "GET") === "GET") {
      return stored ? new Response(JSON.stringify(stored), { status: 200 }) : new Response("none", { status: 404 });
    }
    if (pathname.endsWith("/prefs") && init?.method === "PUT") {
      const blob = JSON.parse(init.body as string) as SignedPrefsBlob;
      hub.puts.push(blob);
      if (hub.refuseWrites || (stored && blob.blob_version <= stored.blob_version)) return new Response("stale", { status: 409 });
      stored = blob;
      return new Response(null, { status: 200 });
    }
    return new Response("?", { status: 404 });
  });
  return hub;
}

beforeEach(() => {
  loadIdentity.mockReset();
  resetHubSessions();
  setSession("h", { hub_id: "h", hub_url: HUB, hub_pubkey: "h", hub_name: "H", hub_icon: null, token: "t", ws: null });
  setActiveHubId("h");
});

describe("startPrefsSync", () => {
  it("syncs on the device that self-certified, since it still holds the master seed", async () => {
    loadIdentity.mockResolvedValue({ seed_hex: seed, subkey_cert: cert(master) });
    fakeHub(blobOf(1, { blocked_users: [], voice_settings: {} }));
    const handle = await startPrefsSync(() => {});
    expect(handle).not.toBeNull();
    handle!.stop();
  });

  it("does not sync on a paired device, whose cert names a master its seed cannot derive", async () => {
    loadIdentity.mockResolvedValue({ seed_hex: seed, subkey_cert: cert("ab".repeat(32)) });
    const fetchMock = stubFetch(vi.fn(async () => new Response("{}")));
    expect(await startPrefsSync(() => {})).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not seed the blob with defaults when a hub could not be asked", async () => {
    loadIdentity.mockResolvedValue({ seed_hex: seed, subkey_cert: cert(master) });
    const hub = fakeHub(null);
    hub.down = true;
    const handle = await startPrefsSync(() => {});
    await new Promise((r) => setTimeout(r, 20));
    handle!.stop();
    expect(hub.puts).toHaveLength(0);
  });

  it("seeds the blob when the hub answered that it holds none", async () => {
    loadIdentity.mockResolvedValue({ seed_hex: seed, subkey_cert: cert(master) });
    const hub = fakeHub(null);
    const handle = await startPrefsSync(() => {});
    await vi.waitFor(() => expect(hub.puts).toHaveLength(1));
    handle!.stop();
    expect(hub.puts[0].blob_version).toBe(1);
  });
});

describe("sticker collection", () => {
  async function start(designation: string[] | null = [HUB]) {
    loadIdentity.mockResolvedValue({ seed_hex: seed, subkey_cert: cert(master) });
    const handle = await startPrefsSync(() => {});
    handle!.stop();
    return { handle: handle!, designation };
  }

  it("adds to the collection and keeps every other field of the blob", async () => {
    const hub = fakeHub(blobOf(3, {
      blocked_users: ["u1"],
      voice_settings: { vad_threshold: 0.05 },
      stickers: [sticker("a")],
    }), [HUB]);
    const { handle } = await start();
    expect(handle.stickers.get()).toEqual([sticker("a")]);

    await handle.stickers.mutate((l) => [...l, sticker("b")]);

    const after = hub.contents();
    expect(after.stickers).toEqual([sticker("a"), sticker("b")]);
    expect(after.blocked_users).toEqual(["u1"]);
    expect(after.voice_settings).toEqual({ vad_threshold: 0.05 });
  });

  it("merges into a collection another device changed meanwhile instead of erasing it", async () => {
    const hub = fakeHub(blobOf(1, { blocked_users: [], voice_settings: {}, stickers: [sticker("a")] }), [HUB]);
    const { handle } = await start();

    hub.writeFromAnotherDevice({ blocked_users: [], voice_settings: {}, stickers: [sticker("a"), sticker("c")] });
    await handle.stickers.mutate((l) => [...l, sticker("b")]);

    expect(hub.contents().stickers).toEqual([sticker("a"), sticker("c"), sticker("b")]);
  });

  it("reports a failed save instead of pretending it landed", async () => {
    const hub = fakeHub(blobOf(1, { blocked_users: [], voice_settings: {} }), [HUB]);
    const { handle } = await start();
    hub.refuseWrites = true;
    await expect(handle.stickers.mutate((l) => [...l, sticker("b")])).rejects.toThrow();
  });
});
