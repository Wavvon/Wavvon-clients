import { strFromU8, zipSync } from "fflate";
import { registerLanguagePack, unregisterLanguagePack } from "@wavvon/i18n";
import { buildPackage, loadPackage, PackageError, type LoadedPackage } from "../themes/packageFormat";
import {
  base64ToBytes,
  bytesToBase64,
  createIdbPackageStore,
  newPackageId,
  type StoredPackage,
} from "../themes/packageStore";

// A `.wavvonlang` package (docs wiki language-packs.md §1): a zip holding
// only lang.json. The envelope is checked here; which strings are taken from
// it (locked keys, ICU, placeholders) is @wavvon/i18n's sanitizePackStrings.

export const LANG_MANIFEST_FILE = "lang.json";
export const MAX_LANG_BYTES = 512 * 1024;
const MAX_SOURCE_KEYS = 20000;

export interface LangManifest {
  format: "wavvon.lang";
  version: 1;
  /** BCP-47 tag, canonicalized. */
  code: string;
  name: string;
  author_pubkey?: string;
  description?: string;
  client_version?: string;
  /** The translatable English keys the pack was made against; the editor
   *  lists the catalogue keys outside it as new. */
  source_keys?: string[];
  /** Flat, like the client catalogues: key to ICU message. */
  strings: Record<string, string>;
}

export type LangPackage = LoadedPackage<LangManifest>;
/** Where an installed pack came from, for the row under its name. */
export type LangOrigin = "made" | "file";

export type StoredLangPack = StoredPackage<LangManifest> & {
  /** Absent on packs stored before the editor existed: shown as from a file. */
  origin?: LangOrigin;
  /** Epoch ms of the last install or edit. */
  savedAt?: number;
  /** The directory listing it was installed from, so a pack whose file names no author is still found again. */
  listingId?: string;
};

export function validateLangManifest(raw: unknown): LangManifest {
  if (typeof raw !== "object" || raw === null) throw new Error("lang.json is not an object");
  const s = raw as Record<string, unknown>;
  if (s.format !== "wavvon.lang") throw new Error("Invalid format field");
  if (s.version !== 1) throw new Error("Unsupported version");
  let code: string;
  try {
    if (typeof s.code !== "string" || s.code.length > 35) throw new Error();
    code = Intl.getCanonicalLocales(s.code)[0];
  } catch {
    throw new Error("Invalid code (must be a BCP-47 language tag)");
  }
  if (typeof s.name !== "string" || s.name.trim() === "" || s.name.length > 48) {
    throw new Error("Invalid name (must be 1-48 characters)");
  }
  const st = s.strings;
  if (typeof st !== "object" || st === null || Array.isArray(st)) throw new Error("Missing strings block");
  for (const [key, value] of Object.entries(st)) {
    if (typeof value !== "string") throw new Error(`strings.${key}: expected text`);
  }
  return {
    format: "wavvon.lang",
    version: 1,
    code,
    name: s.name.trim(),
    ...(typeof s.author_pubkey === "string" ? { author_pubkey: s.author_pubkey } : {}),
    ...(typeof s.description === "string" ? { description: s.description.slice(0, 500) } : {}),
    ...(typeof s.client_version === "string" ? { client_version: s.client_version.slice(0, 32) } : {}),
    ...(Array.isArray(s.source_keys)
      ? { source_keys: s.source_keys.filter((k): k is string => typeof k === "string" && k.length <= 200).slice(0, MAX_SOURCE_KEYS) }
      : {}),
    strings: st as Record<string, string>,
  };
}

const ZIP_MAGIC = [0x50, 0x4b];

/** A pack file as the zip the loader reads: a plain lang.json is wrapped in
 *  one, so every later step (envelope check, install, upload) sees one format. */
export function asLangPackBytes(bytes: Uint8Array): Uint8Array {
  if (bytes[0] === ZIP_MAGIC[0] && bytes[1] === ZIP_MAGIC[1]) return bytes;
  if (bytes.length > MAX_LANG_BYTES) throw new PackageError("lang.json is larger than 512 KB");
  const text = strFromU8(bytes).replace(/^\uFEFF/, "");
  try {
    JSON.parse(text);
  } catch {
    throw new PackageError("This is neither a .wavvonlang package nor a lang.json file");
  }
  return zipSync({ [LANG_MANIFEST_FILE]: new TextEncoder().encode(text) });
}

