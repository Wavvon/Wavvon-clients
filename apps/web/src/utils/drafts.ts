import { getScoped, setScoped } from "./accountScope";

const DRAFTS_KEY = "wavvon.drafts";

function load(): Record<string, string> {
  try { return JSON.parse(getScoped(DRAFTS_KEY) ?? "{}"); } catch { return {}; }
}

export function saveDraft(key: string, text: string) {
  const drafts = load();
  if (text.trim()) drafts[key] = text;
  else delete drafts[key];
  setScoped(DRAFTS_KEY, JSON.stringify(drafts));
}

export function loadDraft(key: string): string {
  return load()[key] ?? "";
}

export function clearDraft(key: string) {
  const drafts = load();
  delete drafts[key];
  setScoped(DRAFTS_KEY, JSON.stringify(drafts));
}

export function hasDraft(key: string): boolean {
  return !!load()[key]?.trim();
}

export function loadAllDrafts(): Record<string, string> {
  return load();
}

/** An allied channel's draft sits beside the local ones and never collides with a channel id. */
export function allianceDraftKey(hubId: string, allianceId: string, channelId: string): string {
  return `alliance:${hubId}/${allianceId}/${channelId}`;
}
