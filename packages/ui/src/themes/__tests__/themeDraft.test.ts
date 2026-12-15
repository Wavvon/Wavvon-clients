import { describe, expect, it } from "vitest";
import type { ThemePackage } from "../theme";
import { clearAsset, clearAssets, countChanges, removeBackground, resetRoles, schemeMap, setAsset, setBackgroundImage, setLayoutKey, setName, setRole } from "../themeDraft";
import { hoverOf } from "../colorMath";

const empty = (): ThemePackage => ({ manifest: { format: "wavvon.theme", version: 1, name: "Notte", colors: { dark: {}, light: {} } }, files: {} });
const bytes = (n: number) => new Uint8Array([n]);

describe("theme draft", () => {
  it("setting a role with a hover colour rewrites the hover, and only in that variant", () => {
    const next = setRole(empty(), "dark", "--accent", "#5b8def");
    expect(schemeMap(next, "dark")["--accent"]).toBe("#5b8def");
    expect(schemeMap(next, "dark")["--accent-hover"]).toBe(hoverOf("#5b8def", "dark"));
    expect(schemeMap(next, "light")).toEqual({});
  });

  it("a role without a hover colour touches nothing else", () => {
    expect(schemeMap(setRole(empty(), "dark", "--bg", "#101010"), "dark")).toEqual({ "--bg": "#101010" });
  });

  it("resetting a role drops it and the hover that followed it", () => {
    const set = setRole(setRole(empty(), "dark", "--accent", "#5b8def"), "dark", "--bg", "#101010");
    expect(schemeMap(resetRoles(set, "dark", ["--accent"]), "dark")).toEqual({ "--bg": "#101010" });
    expect(schemeMap(resetRoles(set, "dark", ["--accent", "--bg"]), "dark")).toEqual({});
  });

  it("counts each changed colour once (not its derived hover), the name, assets, layout keys and background settings once", () => {
    const base = empty();
    expect(countChanges(base, base)).toBe(0);
    let d = setRole(base, "dark", "--accent", "#5b8def");
    expect(countChanges(base, d)).toBe(1);
    d = setName(d, "Altro");
    d = setLayoutKey(d, "density", "compact");
    d = setAsset(d, "icons", "mic", "png", bytes(1));
    d = setBackgroundImage(d, "background.png", bytes(2));
    expect(countChanges(base, d)).toBe(1 + 1 + 1 + 1 + 5);
    expect(countChanges(d, d)).toBe(0);
  });

  it("replacing an asset under the same name counts as a change", () => {
    const a = setAsset(empty(), "icons", "mic", "png", bytes(1));
    expect(countChanges(a, setAsset(a, "icons", "mic", "png", bytes(2)))).toBe(1);
  });

  it("sets and clears icons and sounds, taking the file with them", () => {
    const set = setAsset(setAsset(empty(), "icons", "mic", "svg", bytes(1)), "sounds", "mention", "ogg", bytes(2));
    expect(set.manifest.icons).toEqual({ mic: "icons/mic.svg" });
    expect(Object.keys(set.files).sort()).toEqual(["icons/mic.svg", "sounds/mention.ogg"]);
    const noIcon = clearAsset(set, "icons", "mic");
    expect(noIcon.manifest.icons).toBeUndefined();
    expect(Object.keys(noIcon.files)).toEqual(["sounds/mention.ogg"]);
    expect(Object.keys(clearAssets(set, "sounds").files)).toEqual(["icons/mic.svg"]);
  });

  it("removing the background removes its image, and a layout key set back to nothing leaves no block", () => {
    const withBg = setBackgroundImage(empty(), "background.png", bytes(1));
    expect(withBg.manifest.background?.image).toBe("background.png");
    const gone = removeBackground(withBg);
    expect(gone.manifest.background).toBeUndefined();
    expect(gone.files).toEqual({});
    const laid = setLayoutKey(empty(), "tabs", "side");
    expect(setLayoutKey(laid, "tabs", null).manifest.layout).toBeUndefined();
  });
});
