// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Channel } from "@wavvon/core";
import { useSharedChannel, type SharedChannelDeps, type SharedChannelState } from "../useSharedChannel";
import { CHANNEL_MEMBERS_CHANGED } from "../../utils/channelMembers";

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

it("grants nothing in an allied channel whose permissions are not known yet", async () => {
  await show({ ...base(), getPermissions: () => new Promise(() => {}) });
  expect(state.permissions!.size).toBe(0);
});

it("lists everyone in a channel this hub shares, under this hub's own rules", async () => {
  const deps = { ...base(), channel: { id: "c" } as Channel, allianceChannels: { p: [{ channel_id: "c" } as never] } };
  await show(deps);
  expect(state.members).toHaveLength(1);
  expect(state.permissions).toBeNull();
  expect(deps.getPermissions).not.toHaveBeenCalled();
});

it("asks nothing for a channel nobody shares, a hub that is down or one too old", async () => {
  for (const over of [{ channel: { id: "own" } as Channel }, { channel: allied({ unreachable: true }) }, { supported: false }]) {
    const deps = { ...base(), ...over };
    await show(deps);
    expect(deps.getMembers).not.toHaveBeenCalled();
    expect(state.members).toBeNull();
  }
});
