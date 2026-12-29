import { invoke } from "@tauri-apps/api/core";
import i18n from "@wavvon/i18n";
import type { AlliedChannel } from "@wavvon/core";
import { ownerHub, readFileAsB64, refuseOversize, refuseOversizeShared, type AttachmentRef } from "@wavvon/ui";

/** The shell answers an i18n key for a hub that has no such route (an older
 *  hub); the reader gets it in their language. */
function inReadersLanguage(e: unknown): never {
  const text = String(e);
  throw text === "errors.hub_too_old" ? i18n.t(text) : e;
}

/** Refuses a file past the active hub's per-upload cap before it crosses
 *  the IPC boundary; an unanswered /info lets the hub decide. */
async function checkSize(file: File): Promise<void> {
  refuseOversize(file, await capAt(null));
}

function capAt(hubUrl: string | null): Promise<number | null> {
  return invoke<number | null>("upload_cap", { hubUrl }).catch(() => null);
}

/** A shared channel belongs to its owning hub, which decides its own cap
 *  (Wavvon-clients#1098); the file also passes the active hub. */
async function checkSharedSize(allied: AlliedChannel, file: File): Promise<void> {
  const [own, owner] = await Promise.all([
    capAt(null),
    invoke<{ hub_public_key: string; hub_name: string; hub_url: string }[]>("get_alliance_members", { allianceId: allied.alliance_id })
      .then((members) => ownerHub(members, allied.hub_public_key))
      .then(async (hub) => (hub ? { cap: await capAt(hub.url), name: hub.name } : null))
      .catch(() => null),
  ]);
  refuseOversizeShared(file, own, owner);
}

export async function uploadAttachment(channelId: string, file: File, asFile = false, allied?: AlliedChannel): Promise<AttachmentRef> {
  if (allied) await checkSharedSize(allied, file);
  else await checkSize(file);
  return invoke<AttachmentRef>("upload_attachment", {
    channelId,
    filename: file.name,
    mimeType: file.type || "application/octet-stream",
    bytesB64: await readFileAsB64(file),
    asFile,
  }).catch(inReadersLanguage);
}
