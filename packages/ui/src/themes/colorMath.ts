import { contrastRatio, parseColor, WCAG_AA } from "./contrast";
import type { Scheme } from "./theme";

export type Rgb = [number, number, number];
export type Hsv = { h: number; s: number; v: number };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const byte = (n: number) => clamp(Math.round(n), 0, 255);

export function rgbToHex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((n) => byte(n).toString(16).padStart(2, "0")).join("")}`;
}

/** "5b8def", "#5B8DEF" and "#5bf" all become "#5b8def"; anything else is null. */
export function normalizeHex(raw: string): string | null {
  const m = raw.trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return `#${h.toLowerCase()}`;
}

/** h in degrees (0 to 360), s and v in 0 to 1. */
export function rgbToHsv([r, g, b]: Rgb): Hsv {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B);
  const d = max - Math.min(R, G, B);
  let h = 0;
  if (d !== 0) {
    if (max === R) h = ((G - B) / d) % 6;
    else if (max === G) h = (B - R) / d + 2;
    else h = (R - G) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

export function hsvToRgb({ h, s, v }: Hsv): Rgb {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [byte((r + m) * 255), byte((g + m) * 255), byte((b + m) * 255)];
}

function rgbToHsl([r, g, b]: Rgb): [number, number, number] {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = rgbToHsv([r, g, b]).h;
  return [h, s, l];
}

function hslToRgb([h, s, l]: [number, number, number]): Rgb {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [byte((r + m) * 255), byte((g + m) * 255), byte((b + m) * 255)];
}

export function mix(a: Rgb, b: Rgb, amount: number): Rgb {
  return [a[0] + (b[0] - a[0]) * amount, a[1] + (b[1] - a[1]) * amount, a[2] + (b[2] - a[2]) * amount].map(byte) as Rgb;
}

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];



/** The hover colour of a role: lighter on dark, darker on light, as the built-in themes do. */
export function hoverOf(color: string, scheme: Scheme): string | null {
  const rgb = parseColor(color);
  if (!rgb) return null;
  return rgbToHex(scheme === "dark" ? mix(rgb, WHITE, 0.12) : mix(rgb, BLACK, 0.16));
}

/** The pressed colour of a role. It is not a token: the client computes the same mix from the role. */
export function pressedOf(color: string, scheme: Scheme): string | null {
  const rgb = parseColor(color);
  if (!rgb) return null;
  return rgbToHex(mix(rgb, BLACK, scheme === "dark" ? 0.12 : 0.3));
}

export type FixDirection = "lighten" | "darken";

/** Moves `color` away from `against` in lightness until every pair reaches AA, or as far as it goes. The first colour decides the direction. */
export function fixContrast(color: string, against: string | string[], min = WCAG_AA): { color: string; direction: FixDirection } | null {
  const rgb = parseColor(color);
  const others = (Array.isArray(against) ? against : [against]).filter((c) => parseColor(c));
  const other = others[0] ? parseColor(others[0]) : null;
  if (!rgb || !other) return null;
  const luminance = (c: Rgb) => {
    const lin = (n: number) => { const s = n / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  };
  const direction: FixDirection = luminance(rgb) >= luminance(other) ? "lighten" : "darken";
  const [h, s, l0] = rgbToHsl(rgb);
  let best = rgbToHex(rgb);
  for (let step = 0; step <= 100; step++) {
    const l = direction === "lighten" ? Math.min(1, l0 + step / 100) : Math.max(0, l0 - step / 100);
    best = rgbToHex(hslToRgb([h, s, l]));
    if (others.every((o) => (contrastRatio(best, o) ?? 0) >= min)) break;
  }
  return { color: best, direction };
}
