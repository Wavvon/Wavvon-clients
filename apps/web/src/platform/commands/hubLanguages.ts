import type { HubLanguagesInfo } from "@wavvon/ui";
import { readHubLangPackBytes, readHubLanguages } from "@wavvon/ui";
import { asHubApiError, hubCall } from "../http";
import { activeSession, getActiveHubId, getSession, setSession } from "../session";

// The session carries the languages the client applies; a change updates it
// at once instead of waiting for the next `/info` refresh.
function remember(info: HubLanguagesInfo): HubLanguagesInfo {
  const id = getActiveHubId();
  const s = id ? getSession(id) : undefined;
  if (id && s) setSession(id, { ...s, languages: info.packs.length ? info : undefined });
  return info;
}

export async function listHubLanguages(): Promise<HubLanguagesInfo> {
  const { hub_url } = activeSession();
  return remember(await asHubApiError(hub_url, () => readHubLanguages(hub_url), true));
}

export async function uploadHubLanguage(bytes: Uint8Array): Promise<void> {
  await hubCall((rest) =>
    rest.PUT("/hub/languages", {
      body: bytes as never,
      bodySerializer: (b: unknown) => b as BodyInit,
      headers: { "Content-Type": "application/zip" },
    }),
  );
}

export async function fetchHubLanguage(sha256: string): Promise<Uint8Array> {
  const { hub_url } = activeSession();
  return asHubApiError(hub_url, () => readHubLangPackBytes(hub_url, sha256), true);
}

export async function removeHubLanguage(sha256: string): Promise<void> {
  await hubCall((rest) => rest.DELETE("/hub/languages/{sha256}", { params: { path: { sha256 } } }));
}
