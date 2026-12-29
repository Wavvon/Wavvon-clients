import { describe, it, expect, vi, beforeEach } from "vitest";

let caps: string[] = [];
const calls: { path: string; body?: string }[] = [];
let profileRead: unknown = {};
let meRead: unknown = {};
let appsRead: unknown = [];

vi.mock("../session", () => ({
  getSession: () => ({ hub_id: "h1", hub_url: "https://hub.example", token: "t" }),
  hubSupports: (_hubId: string, cap: string) => caps.includes(cap),
}));
vi.mock("../seat", () => ({ seatOf: async () => "me" }));
vi.mock("../commands/identity", () => ({ getHomeHubDesignation: async () => null }));
vi.mock("../../identity/store", () => ({ loadIdentity: async () => null, masterPubkeyOf: () => "me" }));
type Init = { params?: { path?: Record<string, string> }; body?: unknown };
vi.mock("../http", () => {
  // The typed route with its path parameters filled in, answered by what the test set up.
  const answer = async (route: string, init?: Init) => {
    const path = route.replace(/\{(\w+)\}/g, (_, k: string) => init?.params?.path?.[k] ?? "");
    calls.push({ path, body: init?.body === undefined ? undefined : JSON.stringify(init.body) });
    return { data: path === "/me" ? meRead : path === "/apps" ? appsRead : profileRead };
  };
  return {
    hubCallWithToken: async (
      _url: string,
      _token: string,
      run: (rest: { GET: typeof answer; PATCH: typeof answer }) => Promise<{ data: unknown }>,
    ) => (await run({ GET: answer, PATCH: answer })).data,
  };
});

import { getMyProfileOnHub, updateMyProfileOnHub } from "../commands/myProfile";

const profile = {
  display_name: "luna",
  avatar: null,
  bio: null,
  pronouns: null,
  status_message: null,
  activities: null,
  accent_color: null,
  name_color: null,
  cover: null,
  favorite_hubs: [],
  show_hubs: false,
  birthday: null,
};

describe("web hub profile: hidden badges", () => {
  beforeEach(() => {
    calls.length = 0;
  });

  it("reads the hub's list from the holder's own profile read on a badges.hide hub", async () => {
    caps = ["badges.hide"];
    profileRead = { display_name: "luna", badges: [{ id: "b1", label: "Early", hidden: true }, { id: "b2", label: "Veteran" }] };
    const p = await getMyProfileOnHub("h1", "me");
    expect(calls.map((c) => c.path)).toContain("/users/me/profile");
    expect(p.hides_badges).toBe(true);
    expect(p.hidden_badges).toEqual(["b1"]);
  });

  it("offers nothing to hide on an older hub", async () => {
    caps = [];
    profileRead = { badges: [{ id: "b1", label: "Early" }] };
    const p = await getMyProfileOnHub("h1", "me");
    expect(p.hides_badges).toBe(false);
    expect(p.hidden_badges).toEqual([]);
  });

  // The profile read carries the color others see, which a colored role
  // overrides; the card edits the member's own choice.
  it("takes the name color from /me, not the role-resolved one in the profile", async () => {
    profileRead = { name_color: "#f39c12", badges: [] };
    meRead = { name_color: null };
    expect((await getMyProfileOnHub("h1", "me")).name_color).toBeNull();
    meRead = { name_color: "#123456" };
    expect((await getMyProfileOnHub("h1", "me")).name_color).toBe("#123456");
  });

  it("PATCHes hidden_badges as a full list, and leaves it out when the card has none for the hub", async () => {
    calls.length = 0;
    await updateMyProfileOnHub("h1", { ...profile, hidden_badges: [] });
    expect(JSON.parse(calls[0].body!).hidden_badges).toEqual([]);
    await updateMyProfileOnHub("h1", profile);
    expect("hidden_badges" in JSON.parse(calls[1].body!)).toBe(false);
  });

  it("reads a badges.earned hub's awards with their icon, and names a program badge from /apps", async () => {
    caps = ["badges.hide", "badges.earned"];
    appsRead = [{ pubkey: "p1", name: "TourneyBot", commands: [] }];
    profileRead = { badges: [{ id: "b1", label: "Champion", icon: "🏆", program_pubkey: "p1" }, { id: "b2", label: "Early" }] };
    const p = await getMyProfileOnHub("h1", "me");
    expect(p.lists_earned_badges).toBe(true);
    expect(p.badges[0]).toMatchObject({ icon: "🏆", program_pubkey: "p1", program_name: "TourneyBot" });
    expect(p.badges[1].program_name).toBeUndefined();
  });

  it("does not ask for the program list when no badge is a program's", async () => {
    caps = [];
    calls.length = 0;
    profileRead = { badges: [{ id: "b2", label: "Early" }] };
    const p = await getMyProfileOnHub("h1", "me");
    expect(p.lists_earned_badges).toBe(false);
    expect(calls.map((c) => c.path)).not.toContain("/apps");
  });
});
