import { describe, it, expect, vi, beforeEach } from "vitest";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...args: unknown[]) => invokeMock(...args) }));

const { buildProfileEditorActions } = await import("./profileEditorActions");

const hub = { hub_id: "h1", hub_url: "http://hub.test", hub_name: "Orbita 9" } as Parameters<typeof buildProfileEditorActions>[0][number];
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

function answer(profileRead: unknown, me: unknown = {}, apps: unknown = []) {
  invokeMock.mockImplementation(async (cmd: string) => (cmd === "get_me_on_hub" ? me : cmd === "list_apps" ? apps : profileRead));
}

function stubInfo(capabilities: string[]) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ capabilities }))));
}

describe("desktop profile editor actions: hidden badges", () => {
  beforeEach(() => invokeMock.mockReset());

  it("reads the hub's hidden list from the holder's own profile read on a badges.hide hub", async () => {
    stubInfo(["badges.hide"]);
    answer({ display_name: "luna", badges: [{ id: "b1", label: "Early", hidden: true }, { id: "b2", label: "Veteran" }] });
    const p = await buildProfileEditorActions([hub]).getMyProfileOnHub("h1", "pk");
    expect(p.hides_badges).toBe(true);
    expect(p.hidden_badges).toEqual(["b1"]);
    expect(p.badges.map((b) => b.id)).toEqual(["b1", "b2"]);
  });

  it("offers nothing to hide on an older hub", async () => {
    stubInfo([]);
    answer({ badges: [{ id: "b1", label: "Early" }] });
    const p = await buildProfileEditorActions([hub]).getMyProfileOnHub("h1", "pk");
    expect(p.hides_badges).toBe(false);
    expect(p.hidden_badges).toEqual([]);
  });

  it("takes the name color from /me, not the role-resolved one in the profile", async () => {
    stubInfo([]);
    answer({ name_color: "#f39c12" }, { name_color: null });
    expect((await buildProfileEditorActions([hub]).getMyProfileOnHub("h1", "pk")).name_color).toBeNull();
  });

  it("sends hidden_badges only when the card has a list for that hub", async () => {
    invokeMock.mockResolvedValue(undefined);
    const actions = buildProfileEditorActions([hub]);
    await actions.updateMyProfileOnHub("h1", { ...profile, hidden_badges: ["b1"] });
    expect(invokeMock.mock.calls[0][1].profile.hidden_badges).toEqual(["b1"]);
    await actions.updateMyProfileOnHub("h1", profile);
    expect("hidden_badges" in invokeMock.mock.calls[1][1].profile).toBe(false);
  });

  it("reads a badges.earned hub's awards with their icon, and names a program badge from list_apps", async () => {
    stubInfo(["badges.hide", "badges.earned"]);
    answer({ badges: [{ id: "b1", label: "Champion", icon: "🏆", program_pubkey: "p1" }] }, {}, [{ pubkey: "p1", name: "TourneyBot" }]);
    const p = await buildProfileEditorActions([hub]).getMyProfileOnHub("h1", "pk");
    expect(p.lists_earned_badges).toBe(true);
    expect(p.hides_badges).toBe(true);
    expect(p.badges[0]).toMatchObject({ icon: "🏆", program_name: "TourneyBot" });
    expect(invokeMock.mock.calls.some(([cmd, args]) => cmd === "list_apps" && args.hubUrl === "http://hub.test")).toBe(true);
  });
});
