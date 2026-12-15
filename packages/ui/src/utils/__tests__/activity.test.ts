import { describe, it, expect } from "vitest";
import {
  fromHubNotification, filterActivity, mergeHubActivity, markAllActivityRead,
  unreadChannelsByHub, whisperActivity, type HubNotification,
} from "../activity";

const hub = { hubId: "h1", hubName: "Orbit" };
const row = (id: string, kind: string, at: number, read = false, channel = "c1"): HubNotification => ({
  id, kind, channel_id: channel, channel_name: "general", message_id: `m${id}`,
  sender: "abcdef0123", sender_name: null, excerpt: "hi", created_at: at, read,
});

describe("activity", () => {
  it("maps a hub row, naming an unnamed sender by key and reading an unknown kind as a mention", () => {
    const i = fromHubNotification({ ...row("1", "brand-new", 5), role_name: null, reply_excerpt: "q" }, hub);
    expect(i).toMatchObject({ key: "h1:1", kind: "mention", senderName: "abcdef01", replyExcerpt: "q", at: 5 });
  });

  it("filters by kind and read state, newest first; whispers only under all, read or not", () => {
    const items = [
      fromHubNotification(row("1", "mention", 1), hub),
      fromHubNotification(row("2", "reply", 2), hub),
      fromHubNotification(row("3", "everyone", 3, true), hub),
      ...whisperActivity([{ pubkey: "w", startedAt: 4, live: false }], hub, () => "W"),
    ];
    expect(filterActivity(items, "all", true).map((i) => i.key)).toEqual(["whisper:w:4", "h1:2", "h1:1"]);
    expect(filterActivity(items, "mentions", false).map((i) => i.key)).toEqual(["h1:3", "h1:1"]);
    expect(filterActivity(items, "replies", true).map((i) => i.key)).toEqual(["h1:2"]);
  });

  it("replaces one hub's rows, keeps whispers, and marks all read hub by hub", () => {
    const a = [fromHubNotification(row("1", "mention", 1, false, "c1"), hub), fromHubNotification(row("2", "reply", 2, false, "c1"), hub)];
    const w = whisperActivity([{ pubkey: "w", startedAt: 3, live: true }], hub, () => "W");
    const other = fromHubNotification(row("9", "mention", 9, false, "x"), { hubId: "h2", hubName: "Two" });
    const all = [...a, ...w, other];
    expect(unreadChannelsByHub(all)).toEqual({ h1: ["c1"], h2: ["x"] });
    const merged = mergeHubActivity(all, "h1", []);
    expect(merged.map((i) => i.key)).toEqual(["whisper:w:3", "h2:9"]);
    const read = markAllActivityRead(all);
    expect(unreadChannelsByHub(read)).toEqual({});
    expect(read.find((i) => i.kind === "whisper")).toBe(w[0]);
  });
});
