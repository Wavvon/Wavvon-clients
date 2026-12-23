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

/** Where a shared channel's owning hub answers, and its name: the channel
 *  list names its hub by key, the alliance's members give that key an
 *  address. Null when either does not say. */
export function ownerHub(
  channels: { channel_id: string; hub_public_key: string; hub_name?: string }[],
  members: { hub_public_key: string; hub_url: string }[],
  channelId: string,
): { url: string; name: string } | null {
  const channel = channels.find((c) => c.channel_id === channelId);
  const url = channel && members.find((m) => m.hub_public_key === channel.hub_public_key)?.hub_url;
  return url ? { url, name: channel.hub_name || url } : null;
}

/** A file for a shared channel passes the member's hub, then the owner's.
 *  When the owner's cap is the one that refuses it, the message names the
 *  owner: "this hub" would read as the member's own (Wavvon-clients#1098). */
export function refuseOversizeShared(file: File, own: number | null, owner: { cap: number | null; name: string } | null): void {
  const ownerCap = owner?.cap ?? null;
  if (owner && ownerCap !== null && file.size > ownerCap && (own === null || ownerCap < own)) {
    throw new Error(i18n.t("composer.file_too_large_on", { name: file.name, hub: owner.name, max: formatBytes(ownerCap, i18n.language) }));
  }
  refuseOversize(file, smallerCap(own, ownerCap));
}

/** A file for a shared channel passes the member's hub, then the owner's:
 *  the smaller of the two caps it knows holds. */
export function smallerCap(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return Math.min(a, b);
}
