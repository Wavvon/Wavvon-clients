import { describe, it, expect } from "vitest";
import type { AllianceSharedChannel } from "./types";
import { alliedChannels, canOpenChannel, channelPath, findTreeNode, buildChannelTree, type Channel } from "./channels";

function makeChannel(id: string, parent_id: string | null, overrides: Partial<Channel> = {}): Channel {
  return {
    id,
    name: id,
    created_by: "someone",
    parent_id,
    is_category: false,
    display_order: 0,
    description: null,
    icon: null,
    color: null,
    custom_icon_svg: null,
    created_at: 0,
    ...overrides,
  };
}

describe("channelPath (nested-channels-ux.md §1.4)", () => {
  const games = makeChannel("games", null, { name: "Games", is_category: true });
  const lol = makeChannel("lol", "games", { name: "LoL", is_category: true });
  const alliance = makeChannel("alliance", "lol", { name: "Alliance", is_category: true });
  const raidPlanning = makeChannel("raid-planning", "alliance", { name: "raid-planning" });
  const channels: Channel[] = [games, lol, alliance, raidPlanning];

  it("walks parent_id to root, root→leaf order, inclusive of the leaf", () => {
    expect(channelPath(channels, "raid-planning")).toEqual([games, lol, alliance, raidPlanning]);
  });

  it("returns a single-element array for a root-level channel", () => {
    expect(channelPath(channels, "games")).toEqual([games]);
  });

  it("returns [] for an unknown id", () => {
    expect(channelPath(channels, "does-not-exist")).toEqual([]);
  });

  it("stops instead of looping forever on a parent_id cycle", () => {
    const a = makeChannel("a", "b");
    const b = makeChannel("b", "a");
    const cyclic = [a, b];
    const result = channelPath(cyclic, "a");
    expect(result.length).toBeLessThanOrEqual(2);
    expect(result.map((c) => c.id)).toContain("a");
  });

  it("handles a self-referencing parent_id without infinite looping", () => {
    const selfParent = makeChannel("x", "x");
    const result = channelPath([selfParent], "x");
    expect(result).toEqual([selfParent]);
  });

  describe("findTreeNode", () => {
    const tree = buildChannelTree(channels);

    it("finds a node by id anywhere in the tree", () => {
      const found = findTreeNode(tree, "alliance");
      expect(found?.node.id).toBe("alliance");
      expect(found?.depth).toBe(2);
    });

    it("finds a root-level node", () => {
      expect(findTreeNode(tree, "games")?.node.id).toBe("games");
    });

    it("returns null for an unknown id", () => {
      expect(findTreeNode(tree, "does-not-exist")).toBeNull();
    });
  });
});

describe("alliedChannels", () => {
  const shared = (channel_id: string, over: Partial<AllianceSharedChannel> = {}) => ({
    channel_id, channel_name: channel_id, hub_public_key: "ally", hub_name: "Ally",
    channel_type: "text", parent_id: null, is_category: false, ...over,
  }) as AllianceSharedChannel;
  const pact = [{ id: "p", name: "Pact" }];

  it("leaves out what the open hub shares itself", () => {
    const list = alliedChannels(pact, { p: [shared("ours", { hub_public_key: "me" }), shared("theirs")] }, "me");
    expect(list.map((c) => c.id)).toEqual(["theirs"]);
    expect(list[0].allied).toMatchObject({ alliance_id: "p", alliance_name: "Pact", hub_name: "Ally", accessible: true, unreachable: false });
  });

  it("keeps a category's channels under it, and roots a channel whose category is not shared", () => {
    const list = alliedChannels(pact, { p: [shared("cat", { is_category: true }), shared("in", { parent_id: "cat" }), shared("alone", { parent_id: "secret" })] }, null);
    expect(list.map((c) => c.parent_id)).toEqual([null, "cat", null]);
  });

  it("lists a channel shared in two alliances once, from the one that opens it", () => {
    const two = [...pact, { id: "q", name: "Other" }];
    const list = alliedChannels(two, { p: [shared("x", { accessible: false })], q: [shared("x")] }, null);
    expect(list).toHaveLength(1);
    expect(list[0].allied!.alliance_id).toBe("q");
  });

  it("opens only what its roles open, on a hub that answers", () => {
    const [closed, down, open] = alliedChannels(pact, { p: [shared("a", { accessible: false }), shared("b", { unreachable: true }), shared("c")] }, null);
    expect([closed, down, open].map(canOpenChannel)).toEqual([false, false, true]);
    expect(canOpenChannel(makeChannel("own", null))).toBe(true);
  });
});
