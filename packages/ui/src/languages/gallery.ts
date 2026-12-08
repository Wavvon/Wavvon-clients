import { MAX_ZIP_BYTES } from "../themes/packageFormat";
import { sha256Hex } from "../themes/gallery";
import type { StoredLangPack } from "./langPack";

// The directory's language listings (language-packs.md section 3), served by
// GET {discovery}/api/languages?q=&page= as { languages: LanguageListing[], total }.
// The directory lists packs and never hosts them.
export interface LanguageListing {
  id: string;
  author_pubkey: string;
  code: string;
  name: string;
  description?: string;
  /** Share of the translatable strings the pack carries, 0 to 1. */
  coverage?: number;
  /** The client version the pack was made against. */
  client_version?: string;
  download_url: string;
  sha256: string;
  listed_at: number;
}

export type CoverageFilter = "all" | "50" | "80" | "full";

const MIN_COVERAGE: Record<Exclude<CoverageFilter, "all">, number> = { "50": 0.5, "80": 0.8, full: 0.999 };

export function matchesCoverage(listing: LanguageListing, filter: CoverageFilter): boolean {
  if (filter === "all") return true;
  return (listing.coverage ?? 0) >= MIN_COVERAGE[filter];
}

/** Download a listing's pack and check it against the listed hash. */
export async function downloadLanguageListing(
  listing: LanguageListing,
  fetchWithTimeout: (url: string) => Promise<Response>,
): Promise<Uint8Array> {
  const res = await fetchWithTimeout(listing.download_url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength > MAX_ZIP_BYTES) throw new Error("Package is larger than 8 MB");
  if ((await sha256Hex(bytes)).toLowerCase() !== listing.sha256.toLowerCase()) {
    throw new Error("The download does not match the hash in the listing");
  }
  return bytes;
}

/** The installed pack this listing is a publication of: the one installed from it, or the directory's own key (author, code, name). */
export function findInstalledLanguage(listing: LanguageListing, installed: StoredLangPack[]): StoredLangPack | undefined {
  return installed.find(
    (p) =>
      p.listingId === listing.id ||
      (p.manifest.author_pubkey === listing.author_pubkey &&
      p.manifest.code.toLowerCase() === listing.code.toLowerCase() &&
      p.manifest.name === listing.name),
  );
}

export function isLanguageUpdate(listing: LanguageListing, installed: StoredLangPack[]): boolean {
  const have = findInstalledLanguage(listing, installed);
  return !!have && have.sha256?.toLowerCase() !== listing.sha256.toLowerCase();
}
