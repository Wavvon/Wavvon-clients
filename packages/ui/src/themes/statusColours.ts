import type { Scheme } from "./theme";
import { normalizeHex, type Rgb } from "./colorMath";

// Status colours as a layer over any theme (themes.md, "Status colours and
// colour vision"): a colour-vision palette, then the user's own colours, on
// top of the built-in and theme tokens. Synced in the prefs blob, since a
// colour-blind user is colour-blind on every device.

export const STATUS_TOKENS = [
  "--success",
  "--warning",
  "--danger",
  "--status-online",
  "--status-away",
  "--status-dnd",
  "--trusted",
  "--distrusted",
] as const;
export type StatusToken = (typeof STATUS_TOKENS)[number];

export const PALETTES = ["theme", "redgreen", "blueyellow"] as const;
export type Palette = (typeof PALETTES)[number];

export interface StatusColours {
  palette: Palette;
  custom: Record<Scheme, Partial<Record<StatusToken, string>>>;
}

export const DEFAULT_STATUS_COLOURS: StatusColours = { palette: "theme", custom: { dark: {}, light: {} } };

type Trio = { good: string; warn: string; bad: string };

// Okabe–Ito hues, lightened or darkened per mode to keep text contrast.
// Red–green: blue against orange. Blue–yellow: teal against red-pink.
const PALETTE_TRIOS: Record<Exclude<Palette, "theme">, Record<Scheme, Trio>> = {
  redgreen: {
    dark: { good: "#56b4e9", warn: "#f0e442", bad: "#e69f00" },
    light: { good: "#0072b2", warn: "#8a6d00", bad: "#c25400" },
  },
  blueyellow: {
    dark: { good: "#3cc8b4", warn: "#f0a0c8", bad: "#ff5a5a" },
    light: { good: "#00806e", warn: "#a33a76", bad: "#c8102e" },
  },
};

function trioTokens(t: Trio): Record<StatusToken, string> {
  return {
    "--success": t.good,
    "--warning": t.warn,
    "--danger": t.bad,
    "--status-online": t.good,
    "--status-away": t.warn,
    "--status-dnd": t.bad,
    "--trusted": t.good,
    "--distrusted": t.bad,
  };
}

/** What a palette sets in one mode; nothing for "theme". */
export function paletteTokens(palette: Palette, scheme: Scheme): Partial<Record<StatusToken, string>> {
  return palette === "theme" ? {} : trioTokens(PALETTE_TRIOS[palette][scheme]);
}

/** The layer for one mode: the palette, then the user's own colours over it. */
export function statusLayer(sc: StatusColours, scheme: Scheme): Partial<Record<StatusToken, string>> {
  return { ...paletteTokens(sc.palette, scheme), ...sc.custom[scheme] };
}

function cleanCustom(raw: unknown): Partial<Record<StatusToken, string>> {
  const out: Partial<Record<StatusToken, string>> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const token of STATUS_TOKENS) {
    const hex = normalizeHex(String((raw as Record<string, unknown>)[token] ?? ""));
    if (hex) out[token] = hex;
  }
  return out;
}

/** Tolerant: an unknown palette is the theme's colours, a bad colour is dropped. */
export function parseStatusColours(raw: string | null | undefined): StatusColours {
  if (!raw) return DEFAULT_STATUS_COLOURS;
  let p: Partial<{ palette: unknown; custom: Partial<Record<Scheme, unknown>> }>;
  try {
    p = JSON.parse(raw);
  } catch {
    return DEFAULT_STATUS_COLOURS;
  }
  if (!p || typeof p !== "object") return DEFAULT_STATUS_COLOURS;
  const palette = PALETTES.includes(p.palette as Palette) ? (p.palette as Palette) : "theme";
  return { palette, custom: { dark: cleanCustom(p.custom?.dark), light: cleanCustom(p.custom?.light) } };
}

export function serializeStatusColours(sc: StatusColours): string {
  return JSON.stringify(sc);
}

/** One token set or cleared in one mode. */
export function withCustom(sc: StatusColours, scheme: Scheme, token: StatusToken, hex: string | null): StatusColours {
  const next = { ...sc.custom[scheme] };
  const clean = hex ? normalizeHex(hex) : null;
  if (clean) next[token] = clean;
  else delete next[token];
  return { ...sc, custom: { ...sc.custom, [scheme]: next } };
}

/**
 * The stylesheet for the layer. `!important` so it wins over a theme's
 * inline tokens on <html> without the two having to know about each other:
 * applying a theme clears and rewrites its own tokens, and would wipe a layer
 * written the same way.
 */
