import { describe, it, expect } from "vitest";
import {
  EMPTY_LAYOUT, parseLayout, pruneLayout, togglePin, createFolder, moveHubToFolder,
  movePinned, badgeHome, tabBadges, deleteFolder, mergeUnknownHubs, type HubLayout,
} from "../hubLayout";

const withFolder = moveHubToFolder(
  moveHubToFolder(togglePin(createFolder(EMPTY_LAYOUT, "Games", "f1"), "f1"), "a", "f1"),
  "b",
  "f1",
);

describe("hubLayout", () => {
  it("reads garbage as the empty layout", () => {
    expect(parseLayout("not json")).toEqual(EMPTY_LAYOUT);
    expect(parseLayout(JSON.stringify({ folders: 3 }))).toEqual(EMPTY_LAYOUT);
  });

  it("counts a notification in exactly one place", () => {
    // a: in the pinned folder; b: in it and pinned itself; c: loose.
    const layout = togglePin(withFolder, "b");
    expect(badgeHome(layout, "a")).toBe("f1");
    expect(badgeHome(layout, "b")).toBe("b");
    expect(badgeHome(layout, "c")).toBeNull();
    const { tabs, rest } = tabBadges(layout, ["a", "b", "c", "d"], { a: 2, b: 1, c: 4, d: 0 }, { a: { x: 3 }, d: { y: 5 } });
    expect(tabs).toEqual({ f1: { mentions: 3, unread: true }, b: { mentions: 0, unread: true } });
    // A hub read to zero counts nothing, whatever stale mentions say.
    expect(rest).toEqual({ mentions: 0, unread: true });
  });

  it("counts a mention in a channel two allied hubs share once", () => {
    const { tabs, rest } = tabBadges(withFolder, ["a", "b", "c", "d"], { a: 1, b: 1, c: 2, d: 1 }, {
      a: { shared: 1 }, b: { shared: 1 }, c: { shared: 1, own: 2 }, d: { shared: 1 },
    });
    expect(tabs.f1.mentions).toBe(1);
    expect(rest.mentions).toBe(3);
  });

  it("a hub moved into a folder loses its own tab", () => {
    const pinnedHub = togglePin(withFolder, "c");
    expect(moveHubToFolder(pinnedHub, "c", "f1").pinned).toEqual(["f1"]);
  });

  it("reorders tabs and forgets hubs that are gone", () => {
    const layout = togglePin(togglePin(withFolder, "c"), "d");
    expect(movePinned(layout, "d", "f1").pinned).toEqual(["d", "f1", "c"]);
    const pruned = pruneLayout(layout, ["a", "c"]);
    expect(pruned.pinned).toEqual(["f1", "c"]);
    expect(pruned.folders[0].hubs).toEqual(["a"]);
  });
});

describe("an edit made where some hubs are unknown (#685)", () => {
  // This device has a and b; another device also has c, pinned between them
  // and filed in folder f with b.
  const full: HubLayout = { folders: [{ id: "f", name: "Games", hubs: ["b", "c"] }], pinned: ["a", "c", "f"] };
  const here = ["a", "b"];

  it("keeps the unknown hub's pin and folder place through an unrelated edit", () => {
    const view = pruneLayout(full, here);
    expect(view).toEqual({ folders: [{ id: "f", name: "Games", hubs: ["b"] }], pinned: ["a", "f"] });
    const edited = movePinned(view, "f", "a");
    expect(mergeUnknownHubs(full, edited, here)).toEqual({
      folders: [{ id: "f", name: "Games", hubs: ["b", "c"] }],
      pinned: ["f", "a", "c"],
    });
  });

  it("drops the unknown hub with its folder when the folder is deleted", () => {
    const edited = deleteFolder(pruneLayout(full, here), "f");
    expect(mergeUnknownHubs(full, edited, here)).toEqual({ folders: [], pinned: ["a", "c"] });
  });

  it("changes nothing when every hub is known", () => {
    const edited = togglePin(full, "b");
    expect(mergeUnknownHubs(full, edited, ["a", "b", "c"])).toBe(edited);
  });
});
