import { TRANSLATABLE_KEYS } from './packs';

/** The first release whose catalogue carried each key (key-history.json,
 *  written by gen-key-history.mjs). A key in no release is unreleased. */
export interface KeyHistory {
  versions: string[];
  added: Record<string, string[]>;
}

export async function loadKeyHistory(): Promise<KeyHistory> {
  return (await import('./key-history.json')).default as KeyHistory;
}

function parts(version: string): number[] | null {
  const m = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(version.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)] : null;
}

function atMost(a: number[], b: number[]): boolean {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return true;
}

/** The translatable keys added after `version` (a pack's `client_version`):
 *  those no release up to it carried. Null when the version is not one. */
export function keysAddedSince(history: KeyHistory, version: string): Set<string> | null {
  const target = parts(version);
  if (!target) return null;
  const known = new Set<string>();
  for (const v of history.versions) {
    const p = parts(v);
    if (p && atMost(p, target)) history.added[v]?.forEach((k) => known.add(k));
  }
  return new Set(TRANSLATABLE_KEYS.filter((k) => !known.has(k)));
}

/** "0.10.0" as "0.10", the way the filter names it. */
export function releaseLabel(version: string): string {
  const p = parts(version);
  return p ? `${p[0]}.${p[1]}` : version;
}
