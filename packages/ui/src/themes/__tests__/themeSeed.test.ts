import { describe, expect, it } from "vitest";
import type { ThemePackage } from "../theme";
import { buildSeed, variantsOf } from "../themeSeed";

const both = { dark: true, light: true };
const builtins = (s: "dark" | "light") => (s === "dark" ? { "--bg": "#111111" } : { "--bg": "#eeeeee" });
const source: ThemePackage = {
  manifest: {
    format: "wavvon.theme", version: 1, name: "Notte blu", author_pubkey: "ed25519:x", preview: "preview.png",
    colors: { dark: { "--accent": "#5b8def" } }, icons: { mic: "icons/mic.png" }, layout: { density: "compact" },
  },
  files: { "icons/mic.png": new Uint8Array([1]), "preview.png": new Uint8Array([2]), "unused.png": new Uint8Array([3]) },
};

describe("a new theme's starting package", () => {
  it("from a built-in look, the same scheme is empty and the other starts as a copy", () => {
    const seed = buildSeed({ name: "Mio", from: { builtin: "dark" }, variants: both }, builtins);
    expect(seed.manifest.colors).toEqual({ dark: {}, light: { "--bg": "#111111" } });
    expect(seed.manifest.name).toBe("Mio");
  });

  it("only the ticked variants exist", () => {
    const seed = buildSeed({ name: "Mio", from: { builtin: "light" }, variants: { dark: false, light: true } }, builtins);
    expect(seed.manifest.colors).toEqual({ light: {} });
    expect(variantsOf(seed.manifest)).toEqual({ dark: false, light: true });
  });

  it("from a package, ticked variants are copied, a missing one starts empty, and what the package names comes along", () => {
    const seed = buildSeed({ name: "Copia", from: { pkg: source }, variants: both }, builtins);
    expect(seed.manifest.colors).toEqual({ dark: { "--accent": "#5b8def" }, light: {} });
    expect(seed.manifest.icons).toEqual({ mic: "icons/mic.png" });
    expect(seed.manifest.layout).toEqual({ density: "compact" });
    expect(Object.keys(seed.files)).toEqual(["icons/mic.png"]);
  });

  it("does not inherit the author or the preview of the source", () => {
    const seed = buildSeed({ name: "Copia", from: { pkg: source }, variants: both }, builtins);
    expect(seed.manifest.author_pubkey).toBeUndefined();
    expect(seed.manifest.preview).toBeUndefined();
  });

  it("copies are independent of the source", () => {
    const seed = buildSeed({ name: "Copia", from: { pkg: source }, variants: both }, builtins);
    seed.manifest.colors.dark!["--accent"] = "#000000";
    expect(source.manifest.colors.dark!["--accent"]).toBe("#5b8def");
  });
});
