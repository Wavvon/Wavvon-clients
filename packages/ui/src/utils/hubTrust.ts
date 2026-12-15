// The viewer's two lists of hubs: the ones they trust and the ones they
// distrust (decisions.md, "A profile says which hubs its badges come from, and
// you mark hubs trusted or distrusted"). A badge on a profile card is marked
// by the hub that signed it.
//
// **Rendering only.** Neither list hides anyone, blocks anyone, or clears a
// hub's entry bar: that is the admin's `cert_trusted_issuers`, and letting a
// viewer's preference clear an admin's bar would be the pass factory
// hub-certifications.md §11 refuses.
//
// Keyed by the hub's key, never by its name, which is self-declared and can
// change or be copied. The lists ride in the synced prefs blob: whom you trust
// is a choice about yourself, so it follows the identity across devices. They
// are never sent to a hub and never shown to anyone else.

export interface HubMark {
  /** Hex Ed25519 public key of the hub. */
  pubkey: string;
  /** The viewer's own name for it. */
  label?: string;
}

export interface HubTrust {
  trusted: HubMark[];
  distrusted: HubMark[];
}

export type HubStanding = "trusted" | "distrusted";

export const EMPTY_HUB_TRUST: HubTrust = { trusted: [], distrusted: [] };

/** What a profile card needs to mark badges and to change a hub's standing. */
export interface HubTrustControl {
  trust: HubTrust;
  /** Puts a hub on one list (taking it off the other), or on neither with null. */
  mark: (hub: HubMark, standing: HubStanding | null) => void;
}

/**
 * A hub pubkey, or null when it is not one: 64 hex characters, lowercased.
 * Checked rather than assumed because the add form takes a paste, and a key
 * with a stray space would be stored and then never match anything.
 */
export function normalizePubkey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(trimmed) ? trimmed : null;
}

function cleanLabel(label: unknown): string | undefined {
  return typeof label === "string" ? label.trim().slice(0, 64) || undefined : undefined;
}

function parseList(value: unknown, seen: Set<string>): HubMark[] {
  if (!Array.isArray(value)) return [];
  const out: HubMark[] = [];
  for (const entry of value) {
    const pubkey = normalizePubkey((entry as HubMark | null)?.pubkey);
    if (!pubkey || seen.has(pubkey)) continue;
    seen.add(pubkey);
    const label = cleanLabel((entry as HubMark).label);
    out.push(label ? { pubkey, label } : { pubkey });
  }
  return out;
}

/**
 * Parse the stored value. Tolerant: a malformed entry costs that entry, not
 * the lists. A hub on both (written by hand, or by two devices at once) stays
 * on the first, trusted, and only there.
 */
export function parseHubTrust(raw: string | null | undefined): HubTrust {
  if (!raw) return EMPTY_HUB_TRUST;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return EMPTY_HUB_TRUST;
  }
  if (!parsed || typeof parsed !== "object") return EMPTY_HUB_TRUST;
  const seen = new Set<string>();
  const p = parsed as Partial<Record<keyof HubTrust, unknown>>;
  const trusted = parseList(p.trusted, seen);
  const distrusted = parseList(p.distrusted, seen);
  return { trusted, distrusted };
}

export function serializeHubTrust(trust: HubTrust): string {
  return JSON.stringify(trust);
}

/** Where a hub stands with the viewer; null when on neither list. */
export function hubStanding(trust: HubTrust, pubkey: string | null | undefined): HubStanding | null {
  const key = normalizePubkey(pubkey);
  if (!key) return null;
  if (trust.trusted.some((h) => h.pubkey === key)) return "trusted";
  if (trust.distrusted.some((h) => h.pubkey === key)) return "distrusted";
  return null;
}

/** The entry for a hub on whichever list holds it. */
export function hubMark(trust: HubTrust, pubkey: string | null | undefined): HubMark | null {
  const key = normalizePubkey(pubkey);
  if (!key) return null;
  return [...trust.trusted, ...trust.distrusted].find((h) => h.pubkey === key) ?? null;
}

/** The lists with a hub moved onto one of them, or off both with null. A
 *  hub already listed keeps its label unless a new one is given. */
export function markHub(trust: HubTrust, hub: HubMark, standing: HubStanding | null): HubTrust {
  const key = normalizePubkey(hub.pubkey);
  if (!key) return trust;
  const label = cleanLabel(hub.label) ?? hubMark(trust, key)?.label;
  const trusted = trust.trusted.filter((h) => h.pubkey !== key);
  const distrusted = trust.distrusted.filter((h) => h.pubkey !== key);
  const entry: HubMark = label ? { pubkey: key, label } : { pubkey: key };
  if (standing === "trusted") trusted.push(entry);
  if (standing === "distrusted") distrusted.push(entry);
  return { trusted, distrusted };
}
