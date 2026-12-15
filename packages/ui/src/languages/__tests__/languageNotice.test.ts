import { describe, it, expect } from "vitest";
import { shouldShowLanguageNotice } from "../languageNotice";

const offered = [{ id: "hub:abc", name: "Sardu" }];

describe("shouldShowLanguageNotice", () => {
  it("shows when the hub has packs the user has not taken", () => {
    expect(shouldShowLanguageNotice({ offered, chosen: false, dismissed: false })).toBe(true);
  });

  it("stays away once dismissed", () => {
    expect(shouldShowLanguageNotice({ offered, chosen: false, dismissed: true })).toBe(false);
  });

  it("stays away once the user chose a language", () => {
    expect(shouldShowLanguageNotice({ offered, chosen: true, dismissed: false })).toBe(false);
  });

  it("stays away when the hub offers nothing", () => {
    expect(shouldShowLanguageNotice({ offered: [], chosen: false, dismissed: false })).toBe(false);
  });
});
