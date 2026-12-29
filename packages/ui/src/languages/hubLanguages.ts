import { ok } from "@wavvon/sdk";
import i18n, {
  currentLanguageId,
  languageOptions,
  resolveLanguage,
  setLanguage,
  unregisterLanguagePack,
} from "@wavvon/i18n";
import { publicHub, PUBLIC_READ_TIMEOUT_MS } from "../utils/publicHub";
import { sha256Hex } from "../themes/gallery";
import { loadLangPack, registerLangPack, type StoredLangPack } from "./langPack";

/** `languages` on a hub's `/info` and `GET /hub/languages` (`hub.languages`). */
export interface HubLanguagesInfo {
  packs: { code: string; name: string; sha256: string }[];
}

export const LANGUAGE_CHOICE_KEY = "wavvon_language";

/** `GET /hub/languages`: what the hub offers; throws on any refusal or failure. */
export async function readHubLanguages(hubUrl: string, timeoutMs = PUBLIC_READ_TIMEOUT_MS): Promise<HubLanguagesInfo> {
  return ok(await publicHub(hubUrl, timeoutMs).GET("/hub/languages")) as HubLanguagesInfo;
}

/** One pack's bytes by hash, unchecked; throws on any refusal or failure. */
export async function readHubLangPackBytes(hubUrl: string, sha256: string, timeoutMs = PUBLIC_READ_TIMEOUT_MS): Promise<Uint8Array> {
  const res = await publicHub(hubUrl, timeoutMs).GET("/hub/languages/{sha256}", {
    params: { path: { sha256 } },
    parseAs: "arrayBuffer",
  });
  return new Uint8Array(ok(res) as unknown as ArrayBuffer);
}

// One download per hash for the life of the page, as for hub themes.
const loaded = new Map<string, Promise<StoredLangPack>>();

/** Fetch a hub pack by its hash, check the hash and validate it like any
 *  other pack. Rejects on any failure. */
export function loadHubLangPack(
  hubUrl: string,
  sha256: string,
  timeoutMs = PUBLIC_READ_TIMEOUT_MS,
): Promise<StoredLangPack> {
  const url = `${hubUrl.replace(/\/+$/, "")}#${sha256}`;
  let p = loaded.get(url);
  if (!p) {
    p = (async () => {
      const bytes = await readHubLangPackBytes(hubUrl, sha256, timeoutMs);
      if ((await sha256Hex(bytes)).toLowerCase() !== sha256.toLowerCase()) {
        throw new Error("The hub language pack does not match its hash");
      }
      return { id: `hub:${sha256}`, sha256, ...loadLangPack(bytes) };
    })();
    p.catch(() => loaded.delete(url));
    loaded.set(url, p);
  }
  return p;
}

function storedChoice(): string | null {
  try {
    return localStorage.getItem(LANGUAGE_CHOICE_KEY);
  } catch {
    return null;
  }
}

/** Offer the open hub's packs in the language list, replacing the previous
 *  hub's. Packs that fail to load are left out. Returns the id of the hub's. Safe before initI18n. */
export async function registerHubLanguages(
  hubUrl: string | null,
  info: HubLanguagesInfo | null,
  timeoutMs = PUBLIC_READ_TIMEOUT_MS,
): Promise<void> {
  const packs = hubUrl && info ? info.packs : [];
  const results = await Promise.allSettled(packs.map((p) => loadHubLangPack(hubUrl!, p.sha256, timeoutMs)));
  const keep = new Set<string>();
  for (const r of results) {
    if (r.status !== "fulfilled") continue;
    registerLangPack(r.value, "hub");
    keep.add(r.value.id);
  }
  for (const o of languageOptions()) {
    if (o.source === "hub" && !keep.has(o.id)) unregisterLanguagePack(o.id);
  }
  i18n.emit("wavvonLanguagesChanged");
}

/** registerHubLanguages, then switch: the user's own language wins, else the
 *  browser's. A hub never picks one; a language the previous hub's pack gave is
 *  left once it is no longer offered. */
export async function applyHubLanguages(
  hubUrl: string | null,
  info: HubLanguagesInfo | null,
  timeoutMs = PUBLIC_READ_TIMEOUT_MS,
): Promise<void> {
  await registerHubLanguages(hubUrl, info, timeoutMs);
  const choice = storedChoice();
  const want =
    choice && languageOptions().some((o) => o.id === choice)
      ? choice
      : resolveLanguage(null, typeof navigator === "undefined" ? "en" : navigator.language);
  if (want !== currentLanguageId()) await setLanguage(want);
}
