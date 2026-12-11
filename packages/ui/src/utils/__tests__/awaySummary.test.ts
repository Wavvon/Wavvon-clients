import { describe, expect, it } from "vitest";
import { awaySummary, type HubNotification } from "../activity";

const row = (kind: string, created_at: number, read = false): HubNotification => ({
  id: `${kind}${created_at}`, kind, channel_id: "c", channel_name: "general", message_id: "m",
  sender: "s", excerpt: "", created_at, read,
});

describe("awaySummary", () => {
  it("counts unread rows newer than the last run, per hub", () => {
    const s = awaySummary(
      [[row("mention", 200), row("role", 300), row("reply", 50)], [row("reply", 400), row("everyone", 500, true)], []],
      100,
    );
    expect(s).toEqual({ mentions: 2, replies: 1, hubs: 2 });
  });

  it("is null when nothing new arrived", () => {
    expect(awaySummary([[row("mention", 50), row("reply", 500, true)]], 100)).toBeNull();
  });
});
