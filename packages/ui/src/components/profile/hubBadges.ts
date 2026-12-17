import type { components } from "@wavvon/sdk";
import type { EarnedHubBadge, Hub, MyCertification } from "../../types";

/** The capability a hub advertises when its badges can be hidden from everyone. */
export const BADGES_HIDE_CAP = "badges.hide";
/** The capability a hub advertises when a profile's `badges` are the member's
 *  own catalogue awards, each with its icon and, for a program badge, its key. */
export const BADGES_EARNED_CAP = "badges.earned";

type BadgeSummary = components["schemas"]["BadgeSummary"];
/** Hubs before `badges.hide` send no id, older ones only the label. */
type RawHubBadge = Partial<BadgeSummary> & Pick<BadgeSummary, "label">;

/** `GET /users/{key}/profile` from a hub of any age. */
export type RawHubProfile = Partial<Omit<components["schemas"]["UserProfile"], "badges">> & {
  badges?: ReadonlyArray<RawHubBadge | string>;
};

/** The holder's own profile read of one hub, as the card needs it: the badges
 *  and, on a hub with `badges.hide`, the ids it hides. A hub too old to send
 *  ids or flags yields badges without ids, which nothing can hide. */
export function readHubBadges(
  raw: RawHubProfile["badges"],
  hidesBadges: boolean,
): { badges: EarnedHubBadge[]; hidden_badges: string[] } {
  const badges: EarnedHubBadge[] = (raw ?? []).map((b) =>
    typeof b === "string"
      ? { id: "", label: b }
      : {
          id: b.id ?? "",
          label: b.label,
          hidden: b.hidden === true || undefined,
          icon: b.icon || undefined,
          program_pubkey: b.program_pubkey || undefined,
        },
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

/** Names each program badge after the program that gives it out, from the
 *  hub's `GET /apps`. Asked only when a program badge is there; when the list
 *  cannot be read the badge keeps its key, which `programLabel` shortens. */
export async function withProgramNames<T extends { program_pubkey?: string | null; program_name?: string | null }>(
  badges: T[],
  listApps: () => Promise<ReadonlyArray<{ pubkey: string; name: string }>>,
): Promise<T[]> {
  if (!badges.some((b) => b.program_pubkey)) return badges;
  const apps = await listApps().catch(() => []);
  const names = new Map(apps.map((a) => [a.pubkey, a.name]));
  return badges.map((b) => (b.program_pubkey && names.get(b.program_pubkey) ? { ...b, program_name: names.get(b.program_pubkey) } : b));
}

/** The program a badge is marked with, or null for a hub's own badge. */
export function programLabel(b: { program_pubkey?: string | null; program_name?: string | null }): string | null {
  if (!b.program_pubkey) return null;
  return b.program_name?.trim() || b.program_pubkey.slice(0, 8);
}

/** The hub a portfolio certificate came from, among the account's hubs. */
export function issuingHub(cert: MyCertification, hubs: readonly Hub[]): Hub | undefined {
  const link = cert.payload.issuer_url || cert.hub_url || "";
  return hubs.find((h) => h.hub_id === cert.payload.issuer_pubkey || h.hub_url === link);
}

export function earnedBadgeKey(hubId: string, label: string): string {
  return `${hubId}\n${label}`;
}

/** A catalogue award is both a certificate in the portfolio and a badge in
 *  that hub's profile read (`badges.earned`), with the same label. The card
 *  shows it once, as the hub badge, since only that one the hub can hide. */
export function coveredByHubBadge(cert: MyCertification, hubs: readonly Hub[], earned: ReadonlySet<string>): boolean {
  const hub = issuingHub(cert, hubs);
  return !!hub && !!cert.payload.label && earned.has(earnedBadgeKey(hub.hub_id, cert.payload.label));
}
