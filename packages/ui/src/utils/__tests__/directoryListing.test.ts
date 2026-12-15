import { describe, expect, it } from "vitest";
import { cardListing } from "../directoryListing";

describe("cardListing", () => {
  it("passes the card through when it fits", () => {
    expect(cardListing({ description: "A hub", tags: ["music"], languages: ["it", "en"] })).toEqual({
      tags: ["music"],
      languages: ["it", "en"],
      bio: "A hub",
    });
  });

  it("cuts what the directory would refuse", () => {
    const l = cardListing({
      description: "x".repeat(600),
      tags: ["", "y".repeat(33), ...Array.from({ length: 12 }, (_, i) => `t${i}`)],
      languages: ["en", "it", "de", "es", "fr", "pt"],
    });
    expect(l.bio).toHaveLength(500);
    expect(l.tags).toHaveLength(10);
    expect(l.tags).not.toContain("");
    expect(l.languages).toHaveLength(5);
  });

  it("lists a hub with no description as an empty bio", () => {
    expect(cardListing({ tags: [], languages: [] }).bio).toBe("");
  });
});
