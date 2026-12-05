import { describe, expect, it } from "vitest";
import { groupReports } from "../ReportsPage";
import { lockdownSpan } from "../RaidPage";
import { hubUpdatedArea } from "../AuditLogSection";
import type { Report } from "../../../types";

const t = (key: string, values?: Record<string, unknown>) =>
  values ? `${key.split(".").pop()}:${Object.values(values).join(",")}` : key.split(".").pop()!;

const report = (id: string, message: string, reason: string): Report => ({
  id,
  message_id: message,
  message_content: `text of ${message}`,
  channel_id: "c1",
  message_author_pubkey: `author-${message}`,
  reporter_pubkey: `reporter-${id}`,
  reason,
  reported_at: 0,
  status: "pending",
});

describe("groupReports", () => {
  it("makes one row per message, with each reason once", () => {
    const rows = groupReports([report("r1", "m1", "spam"), report("r2", "m2", "insulti"), report("r3", "m1", "spam"), report("r4", "m1", "truffa")]);
    expect(rows.map((r) => r.messageId)).toEqual(["m1", "m2"]);
    expect(rows[0].reports.map((r) => r.id)).toEqual(["r1", "r3", "r4"]);
    expect(rows[0].reasons).toEqual(["spam", "truffa"]);
    expect(rows[0].author).toBe("author-m1");
  });

  it("puts the most reported message first and keeps the hub's order otherwise", () => {
    const rows = groupReports([report("r1", "a", "x"), report("r2", "b", "x"), report("r3", "c", "x"), report("r4", "c", "x")]);
    expect(rows.map((r) => r.messageId)).toEqual(["c", "a", "b"]);
  });
});

describe("lockdownSpan", () => {
  it("rounds to at least a minute", () => {
    expect(lockdownSpan(t, 5)).toBe("minutes:1");
    expect(lockdownSpan(t, 20 * 60)).toBe("minutes:20");
  });

  it("switches to hours, then days", () => {
    expect(lockdownSpan(t, 3 * 3600)).toBe("hours:3");
    expect(lockdownSpan(t, 2 * 86400)).toBe("days:2");
  });
});

describe("hubUpdatedArea", () => {
  it("names the first page in menu order", () => {
    expect(hubUpdatedArea(["farewell_label", "name", "timezone"])).toBe("card");
    expect(hubUpdatedArea(["max_attachment_bytes", "require_approval"])).toBe("entry");
  });

  it("falls back to the hub settings", () => {
    expect(hubUpdatedArea(["stream_limits"])).toBe("other");
    expect(hubUpdatedArea([])).toBe("other");
  });
});
