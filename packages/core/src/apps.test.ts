import { describe, it, expect } from "vitest";
import { parseGameLaunchCard, noteAppJoin, takeAppJoin, appSessionKey } from "./apps";

describe("parseGameLaunchCard", () => {
  it("parses a full card", () => {
    expect(
      parseGameLaunchCard({
        entry_url: "https://app.example/ttt",
        name: "Tic-Tac-Toe",
        description: "1v1",
        thumbnail_url: "https://app.example/thumb.png",
      }),
    ).toEqual({
      entry_url: "https://app.example/ttt",
      name: "Tic-Tac-Toe",
      description: "1v1",
      thumbnail_url: "https://app.example/thumb.png",
    });
  });

  it("parses a minimal card, leaving optional fields out", () => {
    expect(parseGameLaunchCard({ entry_url: "https://app.example/ttt", name: "Tic-Tac-Toe" })).toEqual({
      entry_url: "https://app.example/ttt",
      name: "Tic-Tac-Toe",
      description: undefined,
      thumbnail_url: undefined,
    });
  });

  it("rejects a missing entry_url", () => {
    expect(parseGameLaunchCard({ name: "Tic-Tac-Toe" })).toBeNull();
  });

  it("rejects a missing name", () => {
    expect(parseGameLaunchCard({ entry_url: "https://app.example/ttt" })).toBeNull();
  });

  it("rejects non-object input", () => {
    expect(parseGameLaunchCard(null)).toBeNull();
    expect(parseGameLaunchCard(undefined)).toBeNull();
    expect(parseGameLaunchCard("not an object")).toBeNull();
  });

  it("ignores non-string optional fields", () => {
    expect(
      parseGameLaunchCard({ entry_url: "https://app.example/ttt", name: "T", description: 42 }),
    ).toEqual({
      entry_url: "https://app.example/ttt",
      name: "T",
      description: undefined,
      thumbnail_url: undefined,
    });
  });
});

describe("takeAppJoin", () => {
  it("honours an app_open only once, and only for a recent join", () => {
    expect(takeAppJoin("never-joined", "c", 0)).toBe(false);
    noteAppJoin("a", "c", 1_000);
    expect(takeAppJoin("a", "c", 2_000)).toBe(true);
    expect(takeAppJoin("a", "c", 2_000)).toBe(false);
    noteAppJoin("b", "c", 1_000);
    expect(takeAppJoin("b", "c", 1_000 + 61_000)).toBe(false);
  });
});

describe("app sessions per channel", () => {
  it("keys by app and channel", () => {
    expect(appSessionKey("ttt", "A")).not.toBe(appSessionKey("ttt", "B"));
  });

  it("a join in one channel does not authorise an open in another", () => {
    noteAppJoin("x", "A", 1_000);
    expect(takeAppJoin("x", "B", 1_000)).toBe(false);
    expect(takeAppJoin("x", "A", 1_000)).toBe(true);
  });
});
