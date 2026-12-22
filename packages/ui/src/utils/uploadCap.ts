import i18n from "@wavvon/i18n";
import { formatBytes } from "./contentFiles";

/** The most any hub takes in one upload: how a hub that does not publish its
 *  cap (`max_upload_bytes` on `/info`, Wavvon-server#722) is read. */
export const UPLOAD_CEILING_BYTES = 25 * 1024 * 1024;

/** A hub's per-upload cap from its `/info`, the ceiling when it publishes none. */
export function uploadCapOf(info: { max_upload_bytes?: number | null }): number {
  return info.max_upload_bytes || UPLOAD_CEILING_BYTES;
}

/** Refuses a file past the hub's per-upload cap before a byte is sent. The
 *  hub refuses it mid-upload, which a browser reports as an aborted
 *  connection rather than the hub's words (Wavvon-clients#1089). A null cap
 *  (the hub did not say) lets the upload go and the hub decide. */
export function refuseOversize(file: File, cap: number | null): void {
  if (cap !== null && file.size > cap) {
    throw new Error(i18n.t("composer.file_too_large", { name: file.name, max: formatBytes(cap, i18n.language) }));
  }
}
