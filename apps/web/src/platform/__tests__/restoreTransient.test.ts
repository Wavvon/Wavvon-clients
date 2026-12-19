import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { setActiveAccountId } from "../../identity/store";
import { resetHubSessions, getSession } from "../session";

// restorePersistedHubs (platform/commands/hubs.ts) is the only thing standing
// between a saved hub and the welcome screen, and its fallback is to drop the
// hub. The web client keeps its token in sessionStorage unless asked to
// remember it, so this path re-authenticates on EVERY page load, against an
// auth limiter the hub keys by IP — a 429 there is ordinary traffic, not a
// broken hub, and treating it as one loses every community the user has.

const localStorageData: Record<string, string> = {};
const sessionStorageData: Record<string, string> = {};
vi.stubGlobal("localStorage", {
  getItem: (k: string) => localStorageData[k] ?? null,
  setItem: (k: string, v: string) => {
    localStorageData[k] = v;
  },
  removeItem: (k: string) => {
    delete localStorageData[k];
  },
});
vi.stubGlobal("sessionStorage", {
  getItem: (k: string) => sessionStorageData[k] ?? null,
  setItem: (k: string, v: string) => {
    sessionStorageData[k] = v;
  },
  removeItem: (k: string) => {
    delete sessionStorageData[k];
  },
});

// The socket is not what this is about; constructing one would open a real
// connection to a hub that does not exist.
vi.mock("../ws", () => ({
  HubWebSocket: class {
    close() {}
  },
}));

vi.mock("../../identity/store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../identity/store")>();
  const { TEST_KEYS, testRecord } = await import("./testKeys");
  return {
    ...actual,
    loadIdentity: async () => testRecord(TEST_KEYS, { id: "acct" }),
    identityKeys: async () => TEST_KEYS,
    saveIdentity: async () => {},
  };
});

const HUB_URL = "https://hub.example";
const HUB_ID = "hub-pub-key";

function saveOneHub() {
  localStorageData["wavvon:acct:acct:wavvon:saved_hubs"] = JSON.stringify([
    {
      hub_id: HUB_ID,
      hub_name: "Hub",
      hub_url: HUB_URL,
      hub_icon: null,
      remember_token: false,
    },
  ]);
  localStorageData["wavvon:acct:acct:wavvon:active_hub"] = HUB_ID;
}

// Answers /info and /auth/verify normally; /auth/challenge fails with
// `failures` responses of `status` before succeeding.
function fetchFailingChallenge(failures: number, status: number) {
  let seen = 0;
  return vi.fn(async (url: string) => {
    if (url === `${HUB_URL}/info`) {
      return new Response(JSON.stringify({ public_key: HUB_ID, name: "Hub" }), { status: 200 });
    }
    if (url === `${HUB_URL}/auth/challenge`) {
      if (seen++ < failures) return new Response("Rate limit exceeded", { status });
      return new Response(JSON.stringify({ challenge: "00".repeat(32), scheme: "tagged-v1" }), { status: 200 });
    }
    if (url === `${HUB_URL}/auth/verify`) {
      return new Response(JSON.stringify({ token: "fresh-token" }), { status: 200 });
    }
    throw new Error(`unexpected fetch ${url}`);
  });
}

// Transform the module graph once, outside any test: a cold transform inside
// the first test overran its 5 s budget in a full parallel run (#777).
// vi.resetModules still gives each test a fresh evaluation; only the
// transform is cached.
beforeAll(async () => {
  await import("../commands/hubs");
}, 60_000);

beforeEach(() => {
  for (const k of Object.keys(localStorageData)) delete localStorageData[k];
  for (const k of Object.keys(sessionStorageData)) delete sessionStorageData[k];
  resetHubSessions();
  setActiveAccountId("acct");
  vi.useFakeTimers();
});

async function restore() {
  const { restorePersistedHubs } = await import("../commands/hubs");
  const promise = restorePersistedHubs({} as never);
  // Each retry delay is scheduled only once the fetch before it has settled,
  // so a single drain runs out nothing but the first — keep advancing.
  for (let i = 0; i < 10; i++) await vi.advanceTimersByTimeAsync(5000);
  return promise;
}

describe("restorePersistedHubs under a rate-limited hub", () => {
  it("keeps the hub when the auth handshake is rate-limited and then succeeds", async () => {
    saveOneHub();
    vi.stubGlobal("fetch", fetchFailingChallenge(2, 429));

    const hubs = await restore();

    expect(hubs.map((h) => h.hub_id)).toEqual([HUB_ID]);
    expect(getSession(HUB_ID)?.token).toBe("fresh-token");
  });

  it("keeps the hub through a 5xx too", async () => {
    saveOneHub();
    vi.stubGlobal("fetch", fetchFailingChallenge(1, 503));

    const hubs = await restore();

    expect(hubs.map((h) => h.hub_id)).toEqual([HUB_ID]);
  });

  it("does not retry a refusal, and keeps the hub listed with the refusal on its session", async () => {
    saveOneHub();
    const fetchMock = fetchFailingChallenge(1, 403);
    vi.stubGlobal("fetch", fetchMock);

    const hubs = await restore();

    expect(hubs.map((h) => h.hub_id)).toEqual([HUB_ID]);
    expect(getSession(HUB_ID)?.refusal?.kind).toBe("other");
    // /info once, /auth/challenge once — no second attempt.
    expect(fetchMock.mock.calls.filter((c) => c[0] === `${HUB_URL}/auth/challenge`)).toHaveLength(1);
  });
});

describe("restorePersistedHubs under a hub that presents a key nobody endorsed", () => {
  it("forgets it for the UI to offer again and never signs in to it", async () => {
    saveOneHub();
    const fetchMock = vi.fn(async (url: string) => {
      if (url === `${HUB_URL}/info`) {
        return new Response(JSON.stringify({ public_key: "someone-else", name: "Hub" }), { status: 200 });
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const hubs = await restore();
    const { takeReinstalledHubs } = await import("../commands/hubs");

    expect(hubs).toEqual([]);
    expect(takeReinstalledHubs()).toEqual([{ hub_url: HUB_URL, hub_name: "Hub" }]);
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes("/auth/"))).toBe(false);
  });
});
