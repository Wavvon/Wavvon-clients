import { hubCall } from "../http";
import { ownerHub, refuseOversize, refuseOversizeShared, uploadCapOf } from "@wavvon/ui";
import { getAllianceMembers, listAllianceSharedChannels } from "./alliances";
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
async function checkAllianceSize(allianceId: string, channelId: string, file: File): Promise<void> {
  const [own, owner] = await Promise.all([
    activeUploadCap(),
    Promise.all([listAllianceSharedChannels(allianceId), getAllianceMembers(allianceId)])
      .then(([channels, members]) => ownerHub(channels, members, channelId))
      .then(async (hub) => (hub ? { cap: await capAt(hub.url), name: hub.name } : null), () => null),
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
): Promise<AttachmentRef> {
  refuseOversize(file, await activeUploadCap());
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

/** A file for a shared channel, handed on to the hub that owns it (`alliance.attachments`). */
export async function uploadAllianceFile(
  allianceId: string,
  channelId: string,
  file: File,
  asFile = false,
): Promise<AttachmentRef> {
  await checkAllianceSize(allianceId, channelId, file);
  const form = new FormData();
  form.append("file", file);
  if (asFile) form.append("as_file", "true");
  return (await hubCall((rest) =>
    rest.POST("/alliances/{alliance_id}/channels/{channel_id}/attachments", {
      params: { path: { alliance_id: allianceId, channel_id: channelId } },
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