export function statusColoursCss(sc: StatusColours): string {
  return (["dark", "light"] as const)
    .map((scheme) => {
      const layer = statusLayer(sc, scheme);
      const decls = Object.entries(layer).map(([k, v]) => `${k}: ${v} !important;`);
      // The danger wash and hover are fixed colours in the built-in themes;
      // a recoloured danger takes them along, or a button would hover red.
      const danger = layer["--danger"];
      if (danger) {
        decls.push(`--danger-bg: color-mix(in srgb, ${danger} ${scheme === "dark" ? 12 : 10}%, transparent) !important;`);
        decls.push(`--danger-hover: color-mix(in srgb, ${danger} 85%, ${scheme === "dark" ? "white" : "black"}) !important;`);
      }
      return decls.length ? `:root[data-theme="${scheme}"] { ${decls.join(" ")} }` : "";
    })
    .filter(Boolean)
    .join("\n");
}

const STYLE_ID = "wavvon-status-colours";

export function applyStatusColours(sc: StatusColours): void {
  if (typeof document === "undefined") return;
  let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement("style");
    el.id = STYLE_ID;
    document.head.appendChild(el);
  }
  el.textContent = statusColoursCss(sc);
}

// ---------------------------------------------------------------------------
// Distinguishability: would a colour-vision deficiency merge two states?

export type Deficiency = "protan" | "deutan" | "tritan";
export const DEFICIENCIES: Deficiency[] = ["protan", "deutan", "tritan"];

// Machado, Oliveira & Fernandes (2009), severity 1.0, on linear RGB.
const MACHADO: Record<Deficiency, number[]> = {
  protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};

const toLinear = (c: number) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const toSrgb = (l: number) => {
  const c = Math.min(1, Math.max(0, l));
  return Math.round((c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055) * 255);
};

function hexToRgb(hex: string): Rgb | null {
  const h = normalizeHex(hex);
  if (!h) return null;
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function simulate(rgb: Rgb, kind: Deficiency): Rgb {
  const m = MACHADO[kind];
  const [r, g, b] = rgb.map(toLinear);
  return [
    toSrgb(m[0] * r + m[1] * g + m[2] * b),
    toSrgb(m[3] * r + m[4] * g + m[5] * b),
    toSrgb(m[6] * r + m[7] * g + m[8] * b),
  ];
}

function toLab(rgb: Rgb): [number, number, number] {
  const [r, g, b] = rgb.map(toLinear);
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** CIEDE2000 colour difference. */
export function deltaE2000(a: Rgb, b: Rgb): number {
  const [L1, a1, b1] = toLab(a);
  const [L2, a2, b2] = toLab(b);
  const rad = Math.PI / 180;
  const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2);
  const Cm = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7)));
  const a1p = (1 + G) * a1, a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1), C2p = Math.hypot(a2p, b2);
  const hp = (bb: number, ap: number) => { if (bb === 0 && ap === 0) return 0; const h = Math.atan2(bb, ap) / rad; return h < 0 ? h + 360 : h; };
  const h1p = hp(b1, a1p), h2p = hp(b2, a2p);
  const dLp = L2 - L1, dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp / 2) * rad);
  const Lpm = (L1 + L2) / 2, Cpm = (C1p + C2p) / 2;
  let hpm = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) > 180) hpm += h1p + h2p < 360 ? 360 : -360;
    hpm /= 2;
  }
  const T = 1 - 0.17 * Math.cos((hpm - 30) * rad) + 0.24 * Math.cos(2 * hpm * rad) + 0.32 * Math.cos((3 * hpm + 6) * rad) - 0.2 * Math.cos((4 * hpm - 63) * rad);
  const dTheta = 30 * Math.exp(-(((hpm - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(Cpm ** 7 / (Cpm ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lpm - 50) ** 2) / Math.sqrt(20 + (Lpm - 50) ** 2);
  const Sc = 1 + 0.045 * Cpm, Sh = 1 + 0.015 * Cpm * T;
  const Rt = -Math.sin(2 * dTheta * rad) * Rc;
  return Math.sqrt((dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh));
}

/** The pairs that must stay apart, and the smallest distance allowed under a simulated deficiency. */
export const STATUS_PAIRS: [StatusToken, StatusToken][] = [
  ["--success", "--danger"],
  ["--trusted", "--distrusted"],
  ["--status-online", "--status-dnd"],
  ["--status-online", "--status-away"],
];
export const MIN_DELTA_E = 15;

export interface MergeWarning {
  a: StatusToken;
  b: StatusToken;
  deficiency: Deficiency;
}

/** Pairs a deficiency would merge, given the colour each token resolves to. */
export function mergeWarnings(resolve: (token: StatusToken) => string): MergeWarning[] {
  const out: MergeWarning[] = [];
  for (const [a, b] of STATUS_PAIRS) {
    const ra = hexToRgb(resolve(a)), rb = hexToRgb(resolve(b));
    if (!ra || !rb) continue;
    for (const d of DEFICIENCIES) {
      if (deltaE2000(simulate(ra, d), simulate(rb, d)) < MIN_DELTA_E) out.push({ a, b, deficiency: d });
    }
  }
  return out;
}
