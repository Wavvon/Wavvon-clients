import { DEFAULT_BACKGROUND } from "./background";
import { hoverOf } from "./colorMath";
import type { LayoutKey } from "./layout";
import type { PackageFiles } from "./packageFormat";
import { HOVER_TOKEN } from "./themeRoles";
import type { Scheme, ThemeBackground, ThemeManifest, ThemePackage } from "./theme";

type Pkg = ThemePackage;

export function schemeMap(pkg: Pkg, scheme: Scheme): Record<string, string> {
  return pkg.manifest.colors[scheme] ?? {};
}

function withMap(pkg: Pkg, scheme: Scheme, map: Record<string, string>): Pkg {
  return { ...pkg, manifest: { ...pkg.manifest, colors: { ...pkg.manifest.colors, [scheme]: map } } };
}

export function setMap(pkg: Pkg, scheme: Scheme, map: Record<string, string>): Pkg {
  return withMap(pkg, scheme, map);
}

/** Sets a role; a role with a hover colour takes its hover from the new value. */
export function setRole(pkg: Pkg, scheme: Scheme, role: string, value: string): Pkg {
  const next = { ...schemeMap(pkg, scheme), [role]: value };
  const hover = HOVER_TOKEN[role];
  const derived = hover ? hoverOf(value, scheme) : null;
  if (hover && derived) next[hover] = derived;
  return withMap(pkg, scheme, next);
}

/** Back to the built-in value: the override and the hover that followed it go. */
export function resetRoles(pkg: Pkg, scheme: Scheme, roles: string[]): Pkg {
  const next = { ...schemeMap(pkg, scheme) };
  for (const r of roles) {
    delete next[r];
    const hover = HOVER_TOKEN[r];
    if (hover) delete next[hover];
  }
  return withMap(pkg, scheme, next);
}

export function setName(pkg: Pkg, name: string): Pkg {
  return { ...pkg, manifest: { ...pkg.manifest, name } };
}

function without(files: PackageFiles, ...paths: (string | undefined)[]): PackageFiles {
  const next = { ...files };
  for (const p of paths) if (p) delete next[p];
  return next;
}

function withoutPrefix(files: PackageFiles, prefix: string): PackageFiles {
  return Object.fromEntries(Object.entries(files).filter(([p]) => !p.startsWith(prefix)));
}

export function setBackgroundImage(pkg: Pkg, path: string, bytes: Uint8Array): Pkg {
  const bg = pkg.manifest.background;
  const files = { ...without(pkg.files, bg?.image), [path]: bytes };
  return { ...pkg, manifest: { ...pkg.manifest, background: { ...(bg ?? DEFAULT_BACKGROUND), image: path } }, files };
}

export function setBackgroundField<K extends Exclude<keyof ThemeBackground, "image">>(pkg: Pkg, key: K, value: ThemeBackground[K]): Pkg {
  const bg = pkg.manifest.background;
  if (!bg) return pkg;
  return { ...pkg, manifest: { ...pkg.manifest, background: { ...bg, [key]: value } } };
}

export function removeBackground(pkg: Pkg): Pkg {
  const { background, ...rest } = pkg.manifest;
  return { ...pkg, manifest: rest, files: without(pkg.files, background?.image) };
}

type Asset = "icons" | "sounds";

export function setAsset(pkg: Pkg, kind: Asset, name: string, extension: string, bytes: Uint8Array): Pkg {
  const path = `${kind}/${name}.${extension}`;
  const map = pkg.manifest[kind] ?? {};
  const files = { ...without(pkg.files, map[name]), [path]: bytes };
  return { ...pkg, manifest: { ...pkg.manifest, [kind]: { ...map, [name]: path } }, files };
}

export function clearAsset(pkg: Pkg, kind: Asset, name: string): Pkg {
  const { [kind]: map, ...rest } = pkg.manifest;
  if (!map || !(name in map)) return pkg;
  const { [name]: path, ...others } = map;
  const manifest: ThemeManifest = Object.keys(others).length ? { ...rest, [kind]: others } : rest;
  return { ...pkg, manifest, files: without(pkg.files, path) };
}

export function clearAssets(pkg: Pkg, kind: Asset): Pkg {
  const { [kind]: _drop, ...rest } = pkg.manifest;
  return { ...pkg, manifest: rest, files: withoutPrefix(pkg.files, `${kind}/`) };
}

export function setLayoutKey(pkg: Pkg, key: LayoutKey, value: string | null): Pkg {
  const layout = { ...pkg.manifest.layout };
  if (value === null) delete layout[key];
  else layout[key] = value;
  const { layout: _drop, ...rest } = pkg.manifest;
  return { ...pkg, manifest: Object.keys(layout).length ? { ...rest, layout } : rest };
}

const DERIVED = new Set(Object.values(HOVER_TOKEN));

function diffKeys(a: Record<string, unknown> | undefined, b: Record<string, unknown> | undefined, skip?: Set<string>): number {
  const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
  let n = 0;
  for (const k of keys) if (!skip?.has(k) && JSON.stringify(a?.[k]) !== JSON.stringify(b?.[k])) n++;
  return n;
}

function assetDiff(a: Record<string, string> | undefined, b: Record<string, string> | undefined, fa: PackageFiles, fb: PackageFiles): number {
  const names = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
  let n = 0;
  for (const k of names) {
    if (a?.[k] !== b?.[k] || (a?.[k] && fa[a[k]] !== fb[b![k]])) n++;
  }
  return n;
}

/** How many separate edits `draft` holds over `base`: one per changed colour, name, asset, layout key or background setting. */
export function countChanges(base: Pkg, draft: Pkg): number {
  const a = base.manifest;
  const b = draft.manifest;
  let n = a.name !== b.name ? 1 : 0;
  n += diffKeys(a.colors.dark, b.colors.dark, DERIVED) + diffKeys(a.colors.light, b.colors.light, DERIVED);
  n += assetDiff(a.icons, b.icons, base.files, draft.files) + assetDiff(a.sounds, b.sounds, base.files, draft.files);
  n += diffKeys(a.layout, b.layout);
  const [ba, bb] = [a.background, b.background];
  n += diffKeys(ba as Record<string, unknown> | undefined, bb as Record<string, unknown> | undefined);
  if (ba && bb && ba.image === bb.image && base.files[ba.image] !== draft.files[bb.image]) n++;
  return n;
}
