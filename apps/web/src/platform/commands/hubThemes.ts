import type { HubThemeEntry, HubThemeRef } from "@wavvon/ui";
import { hubFetch } from "../http";
import { getActiveHubId, getSession, setSession } from "../session";

const ZIP = { "Content-Type": "application/zip" };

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
  const entries = (await (await hubFetch("/hub/themes")).json()) as HubThemeEntry[];
  rememberInUse(entries);
  return entries;
}

export async function fetchHubThemePackage(id: string): Promise<Uint8Array> {
  const res = await hubFetch(`/hub/themes/${encodeURIComponent(id)}/package`);
  return new Uint8Array(await res.arrayBuffer());
}

export async function createHubTheme(bytes: Uint8Array): Promise<HubThemeEntry> {
  const res = await hubFetch("/hub/themes", { method: "POST", headers: ZIP, body: bytes as BodyInit });
  return (await res.json()) as HubThemeEntry;
}

export async function publishHubTheme(id: string, bytes: Uint8Array): Promise<HubThemeEntry> {
  const res = await hubFetch(`/hub/themes/${encodeURIComponent(id)}`, { method: "PUT", headers: ZIP, body: bytes as BodyInit });
  return (await res.json()) as HubThemeEntry;
}

export async function setHubThemeInUse(id: string): Promise<void> {
  await hubFetch(`/hub/themes/${encodeURIComponent(id)}/use`, { method: "PUT" });
}

export async function removeHubTheme(id: string): Promise<void> {
  await hubFetch(`/hub/themes/${encodeURIComponent(id)}`, { method: "DELETE" });
}
