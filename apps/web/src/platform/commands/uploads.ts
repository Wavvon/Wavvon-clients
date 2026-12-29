import type { AlliedChannel } from "@wavvon/core";
import { hubCall } from "../http";
import { refuseOversize, refuseOversizeShared, uploadCapOf } from "@wavvon/ui";
import { getAllianceMembers } from "./alliances";
import { activeSession } from "../session";
import { readInfo } from "../publicHub";

/** The active hub's per-upload cap, or null when it did not answer. */
async function activeUploadCap(): Promise<number | null> {
  return capAt(activeSession().hub_url);
}

function capAt(hubUrl: string): Promise<number | null> {
  return readInfo<{ max_upload_bytes?: number }>(hubUrl).then(uploadCapOf, () => null);
}

/** A shared channel belongs to its owning hub, which decides its own cap
 *  (Wavvon-clients#1098); the file also passes the active hub. What cannot be
 *  learned is left to the hubs. */
async function checkSharedSize(allied: AlliedChannel, file: File): Promise<void> {
  const [own, owner] = await Promise.all([
    activeUploadCap(),
    getAllianceMembers(allied.alliance_id)
      .then((members) => members.find((m) => m.hub_public_key === allied.hub_public_key))
      .then(async (hub) => (hub ? { cap: await capAt(hub.hub_url), name: hub.hub_name } : null))
      .catch(() => null),
  ]);
  refuseOversizeShared(file, own, owner);
}
import type { AttachmentRef } from "@shared/types";
import type { AttachmentSettings } from "@wavvon/ui";

const keepBody = (b: unknown) => b as BodyInit;

export async function uploadFile(
  channelId: string,
  file: File,
  asFile = false,
  allied?: AlliedChannel,
): Promise<AttachmentRef> {
  if (allied) await checkSharedSize(allied, file);
  else refuseOversize(file, await activeUploadCap());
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

/** The hub admins' own words on how they decide as a recovery guardian. */
export async function getRecoveryAdminText(): Promise<string | null> {
  const s = (await hubCall((rest) => rest.GET("/hub/settings"))) as { recovery_admin_text?: string | null };
  return s.recovery_admin_text ?? null;
}

export async function saveRecoveryAdminText(text: string): Promise<void> {
  await hubCall((rest) => rest.PATCH("/hub", { body: { recovery_admin_text: text } }));
}

export async function saveAttachmentSettings(patch: Partial<AttachmentSettings>): Promise<void> {
  await hubCall((rest) => rest.PATCH("/hub", { body: patch }));
}
