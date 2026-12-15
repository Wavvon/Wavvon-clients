import { describe, expect, it } from "vitest";
import { contrastRows, counterpart, radiusPx, shadowLevel, withRadiusPx, withShadow } from "../themeRoles";

const colours: Record<string, string> = {
  "--bg": "#0b1530", "--bg-elevated": "#1a2a5c", "--bg-sunken": "#081028", "--surface-hover": "#272c38",
  "--text": "#e8ecf8", "--text-muted": "#a9b4d0", "--accent": "#5b8def", "--accent-text": "#081028", "--danger": "#e05a52",
};
const resolve = (t: string) => colours[t] ?? "#000000";

describe("contrast rows", () => {
  it("lists every place a role meets another colour, with its ratio", () => {
    const ids = contrastRows("--accent", resolve).map((r) => r.place.id);
    expect(ids).toEqual(["button_text", "mention_on_panel"]);
    const button = contrastRows("--accent", resolve)[0];
    expect(button.ratio).toBeGreaterThan(4.5);
    expect(button.ok).toBe(true);
  });

  it("flags a pair under 4.5 and names the colour a fix moves away from", () => {
    const low = { ...colours, "--accent": "#26314f" };
    const rows = contrastRows("--accent", (t) => low[t] ?? "#000000");
    const mention = rows.find((r) => r.place.id === "mention_on_panel")!;
    expect(mention.ok).toBe(false);
    expect(counterpart(mention.place, "--accent")).toBe("--bg-elevated");
    expect(counterpart(mention.place, "--bg-elevated")).toBe("--accent");
  });

  it("a surface sees the text drawn on it", () => {
    const ids = contrastRows("--bg-elevated", resolve).map((r) => r.place.id);
    expect(ids).toEqual(["text_on_panel", "muted_on_panel", "mention_on_panel", "danger_on_panel"]);
  });

  it("a role no text meets has no rows", () => {
    expect(contrastRows("--border", resolve)).toEqual([]);
  });
});

describe("shadow and corners", () => {
  it("reads and writes the three shadow levels", () => {
    expect(shadowLevel({}, "dark")).toBe("medium");
    expect(shadowLevel(withShadow({}, "none", "dark"), "dark")).toBe("none");
    expect(shadowLevel(withShadow({}, "strong", "light"), "light")).toBe("strong");
    expect(shadowLevel(withShadow({}, "strong", "light"), "dark")).toBeNull();
    expect(withShadow({ "--shadow-md": "none", "--bg": "#000000" }, "medium", "dark")).toEqual({ "--bg": "#000000" });
  });

  it("speaks the corner radius in pixels of the large radius", () => {
    expect(radiusPx({})).toBe(10);
    expect(withRadiusPx({}, 16)["--skin-radius-scale"]).toBe("1.6");
    expect(radiusPx(withRadiusPx({}, 16))).toBe(16);
    expect(withRadiusPx({ "--skin-radius-scale": "1.6" }, 10)).toEqual({});
    expect(radiusPx(withRadiusPx({}, 99))).toBe(20);
  });
});
