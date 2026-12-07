import {
  hubThemeWanted,
  loadHubTheme,
  primeHubTheme,
  registerHubLanguages,
  type HubLanguagesInfo,
  type HubThemeRef,
} from "@wavvon/ui";
import { fetchWithTimeout } from "@platform";
import { MULTI_HUB } from "../constants";

interface ServedInfo {
  capabilities?: string[];
  theme?: HubThemeRef;
  languages?: HubLanguagesInfo;
}

// The hub build reads its own hub's /info once before mount, for both primes.
let served: Promise<ServedInfo | null> | null = null;
function servedInfo(): Promise<ServedInfo | null> {
  served ??= fetchWithTimeout(`${window.location.origin}/info`, undefined, 2000)
    .then((r) => r.json() as Promise<ServedInfo>)
    .catch(() => null);
  return served;
}

/** The hub build, before the app mounts: fetch the serving hub's theme and
 *  put it on the page, so the first paint is already themed. Bounded by short
 *  timeouts; on any failure the app mounts with the built-in theme and
 *  useActiveHubTheme tries again once the session is up. */
export async function primeServedHubTheme(): Promise<void> {
  if (MULTI_HUB || !hubThemeWanted(true)) return;
  try {
    const info = await servedInfo();
    if (!info?.capabilities?.includes("hub.theme") || !info.theme) return;
    primeHubTheme(await loadHubTheme(window.location.origin, info.theme.sha256, (url) => fetchWithTimeout(url, undefined, 3000)));
  } catch {
    // fall through to the built-in theme
  }
}

/** The hub build, before initI18n: register the serving hub's language packs
 *  so a stored pack choice resolves before the first paint. Returns the packs
 *  the hub lists, for the newcomer notice. */
export async function primeServedHubLanguages(): Promise<HubLanguagesInfo["packs"]> {
  if (MULTI_HUB) return [];
  const info = await servedInfo();
  if (!info?.capabilities?.includes("hub.languages") || !info.languages) return [];
  await registerHubLanguages(window.location.origin, info.languages, (url) => fetchWithTimeout(url, undefined, 3000)).catch(() => undefined);
  return info.languages.packs;
}
