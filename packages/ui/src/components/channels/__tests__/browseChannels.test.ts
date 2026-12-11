import { describe, it, expect } from "vitest";
import type { Channel } from "@wavvon/core";
import { buildChannelTree } from "@wavvon/core";
import { browseGroups, inSidebar, isShown, withShown } from "../browseChannels";
import { categoryHasVisibleChannel, categoryHasAnyChannel } from "../../layout/ChannelSidebar";

function ch(id: string, parent: string | null, order: number, extra: Partial<Channel> = {}): Channel {
  return {
    id, name: id, created_by: "x", parent_id: parent, is_category: false,
    display_order: order, description: null, icon: null, color: null,
    custom_icon_svg: null, created_at: 0, ...extra,
  };
}
const cat = (id: string, parent: string | null, order: number) => ch(id, parent, order, { is_category: true });

describe("browse channels", () => {
  it("treats a channel without shown, from an older hub, as shown", () => {
    expect(isShown(ch("a", null, 0))).toBe(true);
    expect(isShown(ch("a", null, 0, { shown: false }))).toBe(false);
  });

  it("keeps the open channel in the sidebar even when hidden", () => {
    const hidden = ch("a", null, 0, { shown: false });
    expect(inSidebar(hidden, null)).toBe(false);
    expect(inSidebar(hidden, "a")).toBe(true);
  });

  it("groups channels under the category that holds them, in order, nested ones by path", () => {
    const channels = [
      ch("root", null, 0),
      cat("games", null, 1),
      ch("mc", "games", 1),
      ch("lol", "games", 0),
      cat("raids", "games", 2),
      ch("tue", "raids", 0),
      cat("empty", null, 2),
    ];
    const groups = browseGroups(channels);
    expect(groups.map((g) => [g.category?.id ?? null, g.path, g.channels.map((c) => c.id)])).toEqual([
      [null, [], ["root"]],
      ["games", ["games"], ["lol", "mc"]],
      ["raids", ["games", "raids"], ["tue"]],
    ]);
  });

  it("applies a choice to the named channels only", () => {
    const out = withShown([ch("a", null, 0), ch("b", null, 1)], ["b"], false);
    expect(out.map((c) => c.shown)).toEqual([undefined, false]);
  });

  it("drops a category whose channels are all hidden, but not one still empty", () => {
    const tree = buildChannelTree([
      cat("c", null, 0), ch("a", "c", 0, { shown: false }),
      cat("new", null, 1),
    ]);
    const [c, fresh] = tree;
    expect(categoryHasVisibleChannel(c, null)).toBe(false);
    expect(categoryHasVisibleChannel(c, "a")).toBe(true);
    expect(categoryHasAnyChannel(c)).toBe(true);
    expect(categoryHasAnyChannel(fresh)).toBe(false);
  });
});
