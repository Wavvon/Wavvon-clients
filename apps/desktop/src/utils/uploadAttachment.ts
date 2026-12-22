import { invoke } from "@tauri-apps/api/core";
import i18n from "@wavvon/i18n";
import { readFileAsB64, refuseOversize, type AttachmentRef } from "@wavvon/ui";

/** The shell answers an i18n key for a hub that has no such route (an older
 *  hub); the reader gets it in their language. */
function inReadersLanguage(e: unknown): never {
  const text = String(e);
  throw text === "errors.hub_too_old" ? i18n.t(text) : e;
}

/** Refuses a file past the active hub's per-upload cap before it crosses
 *  the IPC boundary; an unanswered /info lets the hub decide. */
async function checkSize(file: File): Promise<void> {
  refuseOversize(file, await invoke<number | null>("upload_cap").catch(() => null));
}

export async function uploadAttachment(channelId: string, file: File, asFile = false): Promise<AttachmentRef> {
  await checkSize(file);
  return invoke<AttachmentRef>("upload_attachment", {
    channelId,
    filename: file.name,
    mimeType: file.type || "application/octet-stream",
    bytesB64: await readFileAsB64(file),
    asFile,
  }).catch(inReadersLanguage);
}

/** A file for a shared channel, handed on to the hub that owns it. */
export async function uploadAllianceAttachment(allianceId: string, channelId: string, file: File, asFile: boolean): Promise<{ id: string }> {
  await checkSize(file);
  return invoke<{ id: string }>("upload_alliance_attachment", {
    allianceId,
    channelId,
    filename: file.name,
    mimeType: file.type || "application/octet-stream",
    bytesB64: await readFileAsB64(file),
    asFile,
  }).catch(inReadersLanguage);
}
