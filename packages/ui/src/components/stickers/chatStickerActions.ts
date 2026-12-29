import type { SavedSticker } from "@wavvon/sdk";
import type { DmSticker, Sticker } from "../../types";
import { publicHub } from "../../utils/publicHub";
import { sameHub } from "../../utils/stickers";
import type { StickerActions } from "./stickerActions";

/** What a sticker is sent as, wherever it goes: its hash, the hub it comes
 *  from, its name. A pack sticker of this hub has this hub as its origin. */
export interface StickerToSend {
  sha256: string;
  origin_hub_url: string;
  origin_hub_name: string;
  name: string;
}

export function toSend(s: Sticker | SavedSticker, hub: { url: string; name: string }): StickerToSend {
  return {
    sha256: s.sha256,
    origin_hub_url: s.origin_hub_url ?? hub.url,
    origin_hub_name: s.origin_hub_name ?? hub.name,
    name: s.name,
  };
}

/** The same picker, sending somewhere other than a hub channel: an alliance
 *  channel or a DM. Saving, packs and permissions stay the active hub's. */
export function chatStickerActions(base: StickerActions, send: (s: StickerToSend) => Promise<void>): StickerActions {
  const hub = { url: base.hubUrl, name: base.hubName };
  return {
    ...base,
    sendPackSticker: (_, sticker) => send(toSend(sticker, hub)),
    sendSavedSticker: (_, entry) => send(toSend(entry, hub)),
  };
}

const MAX_BYTES = 4 * 1024 * 1024;

function toB64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** A sticker sealed into a DM carries its bytes (stickers.md, "Stickers in a
 *  DM"): read them from a hub that holds it (its origin when the user has
 *  joined it, else the active hub, as the picker does) and check the hash. */
export async function dmStickerOf(s: StickerToSend, activeHubUrl: string, joinedHubUrls: string[]): Promise<DmSticker> {
  const from = joinedHubUrls.some((u) => sameHub(u, s.origin_hub_url)) ? s.origin_hub_url : activeHubUrl;
  const { data, response } = await publicHub(from, 30_000).GET("/stickers/{sha256}", {
    params: { path: { sha256: s.sha256 } },
    parseAs: "arrayBuffer",
  });
  if (!response.ok || !data) throw new Error("sticker_unavailable");
  const bytes = new Uint8Array(data as unknown as ArrayBuffer);
  if (bytes.length > MAX_BYTES) throw new Error("sticker_unavailable");
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hex = Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
  if (hex !== s.sha256) throw new Error("sticker_unavailable");
  const mime = response.headers.get("content-type")?.split(";")[0]?.trim() || "image/webp";
  return {
    name: s.name,
    mime: mime.startsWith("image/") ? mime : "image/webp",
    data_b64: toB64(bytes),
    sha256: s.sha256,
    origin_hub_url: s.origin_hub_url,
    origin_hub_name: s.origin_hub_name,
  };
}

/** A DM sticker as the chat's sticker component reads one. */
export function stickerOfDm(s: DmSticker): Sticker {
  return {
    id: s.sha256,
    name: s.name,
    url: `data:${s.mime};base64,${s.data_b64}`,
    sha256: s.sha256,
    width: 0,
    height: 0,
    origin_hub_url: s.origin_hub_url,
    origin_hub_name: s.origin_hub_name,
    state: "ok",
  };
}
