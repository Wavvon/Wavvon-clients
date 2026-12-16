import { describe, expect, it } from "vitest";
import { suggestArchiveFilename } from "./archive";

describe("archive filename", () => {
  it("suggests a dated .json.enc filename", () => {
    expect(suggestArchiveFilename(new Date("2026-10-17T12:00:00Z"))).toBe("wavvon-archive-2026-10-17.json.enc");
  });
});
