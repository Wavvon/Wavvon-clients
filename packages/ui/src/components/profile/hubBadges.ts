import type { EarnedHubBadge } from "../../types";

/** The capability a hub advertises when its badges can be hidden from everyone. */
export const BADGES_HIDE_CAP = "badges.hide";

/** The holder's own profile read of one hub, as the card needs it: the badges
 *  and, on a hub with `badges.hide`, the ids it hides. A hub too old to send
 *  ids or flags yields badges without ids, which nothing can hide. */
export function readHubBadges(
  raw: ReadonlyArray<{ id?: string; label: string; hidden?: boolean } | string> | undefined,
  hidesBadges: boolean,
): { badges: EarnedHubBadge[]; hidden_badges: string[] } {
  const badges: EarnedHubBadge[] = (raw ?? []).map((b) =>
    typeof b === "string" ? { id: "", label: b } : { id: b.id ?? "", label: b.label, hidden: b.hidden === true || undefined },
  );
  const hidden_badges = hidesBadges ? normalizeIds(badges.filter((b) => b.hidden && b.id).map((b) => b.id)) : [];
  return { badges, hidden_badges };
}

export function normalizeIds(ids: readonly string[]): string[] {
  return [...new Set(ids)].sort();
}

export function sameIds(a: readonly string[], b: readonly string[]): boolean {
  const x = normalizeIds(a);
  const y = normalizeIds(b);
  return x.length === y.length && x.every((id, i) => id === y[i]);
}

export function toggleId(ids: readonly string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((x) => x !== id) : normalizeIds([...ids, id]);
}

/** The shared card's list as one hub holds it: only that hub's own badges.
 *  Badge ids are per hub, so the rest would mean nothing there. */
export function hiddenOnHub(sharedList: readonly string[], hubBadges: readonly EarnedHubBadge[]): string[] {
  const own = new Set(hubBadges.map((b) => b.id).filter(Boolean));
  return normalizeIds(sharedList.filter((id) => own.has(id)));
}
