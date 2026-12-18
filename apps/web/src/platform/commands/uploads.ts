import { hubCall } from "../http";
import type { AttachmentRef } from "@shared/types";
import type { AttachmentSettings } from "@wavvon/ui";

const keepBody = (b: unknown) => b as BodyInit;

export async function uploadFile(
  channelId: string,
  file: File,
  asFile = false,
): Promise<AttachmentRef> {
  const form = new FormData();
  form.append("file", file);
  if (asFile) form.append("as_file", "true");
  return (await hubCall((rest) =>
    rest.POST("/channels/{channel_id}/upload", {
      params: { path: { channel_id: channelId } },
      body: form as never,
      bodySerializer: keepBody,
    }),
  )) as AttachmentRef;
}

export async function getAttachmentSettings(): Promise<AttachmentSettings> {
  return (await hubCall((rest) => rest.GET("/hub/settings"))) as AttachmentSettings;
}

export async function saveAttachmentSettings(patch: Partial<AttachmentSettings>): Promise<void> {
  await hubCall((rest) => rest.PATCH("/hub", { body: patch }));
}
