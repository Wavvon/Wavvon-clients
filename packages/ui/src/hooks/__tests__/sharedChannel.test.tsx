// @vitest-environment happy-dom
import React, { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Channel } from "@wavvon/core";
import { useSharedChannel, type SharedChannelDeps, type SharedChannelState } from "../useSharedChannel";
import { useVoiceAvatars } from "../useVoiceAvatars";
import { CHANNEL_ACCESS_CHANGED, CHANNEL_MEMBERS_CHANGED, membersAsUsers, withChannelMembers } from "../../utils/channelMembers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
beforeEach(() => { root = createRoot(document.createElement("div")); });
afterEach(() => act(() => root.unmount()));

const allied = (over = {}) => ({ id: "c", allied: { accessible: true, unreachable: false, ...over } }) as unknown as Channel;
const person = (k: string) => ({ public_key: k, display_name: k, avatar: null, online: true, hub_name: "Ally" }) as never;
const base = (): SharedChannelDeps => ({
  channel: allied(), allianceChannels: {}, users: [], supported: true,
  getMembers: vi.fn(async () => [person("ada")]),
  getPermissions: vi.fn(async () => ({ permissions: ["messages.send"] })),
});
let state!: SharedChannelState;
const show = (deps: SharedChannelDeps) => act(async () => {
  const Probe = () => { state = useSharedChannel(deps); return null; };
  root.render(<Probe />);
});

it("takes an allied channel's people and permissions from the hub, and again when they change", async () => {
  const deps = base();
  await show(deps);
  expect(state.members!.map((u) => u.public_key)).toEqual(["ada"]);
  expect(state.permissions!.has("messages.send")).toBe(true);
  vi.mocked(deps.getMembers).mockResolvedValue([person("ada"), person("bea")]);
  await act(async () => { window.dispatchEvent(new CustomEvent(CHANNEL_MEMBERS_CHANGED, { detail: "c" })); });
  expect(state.members).toHaveLength(2);
});

it("knows a member of the hub that owns the channel", async () => {
  await show({ ...base(), getPermissions: async () => ({ permissions: ["messages.read"], member_of_owner: true }) });
  expect(state.memberOfOwner).toBe(true);
  await show(base());
  expect(state.memberOfOwner).toBe(false);
});

it("grants nothing in an allied channel whose permissions are not known yet", async () => {
  await show({ ...base(), getPermissions: () => new Promise(() => {}) });
  expect(state.permissions!.size).toBe(0);
});

it("lists everyone in a channel this hub shares, under this hub's own rules", async () => {
  const deps = { ...base(), channel: { id: "c" } as Channel, allianceChannels: { p: [{ channel_id: "c" } as never] } };
  await show(deps);
  expect(state.members).toHaveLength(1);
  expect(state.permissions).toBeNull();
});

it("says what may be done in any open channel, and again when access changes", async () => {
  const deps = { ...base(), channel: { id: "own" } as Channel };
  await show(deps);
  expect(state.effective!.has("messages.send")).toBe(true);
  vi.mocked(deps.getPermissions).mockResolvedValue({ permissions: [] });
  await act(async () => { window.dispatchEvent(new CustomEvent(CHANNEL_ACCESS_CHANGED)); });
  expect(state.effective!.has("messages.send")).toBe(false);
  // The hub's owner is held to no list.
  vi.mocked(deps.getPermissions).mockResolvedValue({ permissions: [], is_owner: true });
  await act(async () => { window.dispatchEvent(new CustomEvent(CHANNEL_ACCESS_CHANGED)); });
  expect(state.effective).toBeNull();
});

it("lists nobody once the channel is closed to the reader", async () => {
  const deps = base();
  let set!: (c: Channel) => void;
  const Probe = () => {
    const [channel, setChannel] = useState(deps.channel);
    set = setChannel;
    state = useSharedChannel({ ...deps, channel });
    return null;
  };
  await act(async () => root.render(<Probe />));
  expect(state.members).toHaveLength(1);
  await act(async () => set(allied({ accessible: false, banned: true })));
  expect(state.members).toBeNull();
});

it("draws a name in the color the alliance gives it", () => {
  const user = { public_key: "ada", name_color: "#111111", birthday: "01-02" } as never;
  const [ada, bea] = withChannelMembers([user], membersAsUsers([{ ...(person("ada") as object), name_color: "#222222" } as never, person("bea")], [user]));
  expect([ada.name_color, ada.birthday, bea.name_color]).toEqual(["#222222", "01-02", null]);
});

it("finds a visitor's picture in a voice room through its member list", async () => {
  const getMembers = vi.fn(async () => [{ ...(person("bea") as object), avatar: "pic" } as never]);
  let avatars!: Map<string, string | null>;
  const parts = { room: [{ public_key: "ada" }, { public_key: "bea" }], own: [{ public_key: "ada" }] } as never;
  const users = [{ public_key: "ada", avatar: "mine" }] as never;
  const Probe = () => { avatars = useVoiceAvatars(parts, users, getMembers); return null; };
  await act(async () => root.render(<Probe />));
  expect(getMembers.mock.calls).toEqual([["room"]]);
  expect([avatars.get("ada"), avatars.get("bea")]).toEqual(["mine", "pic"]);
});

it("asks nothing for a channel nobody shares, a hub that is down or one too old", async () => {
  for (const over of [{ channel: { id: "own" } as Channel }, { channel: allied({ unreachable: true }) }, { supported: false }]) {
    const deps = { ...base(), ...over };
    await show(deps);
    expect(deps.getMembers).not.toHaveBeenCalled();
    expect(state.members).toBeNull();
  }
});

it("shows only this hub's own members online while the owner does not answer", async () => {
  const deps = { ...base(), users: [{ ...person("bea") as object, status: "away" }] as never, getMembers: async () => [person("ada"), person("bea")] };
  let set!: (c: Channel) => void;
  const Probe = () => {
    const [channel, setChannel] = useState(deps.channel);
    set = setChannel;
    state = useSharedChannel({ ...deps, channel });
    return null;
  };
  await act(async () => { root.render(<Probe />); });
  const online = () => Object.fromEntries(state.members!.map((m) => [m.public_key, m.online]));
  expect(online()).toEqual({ ada: true, bea: true });
  await act(async () => { set(allied({ unreachable: true })); });
  expect(online()).toEqual({ ada: false, bea: true });
  await act(async () => { set(allied()); });
  expect(online()).toEqual({ ada: true, bea: true });
});
