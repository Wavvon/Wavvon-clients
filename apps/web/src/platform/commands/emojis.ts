import { hubFetch } from "../http";
import type { HubEmoji } from "@wavvon/ui";

export async function listHubEmojis(): Promise<HubEmoji[]> {
  return (await hubFetch("/emojis")).json() as Promise<HubEmoji[]>;
}

export async function uploadHubEmoji(name: string, mime: string, dataB64: string): Promise<void> {
  await hubFetch("/admin/emojis", { method: "POST", body: JSON.stringify({ name, mime, data_b64: dataB64 }) });
}

/** `content.edit`; 409 `name_taken` when another emoji has the name. */
export async function renameHubEmoji(id: string, name: string): Promise<void> {
  await hubFetch(`/admin/emojis/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ name }) });
}

export async function deleteHubEmoji(id: string): Promise<void> {
  await hubFetch(`/admin/emojis/${encodeURIComponent(id)}`, { method: "DELETE" });
}
