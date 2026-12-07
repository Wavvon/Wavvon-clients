import type { CSSProperties } from "react";
import { PANEL_TOKENS, translucent } from "./background";
import { readBaseToken, type Scheme, type ThemePackage } from "./theme";
import { schemeMap } from "./themeDraft";
import { ALL_TOKEN_NAMES } from "./themeTokens";
import { RADIUS_TOKEN } from "./themeRoles";

/** Declared on the root but not themable: the preview has to carry them too, or it would take the editor's own. */
const EXTRA_TOKENS = ["--border-strong", "--accent-wash", "--accent-dim"];

const cache = new Map<Scheme, Record<string, string>>();

/** The built-in value of every token for a scheme, read once from the stylesheet. */
export function baseTokens(scheme: Scheme): Record<string, string> {
  let tokens = cache.get(scheme);
  if (!tokens) {
    tokens = {};
    for (const name of [...ALL_TOKEN_NAMES, ...EXTRA_TOKENS]) {
      const v = readBaseToken(name, scheme);
      if (v) tokens[name] = v;
    }
    cache.set(scheme, tokens);
  }
  return tokens;
}

export function resolveToken(pkg: ThemePackage, scheme: Scheme, token: string, base = baseTokens(scheme)): string {
  return schemeMap(pkg, scheme)[token] ?? base[token] ?? "";
}

const RADII: Record<string, number> = { "--r-sm": 3, "--r-md": 6, "--r-lg": 10, "--r-xl": 14 };

/** Every variable the stage needs, scoped to it: the theme over the built-in scheme, the corner scale spelled out, the panels translucent over a background. */
export function previewVars(pkg: ThemePackage, scheme: Scheme): CSSProperties {
  const base = baseTokens(scheme);
  const vars: Record<string, string> = { ...base, ...schemeMap(pkg, scheme) };
  const bg = pkg.manifest.background;
  if (bg) {
    for (const t of PANEL_TOKENS) {
      const c = translucent(vars[t] ?? "", bg.panel_opacity);
      if (c) vars[t] = c;
    }
  }
  const scale = parseFloat(vars[RADIUS_TOKEN] ?? "1") || 1;
  vars[RADIUS_TOKEN] = String(scale);
  for (const [name, px] of Object.entries(RADII)) vars[name] = `calc(${px}px * ${scale})`;
  return vars as CSSProperties;
}
