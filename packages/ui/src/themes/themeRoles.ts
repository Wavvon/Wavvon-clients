import { contrastRatio, WCAG_AA } from "./contrast";
import { THEME_TOKENS } from "./themeTokens";

/** The colour tokens a theme can set, in the order the popovers list them. */
export const COLOR_ROLES: string[] = THEME_TOKENS.flatMap((g) => g.tokens.filter((t) => t.type === "color" || t.type === "color-alpha").map((t) => t.name));

/** Roles whose hover colour follows from them: setting the role rewrites the hover token. */
export const HOVER_TOKEN: Record<string, string> = {
  "--accent": "--accent-hover",
  "--danger": "--danger-hover",
  "--info": "--info-hover",
};

export interface ContrastPlace {
  id: string;
  fg: string;
  bg: string;
}

/** Where a text colour meets the surface it is drawn on. Faint text is left out on purpose: it is decoration. */
export const CONTRAST_PLACES: ContrastPlace[] = [
  { id: "text_on_bg", fg: "--text", bg: "--bg" },
  { id: "text_on_panel", fg: "--text", bg: "--bg-elevated" },
  { id: "text_on_sunken", fg: "--text", bg: "--bg-sunken" },
  { id: "text_on_hover", fg: "--text", bg: "--surface-hover" },
  { id: "muted_on_bg", fg: "--text-muted", bg: "--bg" },
  { id: "muted_on_panel", fg: "--text-muted", bg: "--bg-elevated" },
  { id: "button_text", fg: "--accent-text", bg: "--accent" },
  { id: "mention_on_panel", fg: "--accent", bg: "--bg-elevated" },
  { id: "danger_on_panel", fg: "--danger", bg: "--bg-elevated" },
];

export interface ContrastRow {
  place: ContrastPlace;
  ratio: number | null;
  ok: boolean;
}

/** The contrast of `role` in every place it takes part in, against the other colour of the pair. */
export function contrastRows(role: string, resolve: (token: string) => string): ContrastRow[] {
  return CONTRAST_PLACES.filter((p) => p.fg === role || p.bg === role).map((place) => {
    const ratio = contrastRatio(resolve(place.fg), resolve(place.bg));
    return { place, ratio, ok: ratio === null || ratio >= WCAG_AA };
  });
}

/** The other colour of a pair, which a fix moves away from. */
export function counterpart(place: ContrastPlace, role: string): string {
  return place.fg === role ? place.bg : place.fg;
}

export type ShadowLevel = "none" | "medium" | "strong";

const SHADOW_TOKENS = ["--shadow-sm", "--shadow-md", "--shadow-lg"] as const;

const STRONG: Record<"dark" | "light", Record<(typeof SHADOW_TOKENS)[number], string>> = {
  dark: {
    "--shadow-sm": "0 2px 4px rgba(0, 0, 0, 0.55)",
    "--shadow-md": "0 12px 32px rgba(0, 0, 0, 0.7)",
    "--shadow-lg": "0 32px 80px rgba(0, 0, 0, 0.8)",
  },
  light: {
    "--shadow-sm": "0 2px 4px rgba(40, 36, 28, 0.2)",
    "--shadow-md": "0 12px 32px rgba(40, 36, 28, 0.28)",
    "--shadow-lg": "0 32px 80px rgba(40, 36, 28, 0.34)",
  },
};

/** Returns the new token map with the shadows at `level`. "medium" is the built-in look, so it clears the overrides. */
export function withShadow(map: Record<string, string>, level: ShadowLevel, scheme: "dark" | "light"): Record<string, string> {
  const next = { ...map };
  for (const t of SHADOW_TOKENS) {
    if (level === "none") next[t] = "none";
    else if (level === "strong") next[t] = STRONG[scheme][t];
    else delete next[t];
  }
  return next;
}

export function shadowLevel(map: Record<string, string>, scheme: "dark" | "light"): ShadowLevel | null {
  if (SHADOW_TOKENS.every((t) => map[t] === undefined)) return "medium";
  if (SHADOW_TOKENS.every((t) => map[t] === "none")) return "none";
  if (SHADOW_TOKENS.every((t) => map[t] === STRONG[scheme][t])) return "strong";
  return null;
}

export const RADIUS_TOKEN = "--skin-radius-scale";
/** The slider speaks in pixels of the large corner radius (10 px at scale 1). */
export const RADIUS_BASE_PX = 10;
export const RADIUS_MIN_PX = 5;
export const RADIUS_MAX_PX = 20;

export function radiusPx(map: Record<string, string>): number {
  const scale = parseFloat(map[RADIUS_TOKEN] ?? "1");
  return Math.round(RADIUS_BASE_PX * (Number.isFinite(scale) ? scale : 1));
}

export function withRadiusPx(map: Record<string, string>, px: number): Record<string, string> {
  const next = { ...map };
  const clamped = Math.min(RADIUS_MAX_PX, Math.max(RADIUS_MIN_PX, Math.round(px)));
  if (clamped === RADIUS_BASE_PX) delete next[RADIUS_TOKEN];
  else next[RADIUS_TOKEN] = String(clamped / RADIUS_BASE_PX);
  return next;
}
