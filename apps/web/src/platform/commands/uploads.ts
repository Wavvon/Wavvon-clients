import { hubFetch } from "../http";
import type { AttachmentRef } from "@shared/types";
import type { AttachmentSettings } from "@wavvon/ui";

export async function uploadFile(
  channelId: string,
  file: File,
  asFile = false,
): Promise<AttachmentRef> {
  const form = new FormData();
  form.append("file", file);
  if (asFile) form.append("as_file", "true");
  const res = await hubFetch(`/channels/${channelId}/upload`, { method: "POST", body: form });
  return res.json() as Promise<AttachmentRef>;
}

export async function getAttachmentSettings(): Promise<AttachmentSettings> {
  return (await hubFetch("/hub/settings")).json() as Promise<AttachmentSettings>;
}

export async function saveAttachmentSettings(patch: Partial<AttachmentSettings>): Promise<void> {
  await hubFetch("/hub", { method: "PATCH", body: JSON.stringify(patch) });
}
