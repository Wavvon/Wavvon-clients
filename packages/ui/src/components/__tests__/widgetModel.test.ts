import { describe, expect, it } from "vitest";
import { changeCount, clampInt, copyName, dropPart, forHub, matchesQuery, movePart, newWidgetInput, previewDocument, toInput, widgetEmbedCode } from "../admin/widgets/widgetModel";
import type { SavedWidget } from "../admin/widgets/widgetModel";

const saved: SavedWidget = { ...newWidgetInput("Site"), id: "w7Kq2", width: 320, height: 400, created_at: 1, updated_at: 2 };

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
    const draft = { ...toInput(saved), theme: "dark" as const, density: "roomy" as const };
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
    expect(Object.keys(toInput(saved)).sort()).toEqual([
      "accent", "align", "avatars", "button_label", "button_place", "density", "height", "invite_code", "max_names",
      "mode", "more_label", "name", "note", "online_label", "order", "show_banner", "theme", "voice_rooms", "width",
    ]);
  });

  it("drops what an older hub sends and fills in what it never had", () => {
    const old = { ...saved, lang: "it" } as SavedWidget & { lang: string };
    for (const k of ["order", "align", "button_place", "density", "note", "online_label", "more_label"] as const) delete (old as Partial<SavedWidget>)[k];
    const input = toInput(old);
    expect("lang" in input).toBe(false);
    expect(input.order).toEqual(["header", "who", "button"]);
    expect(input.density).toBe("normal");
    expect(input.note).toBeNull();
  });
});

describe("forHub", () => {
  it("leaves the labels, layout and note out for a hub without hub.widgets.layout", () => {
    const input = toInput(saved);
    expect(forHub(input, true)).toBe(input);
    const old = forHub(input, false);
    expect(Object.keys(old)).not.toContain("order");
    expect(Object.keys(old)).not.toContain("note");
    expect(Object.keys(old)).not.toContain("online_label");
    expect(old.name).toBe("Site");
  });
});

describe("reordering", () => {
  it("moves a part one place and stops at the ends", () => {
    expect(movePart(["header", "who", "button"], "button", -1)).toEqual(["header", "button", "who"]);
    expect(movePart(["header", "who", "button"], "header", -1)).toEqual(["header", "who", "button"]);
    expect(movePart(["header", "who", "button"], "button", 1)).toEqual(["header", "who", "button"]);
  });

  it("puts a dropped part where the target was", () => {
    expect(dropPart(["header", "who", "button"], "button", "header")).toEqual(["button", "header", "who"]);
    expect(dropPart(["header", "who", "button"], "header", "button")).toEqual(["who", "button", "header"]);
    expect(dropPart(["header", "who", "button"], "who", "who")).toEqual(["header", "who", "button"]);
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

  it("matches names and notes case-insensitively and everything on an empty query", () => {
    expect(matchesQuery({ name: "Siti Italiani", note: null }, "ITAL")).toBe(true);
    expect(matchesQuery({ name: "Blog", note: null }, "ital")).toBe(false);
    expect(matchesQuery({ name: "Blog", note: "For the Italian forum" }, "ital")).toBe(true);
    expect(matchesQuery({ name: "Blog", note: null }, "  ")).toBe(true);
  });

  it("clamps a number into range and keeps the old value for nonsense", () => {
    expect(clampInt("50", 160, 1200, 320)).toBe(160);
    expect(clampInt("5000", 160, 1200, 320)).toBe(1200);
    expect(clampInt("", 160, 1200, 320)).toBe(320);
    expect(clampInt("abc", 160, 1200, 320)).toBe(320);
  });
});
