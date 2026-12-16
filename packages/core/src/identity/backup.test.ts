import { describe, expect, it } from "vitest";
import { suggestBackupFilename } from "./backup";

describe("backup filename", () => {
  it("suggests a filename with the .wavvon-backup extension", () => {
    const name = suggestBackupFilename("My Laptop!", new Date("2026-07-20T00:00:00Z"));
    expect(name).toBe("wavvon-my-laptop-2026-07-20.wavvon-backup");
  });
});
