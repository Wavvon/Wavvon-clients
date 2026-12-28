import { describe, it, expect } from "vitest";
import {
  bumpChannelUnread,
  clearChannelUnread,
  clearHubChannelUnread,
  seedHubUnread,
  seedHubHidden,
  setChannelHidden,
  unreadCountsByHub,
  totalUnread,
  unreadDocumentTitle,
  firstUnreadId,
  bumpChannelMention,
  clearChannelMention,
  clearHubMention,
  seedHubMentions,
  mentionCountsByHub,
  countsToShow,
  type UnreadMap,
} from "../unreadCounts";

const MAP: UnreadMap = { hubA: { general: true }, hubB: {} };

describe("countsToShow", () => {
  it("shows what the notify level lets through", () => {
    const count = { channel_id: "c", unread_count: 5, mention_count: 2 };
    expect(countsToShow([count], () => "all")).toEqual([count]);
    expect(countsToShow([count], () => "mentions")).toEqual([{ ...count, unread_count: 2 }]);
    expect(countsToShow([count], () => "silent")).toEqual([{ ...count, unread_count: 0, mention_count: 0 }]);
  });
});

describe("unread map transitions", () => {
  // The identity checks are the point of these tests: desktop persists on
  // every new object, so a transition that rebuilds the map when nothing
  // changed writes to disk on every incoming message in an already-unread
  // channel — invisible on screen, and exactly the kind of thing that only
  // shows up as a mysteriously busy disk.
  it("returns the same object when a channel is already unread", () => {
    expect(bumpChannelUnread(MAP, "hubA", "general")).toBe(MAP);
  });

  it("returns the same object when clearing a channel that is already read", () => {
    expect(clearChannelUnread(MAP, "hubA", "random")).toBe(MAP);
    expect(clearChannelUnread(MAP, "unknown-hub", "general")).toBe(MAP);
  });

  it("returns the same object when clearing a hub with nothing unread", () => {
    expect(clearHubChannelUnread(MAP, "hubB")).toBe(MAP);
    expect(clearHubChannelUnread(MAP, "unknown-hub")).toBe(MAP);
  });

  it("marks a channel unread without touching the other hubs", () => {
    const next = bumpChannelUnread(MAP, "hubA", "random");
    expect(next.hubA).toEqual({ general: true, random: true });
    expect(next.hubB).toBe(MAP.hubB);
    expect(MAP.hubA).toEqual({ general: true });
  });

  it("clears one channel and leaves the rest", () => {
    const two = bumpChannelUnread(MAP, "hubA", "random");
    expect(clearChannelUnread(two, "hubA", "general").hubA).toEqual({ random: true });
  });

  it("seeds from server counts, and a zero count is read rather than absent", () => {
    const next = seedHubUnread(MAP, "hubA", [
      { channel_id: "general", unread_count: 0 },
      { channel_id: "random", unread_count: 4 },
    ]);
    expect(next.hubA).toEqual({ random: true });
  });

  it("replaces the hub's set on seed rather than merging into it", () => {
    const next = seedHubUnread(MAP, "hubA", []);
    expect(next.hubA).toEqual({});
  });
});

describe("derived counts and title", () => {
  it("counts unread channels per hub", () => {
    const map = bumpChannelUnread(bumpChannelUnread(MAP, "hubA", "random"), "hubB", "news");
    expect(unreadCountsByHub(map)).toEqual({ hubA: 2, hubB: 1 });
    expect(totalUnread(map)).toBe(3);
  });

  it("counts a channel two allied hubs share once, and a hidden one not at all", () => {
    const map = { hubA: { shared: true, own: true }, hubB: { shared: true } };
    expect(totalUnread(map)).toBe(2);
    expect(totalUnread(map, { hubA: { own: true } })).toBe(1);
  });

  it("caps the title at 99+ and drops the prefix at zero", () => {
    expect(unreadDocumentTitle(0)).toBe("Wavvon");
    expect(unreadDocumentTitle(1)).toBe("(1) Wavvon");
    expect(unreadDocumentTitle(99)).toBe("(99) Wavvon");
    expect(unreadDocumentTitle(100)).toBe("(99+) Wavvon");
  });
});

describe("firstUnreadId", () => {
  const msgs = [
    { id: "a", sender: "bob", created_at: 10 },
    { id: "b", sender: "me", created_at: 20 },
    { id: "c", sender: "bob", created_at: 30 },
  ];
  it("picks the first later message someone else wrote", () => {
    expect(firstUnreadId(msgs, 15, "me")).toBe("c");
    expect(firstUnreadId(msgs, 5, "me")).toBe("a");
  });
  it("draws nothing when caught up, never read, or the hub did not say", () => {
    expect(firstUnreadId(msgs, 30, "me")).toBeNull();
    expect(firstUnreadId(msgs, 0, "me")).toBeNull();
    expect(firstUnreadId(msgs, null, "me")).toBeNull();
  });
});

describe("mention counts", () => {
  it("counts each mention and clears a channel or a whole hub", () => {
    let m = bumpChannelMention({}, "h", "a");
    m = bumpChannelMention(m, "h", "a");
    m = bumpChannelMention(m, "h", "b");
    expect(mentionCountsByHub(m)).toEqual({ h: 3 });
    m = clearChannelMention(m, "h", "a");
    expect(m).toEqual({ h: { b: 1 } });
    expect(clearChannelMention(m, "h", "zzz")).toBe(m);
    expect(clearHubMention(m, "h")).toEqual({ h: {} });
    expect(clearHubMention({}, "h")).toEqual({});
  });

  it("seeds from mention_count, and keeps live counts when the hub sends none", () => {
    const live = bumpChannelMention({}, "h", "a");
    const seeded = seedHubMentions(live, "h", [
      { channel_id: "a", mention_count: 0 },
      { channel_id: "b", mention_count: 2 },
    ]);
    expect(seeded).toEqual({ h: { b: 2 } });
    expect(seedHubMentions(live, "h", [{ channel_id: "a" }])).toBe(live);
  });
});

describe("hidden channels", () => {
  it("keep their unread mark but leave the hub's count", () => {
    const unread = seedHubUnread({}, "h", [
      { channel_id: "a", unread_count: 2 },
      { channel_id: "b", unread_count: 1 },
    ]);
    const hidden = seedHubHidden({}, "h", [
      { channel_id: "a", shown: true },
      { channel_id: "b", shown: false },
    ]);
    expect(unread.h).toEqual({ a: true, b: true });
    expect(unreadCountsByHub(unread, hidden)).toEqual({ h: 1 });
    expect(unreadCountsByHub(unread, setChannelHidden(hidden, "h", "b", false))).toEqual({ h: 2 });
  });

  it("are left alone by a hub that does not say", () => {
    const prev = { h: { b: true as const } };
    expect(seedHubHidden(prev, "h", [{ channel_id: "b" }])).toBe(prev);
  });
});
