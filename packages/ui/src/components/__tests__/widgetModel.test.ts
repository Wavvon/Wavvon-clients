import { describe, expect, it } from "vitest";
import { changeCount, clampInt, copyName, matchesQuery, newWidgetInput, previewDocument, toInput, widgetEmbedCode } from "../admin/widgets/widgetModel";
import type { SavedWidget } from "../admin/widgets/widgetModel";

const saved: SavedWidget = { ...newWidgetInput("Site", "it"), id: "w7Kq2", width: 320, height: 400, created_at: 1, updated_at: 2 };

describe("widgetEmbedCode", () => {
  it("frames the saved widget's page at its saved size, whatever the trailing slash", () => {
    expect(widgetEmbedCode("https://hub.example/", saved)).toBe(
      '<iframe src="https://hub.example/widget/w7Kq2" width="320" height="400" style="border:0"></iframe>',
    );
    expect(widgetEmbedCode("https://hub.example/hub/x", saved)).toContain('src="https://hub.example/hub/x/widget/w7Kq2"');
  });
});

describe("changeCount", () => {
  it("counts the fields that differ from the saved widget", () => {
    const draft = { ...toInput(saved), theme: "dark" as const, lang: "de" as const };
    expect(changeCount(draft, saved)).toBe(2);
    expect(changeCount(toInput(saved), saved)).toBe(0);
  });

  it("compares voice rooms by content", () => {
    const base = { ...toInput(saved), voice_rooms: ["a", "b"] };
    expect(changeCount({ ...base, voice_rooms: ["a", "b"] }, base)).toBe(0);
    expect(changeCount({ ...base, voice_rooms: ["a"] }, base)).toBe(1);
    expect(changeCount({ ...base, voice_rooms: null }, base)).toBe(1);
  });
});

describe("toInput", () => {
  it("sends only the fields the hub accepts", () => {
    expect(Object.keys(toInput(saved)).sort()).toEqual(
      ["accent", "avatars", "button_label", "height", "invite_code", "lang", "max_names", "mode", "name", "show_banner", "theme", "voice_rooms", "width"],
    );
  });
});

describe("previewDocument", () => {
  it("points the banner at the hub, since a srcdoc page has no hub to resolve /hub/landing-image against", () => {
    const html = '<div class=b><img src="/hub/landing-image" alt=""></div>';
    expect(previewDocument(html, "https://hub.example/")).toContain('src="https://hub.example/hub/landing-image"');
  });
});

describe("helpers", () => {
  it("keeps a duplicate's name within 64 characters", () => {
    expect(copyName("Site", "(copy)")).toBe("Site (copy)");
    expect(copyName("x".repeat(64), "(copy)").length).toBeLessThanOrEqual(64);
  });

  it("matches names case-insensitively and everything on an empty query", () => {
    expect(matchesQuery({ name: "Siti Italiani" }, "ITAL")).toBe(true);
    expect(matchesQuery({ name: "Blog" }, "ital")).toBe(false);
    expect(matchesQuery({ name: "Blog" }, "  ")).toBe(true);
  });

  it("clamps a number into range and keeps the old value for nonsense", () => {
    expect(clampInt("50", 160, 1200, 320)).toBe(160);
    expect(clampInt("5000", 160, 1200, 320)).toBe(1200);
    expect(clampInt("", 160, 1200, 320)).toBe(320);
    expect(clampInt("abc", 160, 1200, 320)).toBe(320);
  });
});
