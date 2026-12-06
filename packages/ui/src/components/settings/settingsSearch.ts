import type { SettingsMenuGroup } from "./SettingsShell";

const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export interface SettingsSearchHit<TId extends string> {
  id: TId;
  label: string;
  groupLabel: string;
  /** Set when the page cannot be opened: the hit is listed, marked, and not followed. */
  disabled?: string;
}

/** Menu entries whose name or keywords contain every word of the query,
 *  across all groups, name matches first. Accents and case do not matter. */
export function searchSettings<TId extends string>(
  groups: SettingsMenuGroup<TId>[],
  query: string,
  limit = 8,
): SettingsSearchHit<TId>[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const scored: { hit: SettingsSearchHit<TId>; rank: number }[] = [];
  for (const g of groups) {
    for (const item of g.items) {
      const label = fold(item.label);
      const haystack = [label, ...(item.keywords ?? []).map(fold)].join(" ");
      if (!words.every((w) => haystack.includes(w))) continue;
      scored.push({
        hit: { id: item.id, label: item.label, groupLabel: g.label, ...(item.disabled !== undefined && { disabled: item.disabled }) },
        rank: words.every((w) => label.includes(w)) ? 0 : 1,
      });
    }
  }
  return scored.sort((a, b) => a.rank - b.rank).slice(0, limit).map((x) => x.hit);
}