/** Throws PackageError naming the broken rule. Takes a .wavvonlang or a plain lang.json. */
export function loadLangPack(bytes: Uint8Array): LangPackage {
  return loadPackage(asLangPackBytes(bytes), {
    manifestFile: LANG_MANIFEST_FILE,
    allowedExtensions: [],
    maxManifestBytes: MAX_LANG_BYTES,
    validateManifest: validateLangManifest,
  });
}

export function exportLangPack(pkg: LangPackage): Uint8Array {
  return buildPackage(LANG_MANIFEST_FILE, pkg.manifest, {});
}

/** The lang.json text of a pack, what "Esporta .json" writes. */
export function langPackJson(manifest: LangManifest): string {
  return `${JSON.stringify(manifest, null, 2)}
`;
}

export function downloadLangPackJson(manifest: LangManifest): void {
  const url = URL.createObjectURL(new Blob([langPackJson(manifest)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${manifest.code}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface LanguageStore {
  list(): Promise<StoredLangPack[]>;
  put(pkg: StoredLangPack): Promise<void>;
  remove(id: string): Promise<void>;
}

export const deviceLanguageStore: LanguageStore = createIdbPackageStore<LangManifest>("wavvon-languages");

export function registerLangPack(pkg: StoredLangPack, source: "user" | "hub" = "user") {
  return registerLanguagePack(pkg.id, pkg.manifest.code, pkg.manifest.name, pkg.manifest.strings, source);
}

/** Before initI18n, so a stored choice of a pack resolves on the first paint. */
export async function registerInstalledLanguages(store: LanguageStore = deviceLanguageStore): Promise<void> {
  for (const pkg of await store.list().catch(() => [])) registerLangPack(pkg);
}

export async function installLangPack(bytes: Uint8Array, store: LanguageStore = deviceLanguageStore) {
  const stored: StoredLangPack = { id: newPackageId(), ...loadLangPack(bytes), origin: "file", savedAt: Date.now() };
  await store.put(stored);
  return registerLangPack(stored);
}

/** A pack taken from the directory: stored with the hash it was published under,
 *  which is how a later listing is told to be an update. `replaceId` keeps the id
 *  of the earlier install, so an app language chosen by id survives it. */
export async function installDirectoryLangPack(
  bytes: Uint8Array,
  listing: { id: string; sha256: string },
  replaceId?: string,
  store: LanguageStore = deviceLanguageStore,
) {
  const stored: StoredLangPack = {
    id: replaceId ?? newPackageId(),
    sha256: listing.sha256,
    listingId: listing.id,
    ...loadLangPack(bytes),
    origin: "file",
    savedAt: Date.now(),
  };
  await store.put(stored);
  return registerLangPack(stored);
}

/** Stores what the translation editor made: a new pack, or `id` replaced.
 *  Strings the loader would drop are kept, so a draft survives. */
export async function saveLangPack(
  manifest: LangManifest,
  id: string | null,
  store: LanguageStore = deviceLanguageStore,
) {
  const previous = id ? (await store.list()).find((p) => p.id === id) : undefined;
  const stored: StoredLangPack = {
    id: id ?? newPackageId(),
    manifest: loadLangPack(exportLangPack({ manifest, files: {} })).manifest,
    files: {},
    origin: previous?.origin ?? "made",
    savedAt: Date.now(),
  };
  await store.put(stored);
  return registerLangPack(stored);
}

export async function removeLangPack(id: string, store: LanguageStore = deviceLanguageStore): Promise<void> {
  await store.remove(id);
  unregisterLanguagePack(id);
}

/** One installed language pack inside a full backup: the package itself, base64. */
export interface ArchiveLanguage {
  name: string;
  package_b64: string;
}

export interface RestoredLanguage extends ArchiveLanguage {
  id: string;
}

export async function languagesForArchive(store: LanguageStore = deviceLanguageStore): Promise<ArchiveLanguage[]> {
  return (await store.list()).map((p) => ({ name: p.manifest.name, package_b64: bytesToBase64(exportLangPack(p)) }));
}

/** Entries that no longer validate are skipped: a backup must still restore
 *  everything else. */
export async function restoreLanguages(
  languages: RestoredLanguage[],
  store: LanguageStore = deviceLanguageStore,
): Promise<number> {
  let written = 0;
  for (const l of languages) {
    try {
      const pkg = { id: l.id || newPackageId(), ...loadLangPack(base64ToBytes(l.package_b64)) };
      await store.put(pkg);
      registerLangPack(pkg);
      written++;
    } catch {
      // skipped
    }
  }
  return written;
}
