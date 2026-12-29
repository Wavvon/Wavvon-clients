import { describe, expect, it } from "vitest";
import { normalizeListingLanguages, normalizeListingTags } from "./identityListing";

describe("identity listing", () => {
  it("keeps only tags and languages the directory accepts", () => {
    expect(normalizeListingTags("Board Games, chess, chess, -bad")).toEqual(["board-games", "chess"]);
    expect(normalizeListingLanguages("it, en-GB, english")).toEqual(["it", "en-GB"]);
    expect(normalizeListingLanguages("EN, Pt-BR, it")).toEqual(["en", "pt-BR", "it"]);
  });
});
