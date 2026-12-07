import type { PackageFiles } from "./packageFormat";
import type { Scheme, ThemeManifest, ThemePackage } from "./theme";

export type SeedSource = { builtin: Scheme } | { pkg: ThemePackage };

export interface SeedRequest {
  name: string;
  from: SeedSource;
  variants: Record<Scheme, boolean>;
}

const SCHEMES: Scheme[] = ["dark", "light"];

function referenced(manifest: ThemeManifest): string[] {
  return [...Object.values(manifest.icons ?? {}), ...Object.values(manifest.sounds ?? {}), ...(manifest.background ? [manifest.background.image] : [])];
}

/**
 * The package a "Nuovo tema" opens the editor on. From a built-in look a variant of the
 * same scheme is empty (it is the built-in), the other scheme starts as a copy of it;
 * from a package each ticked variant is copied, or empty where the source had none.
 * `builtinTokens` reads the built-in values of a scheme.
 */
export function buildSeed(req: SeedRequest, builtinTokens: (scheme: Scheme) => Record<string, string>): ThemePackage {
  const name = req.name.trim().slice(0, 48);
  const colors: ThemeManifest["colors"] = {};
  for (const s of SCHEMES) {
    if (!req.variants[s]) continue;
    if ("builtin" in req.from) colors[s] = s === req.from.builtin ? {} : { ...builtinTokens(req.from.builtin) };
    else colors[s] = { ...(req.from.pkg.manifest.colors[s] ?? {}) };
  }
  const manifest: ThemeManifest = { format: "wavvon.theme", version: 1, name, colors };
  if (!("pkg" in req.from)) return { manifest, files: {} };
  const src = req.from.pkg.manifest;
  if (src.icons) manifest.icons = { ...src.icons };
  if (src.sounds) manifest.sounds = { ...src.sounds };
  if (src.background) manifest.background = { ...src.background };
  if (src.layout) manifest.layout = { ...src.layout };
  const files: PackageFiles = {};
  for (const p of referenced(manifest)) if (req.from.pkg.files[p]) files[p] = req.from.pkg.files[p];
  return { manifest, files };
}

export function variantsOf(manifest: ThemeManifest): Record<Scheme, boolean> {
  return { dark: !!manifest.colors.dark, light: !!manifest.colors.light };
}
