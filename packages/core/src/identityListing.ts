/** What the person fills in for an invite-directory listing (invite-directory.md §1). */
export interface IdentityListingFields {
  name: string;
  tagline: string;
  tags: string[];
  languages: string[];
}

/** A published `wavvon.identity` document, as the directory serves it back. */
export interface IdentityListingDoc extends IdentityListingFields {
  format: "wavvon.identity";
  version: 1;
  pubkey: string;
  description: string;
  kind: "person" | "program";
  contact: { home_hub?: string; endpoint?: string };
  listed_at: number;
}

const TAG_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
const LANGUAGE_RE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

/** Tags as the directory accepts them: lowercase slugs, at most ten. */
export function normalizeListingTags(raw: string): string[] {
  const out = raw.split(",").map((s) => s.trim().toLowerCase().replace(/\s+/g, "-")).filter((s) => TAG_RE.test(s));
  return [...new Set(out)].slice(0, 10);
}

/** Languages as BCP-47 tags, at most ten. */
export function normalizeListingLanguages(raw: string): string[] {
  // "EN" is "en": the primary subtag is case-insensitive, the directory takes it lowercase.
  const out = raw.split(",").map((s) => s.trim().replace(/^[A-Za-z]{2,3}(?=-|$)/, (p) => p.toLowerCase())).filter((s) => LANGUAGE_RE.test(s));
  return [...new Set(out)].slice(0, 10);
}
