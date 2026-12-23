import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HomeHubList } from "@wavvon/sdk";
import { stubFetch } from "./fetchStub";
import { TEST_KEYS } from "./testKeys";

vi.mock("@identity/index", () => ({
  activeIdentityKeys: async () => TEST_KEYS,
  loadIdentity: async () => null,
}));

import { resetOwnHomeHubs, shareHomeHubs } from "../commands/identity";
import { resetHubSessions, setSession, type HubSession } from "../session";

const HOME = "https://home.example";
const CLUB = "https://club.example";
const LOBBY = "https://lobby.example";

const held = new Map<string, HomeHubList>();
const down = new Set<string>();
let posts: { hub: string; list: HomeHubList }[] = [];

function join(hub: string, scope: "member" | "lobby" = "member") {
  setSession(hub, { hub_id: hub, hub_url: hub, hub_name: hub, hub_pubkey: hub, token: "t", ws: null, scope } as unknown as HubSession);
}

beforeEach(() => {
  resetHubSessions();
  resetOwnHomeHubs();
  held.clear();
  down.clear();
  posts = [];
  stubFetch(async (url, init) => {
    const { origin, pathname } = new URL(url);
    if (down.has(origin)) throw new TypeError("fetch failed");
    if (pathname.endsWith("/designation")) {
      if (init?.method === "POST") {
        const list = JSON.parse(String(init.body)) as HomeHubList;
        posts.push({ hub: origin, list });
        held.set(origin, list);
        return new Response(null, { status: 200 });
      }
      const list = held.get(origin);
      return list ? Response.json(list) : new Response("No designation", { status: 404 });
    }
    return Response.json({ sequence: 0, head_hash: "" });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("telling every hub how to reach this person", () => {
  it("hands the signed list, unchanged, to a hub that has none", async () => {
    const list = TEST_KEYS.signHomeHubList([HOME], 3);
    held.set(HOME, list);
    join(HOME);
    join(CLUB);
    await shareHomeHubs();
    expect(posts).toEqual([{ hub: CLUB, list }]);
  });

  it("replaces an older list, and then has nothing left to send", async () => {
    held.set(HOME, TEST_KEYS.signHomeHubList([HOME, CLUB], 4));
    held.set(CLUB, TEST_KEYS.signHomeHubList([HOME], 3));
    join(HOME);
    join(CLUB);
    await shareHomeHubs();
    expect(posts.map((p) => [p.hub, p.list.sequence])).toEqual([[CLUB, 4]]);
    await shareHomeHubs();
    expect(posts).toHaveLength(1);
  });

  it("sends nothing while no home hub is chosen", async () => {
    join(CLUB);
    await shareHomeHubs();
    expect(posts).toEqual([]);
  });

  it("leaves out a lobby, where the person is not a member yet", async () => {
    held.set(HOME, TEST_KEYS.signHomeHubList([HOME], 1));
    join(HOME);
    join(LOBBY, "lobby");
    await shareHomeHubs();
    expect(posts).toEqual([]);
  });

  it("reaches a hub that was down once it connects again", async () => {
    held.set(HOME, TEST_KEYS.signHomeHubList([HOME], 1));
    join(HOME);
    join(CLUB);
    down.add(CLUB);
    await shareHomeHubs();
    expect(posts).toEqual([]);
    down.clear();
    await shareHomeHubs();
    expect(posts.map((p) => p.hub)).toEqual([CLUB]);
  }, 30_000);
});
