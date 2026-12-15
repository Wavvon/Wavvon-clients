import { describe, expect, it } from "vitest";
import { contrastRatio, parseColor } from "../contrast";
import { fixContrast, hoverOf, hsvToRgb, normalizeHex, pressedOf, rgbToHex, rgbToHsv } from "../colorMath";

describe("colour math", () => {
  it("normalises what people type into a hex", () => {
    expect(normalizeHex("5B8DEF")).toBe("#5b8def");
    expect(normalizeHex(" #5bf ")).toBe("#55bbff");
    expect(normalizeHex("#12345")).toBeNull();
    expect(normalizeHex("red")).toBeNull();
  });

  it("round-trips a colour through hue, saturation and value", () => {
    for (const hex of ["#5b8def", "#e8b33c", "#000000", "#ffffff", "#808080"]) {
      expect(rgbToHex(hsvToRgb(rgbToHsv(parseColor(hex)!)))).toBe(hex);
    }
  });

  it("derives hover lighter on dark and darker on light, and pressed darker on both", () => {
    const light = (hex: string) => contrastRatio(hex, "#000000")!;
    expect(light(hoverOf("#e8b33c", "dark")!)).toBeGreaterThan(light("#e8b33c"));
    expect(light(hoverOf("#a9741a", "light")!)).toBeLessThan(light("#a9741a"));
    expect(light(pressedOf("#e8b33c", "dark")!)).toBeLessThan(light("#e8b33c"));
    expect(light(pressedOf("#a9741a", "light")!)).toBeLessThan(light(hoverOf("#a9741a", "light")!));
    expect(hoverOf("not a colour", "dark")).toBeNull();
  });

  it("fixes a low contrast by moving away from the other colour", () => {
    const onDark = fixContrast("#5d6a8f", "#13204a")!;
    expect(onDark.direction).toBe("lighten");
    expect(contrastRatio(onDark.color, "#13204a")!).toBeGreaterThanOrEqual(4.5);
    const onLight = fixContrast("#a9b4d0", "#f6f6f3")!;
    expect(onLight.direction).toBe("darken");
    expect(contrastRatio(onLight.color, "#f6f6f3")!).toBeGreaterThanOrEqual(4.5);
    const both = fixContrast("#26314f", ["#081028", "#1a2a5c"])!;
    expect(contrastRatio(both.color, "#081028")!).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(both.color, "#1a2a5c")!).toBeGreaterThanOrEqual(4.5);
    expect(fixContrast("#26314f", ["nope"])).toBeNull();
  });
});
