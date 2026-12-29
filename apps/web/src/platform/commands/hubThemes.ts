import type { HubThemeEntry, HubThemeRef } from "@wavvon/ui";
import { hubCall } from "../http";
import { getActiveHubId, getSession, setSession } from "../session";

const asBytes = (b: Uint8Array) => b as never;
const keepBody = (b: unknown) => b as BodyInit;

// The session carries the theme the client applies; a change to the theme in
// use updates it at once instead of waiting for the next `/info` refresh.
function rememberInUse(entries: HubThemeEntry[]): void {
  const id = getActiveHubId();
  const s = id ? getSession(id) : undefined;
  if (!id || !s) return;
  const used = entries.find((e) => e.in_use);
  const theme: HubThemeRef | undefined = used ? { sha256: used.sha256, has_preview: used.has_preview } : undefined;
  setSession(id, { ...s, theme });
}

export async function listHubThemes(): Promise<HubThemeEntry[]> {
  const entries = (await hubCall((rest) => rest.GET("/hub/themes"))) as HubThemeEntry[];
  rememberInUse(entries);
  return entries;
}

export async function fetchHubThemePackage(id: string): Promise<Uint8Array> {
  const buf = await hubCall((rest) =>
    rest.GET("/hub/themes/{id}/package", { params: { path: { id } }, parseAs: "arrayBuffer" }),
  );
  return new Uint8Array(buf as unknown as ArrayBuffer);
}

export async function createHubTheme(bytes: Uint8Array): Promise<HubThemeEntry> {
  return (await hubCall((rest) =>
    rest.POST("/hub/themes", { body: asBytes(bytes), bodySerializer: keepBody, headers: { "Content-Type": "application/zip" } }),
  )) as HubThemeEntry;
}

export async function publishHubTheme(id: string, bytes: Uint8Array): Promise<HubThemeEntry> {
  return (await hubCall((rest) =>
    rest.PUT("/hub/themes/{id}", {
      params: { path: { id } },
      body: asBytes(bytes),
      bodySerializer: keepBody,
      headers: { "Content-Type": "application/zip" },
    }),
  )) as HubThemeEntry;
}

export async function setHubThemeInUse(id: string): Promise<void> {
  await hubCall((rest) => rest.PUT("/hub/themes/{id}/use", { params: { path: { id } } }));
}

export async function removeHubTheme(id: string): Promise<void> {
  await hubCall((rest) => rest.DELETE("/hub/themes/{id}", { params: { path: { id } } }));
}
