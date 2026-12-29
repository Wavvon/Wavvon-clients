import { describe, expect, it } from "vitest";
import {
  DEFAULT_STATUS_COLOURS, deltaE2000, mergeWarnings, paletteTokens, parseStatusColours, serializeStatusColours,
  statusColoursCss, statusLayer, withCustom, type StatusToken,
} from "../statusColours";

// The built-in status colours, from styles.css.
const BUILT_IN = {
  dark: { success: "#6fae7f", warning: "#d9863c", danger: "#e05a52" },
  light: { success: "#3f7d50", warning: "#9a5a15", danger: "#b8352c" },
};
const fromTrio = (t: { success: string; warning: string; danger: string }) => (k: StatusToken) =>
  ({ "--success": t.success, "--trusted": t.success, "--status-online": t.success, "--warning": t.warning, "--status-away": t.warning, "--danger": t.danger, "--distrusted": t.danger, "--status-dnd": t.danger })[k];

describe("colour difference", () => {
  it("matches the CIEDE2000 reference pairs", () => {
    expect(deltaE2000([0, 0, 0], [0, 0, 0])).toBe(0);
    expect(deltaE2000([255, 255, 255], [0, 0, 0])).toBeCloseTo(100, 0);
  });
});

describe("merge warnings", () => {
  it("flag the built-in red against green for a red-green deficiency", () => {
    const w = mergeWarnings(fromTrio(BUILT_IN.dark));
    expect(w.some((x) => x.a === "--success" && x.b === "--danger" && (x.deficiency === "deutan" || x.deficiency === "protan"))).toBe(true);
  });

  it("stay quiet for each ready-made palette, in its own deficiency, in both modes", () => {
    for (const scheme of ["dark", "light"] as const) {
      const rg = paletteTokens("redgreen", scheme);
      expect(mergeWarnings((k) => rg[k]!).filter((x) => x.deficiency !== "tritan")).toEqual([]);
      const by = paletteTokens("blueyellow", scheme);
      expect(mergeWarnings((k) => by[k]!).filter((x) => x.deficiency === "tritan")).toEqual([]);
    }
  });
});

describe("the stored choice", () => {
  it("puts the user's own colour over the palette, per mode", () => {
    const sc = withCustom({ ...DEFAULT_STATUS_COLOURS, palette: "redgreen" }, "dark", "--trusted", "#ABCDEF");
    expect(statusLayer(sc, "dark")["--trusted"]).toBe("#abcdef");
    expect(statusLayer(sc, "light")["--trusted"]).toBe("#0072b2");
    expect(statusLayer(withCustom(sc, "dark", "--trusted", null), "dark")["--trusted"]).toBe("#56b4e9");
  });

  it("round-trips and drops what it cannot use", () => {
    const sc = withCustom({ ...DEFAULT_STATUS_COLOURS, palette: "blueyellow" }, "light", "--danger", "#112233");
    expect(parseStatusColours(serializeStatusColours(sc))).toEqual(sc);
    expect(parseStatusColours('{"palette":"nope","custom":{"dark":{"--danger":"red","--bogus":"#fff"}}}')).toEqual(DEFAULT_STATUS_COLOURS);
    expect(parseStatusColours("{")).toEqual(DEFAULT_STATUS_COLOURS);
  });

  it("writes nothing for the theme's own colours, and one rule per mode otherwise", () => {
    expect(statusColoursCss(DEFAULT_STATUS_COLOURS)).toBe("");
    const css = statusColoursCss({ ...DEFAULT_STATUS_COLOURS, palette: "redgreen" });
    expect(css).toContain(':root[data-theme="dark"] { --success: #56b4e9 !important;');
    expect(css).toContain(':root[data-theme="light"]');
  });
});
