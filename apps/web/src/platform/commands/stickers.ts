import type { SavedSticker } from "@wavvon/sdk";
import { hubCall } from "../http";
import type {
  AdminSticker,
  Sticker,
  StickerBlockEntry,
  StickerPack,
  StickerSettings,
  StickerUsage,
} from "@wavvon/ui";

export async function listStickerPacks(): Promise<StickerPack[]> {
  return (await hubCall((rest) => rest.GET("/stickers/packs"))) as StickerPack[];
}

export async function createStickerPack(name: string): Promise<StickerPack> {
  return (await hubCall((rest) => rest.POST("/stickers/packs", { body: { name } }))) as StickerPack;
}

export async function renameStickerPack(packId: string, name: string): Promise<void> {
  await hubCall((rest) => rest.PATCH("/stickers/packs/{pack_id}", { params: { path: { pack_id: packId } }, body: { name } }));
}

export async function deleteStickerPack(packId: string): Promise<void> {
  await hubCall((rest) => rest.DELETE("/stickers/packs/{pack_id}", { params: { path: { pack_id: packId } } }));
}

export async function uploadStickerToPack(packId: string, name: string, file: File): Promise<Sticker> {
  const form = new FormData();
  form.append("name", name);
  form.append("file", file, file.name);
  return (await hubCall((rest) =>
    rest.POST("/stickers/packs/{pack_id}/stickers", {
      params: { path: { pack_id: packId } },
      body: form as never,
      bodySerializer: (b: unknown) => b as BodyInit,
    }),
  )) as Sticker;
}

/** `content.edit`: renames in place, so messages that used it stay. */
export async function renamePackSticker(packId: string, stickerId: string, name: string): Promise<Sticker> {
  return (await hubCall((rest) =>
    rest.PATCH("/stickers/packs/{pack_id}/stickers/{sticker_id}", {
      params: { path: { pack_id: packId, sticker_id: stickerId } },
      body: { name },
    }),
  )) as Sticker;
}

/** `content.edit`: the per-sticker size limit, for pack managers. */
export async function getStickerLimits(): Promise<{ stickers_max_file_bytes: number }> {
  return (await hubCall((rest) => rest.GET("/stickers/limits"))) as { stickers_max_file_bytes: number };
}

export async function addCopyToStickerPack(packId: string, sha256: string): Promise<Sticker> {
  return (await hubCall((rest) =>
    rest.POST("/stickers/packs/{pack_id}/stickers", { params: { path: { pack_id: packId } }, body: { sha256 } }),
  )) as Sticker;
}

export async function removeStickerFromPack(packId: string, stickerId: string): Promise<void> {
  await hubCall((rest) =>
    rest.DELETE("/stickers/packs/{pack_id}/stickers/{sticker_id}", {
      params: { path: { pack_id: packId, sticker_id: stickerId } },
    }),
  );
}

/** Makes this hub hold the sticker so a message can reference it. The client
 *  sends a hash and an origin, never bytes. */
export async function ensureChannelSticker(channelId: string, entry: SavedSticker): Promise<Sticker> {
  return (await hubCall((rest) =>
    rest.POST("/channels/{channel_id}/stickers", {
      params: { path: { channel_id: channelId } },
      body: { sha256: entry.sha256, origin_hub_url: entry.origin_hub_url, name: entry.name.slice(0, 32) },
    }),
  )) as Sticker;
}

/** Has the active hub hold a saved sticker from a hub the user never joined (`stickers.hold`). */
export async function holdSticker(entry: SavedSticker): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/stickers/hold", {
      body: { sha256: entry.sha256, origin_hub_url: entry.origin_hub_url, name: entry.name.slice(0, 32) },
    }),
  );
}

export async function listStoredStickers(query: {
  sort: "created" | "used" | "size";
  limit: number;
  cursor?: string;
}): Promise<AdminSticker[]> {
  return (await hubCall((rest) =>
    rest.GET("/admin/stickers", { params: { query: { sort: query.sort, limit: query.limit, cursor: query.cursor } } }),
  )) as AdminSticker[];
}

export async function getStickerUsage(): Promise<StickerUsage> {
  return (await hubCall((rest) => rest.GET("/admin/stickers/usage"))) as StickerUsage;
}

export async function deleteStoredSticker(id: string, block: boolean): Promise<void> {
  await hubCall((rest) =>
    rest.DELETE("/admin/stickers/{id}", { params: { path: { id }, query: block ? { block: true } : {} } }),
  );
}

export async function listStickerBlocklist(): Promise<StickerBlockEntry[]> {
  return (await hubCall((rest) => rest.GET("/admin/stickers/blocklist"))) as StickerBlockEntry[];
}

export async function unblockSticker(sha256: string): Promise<void> {
  await hubCall((rest) => rest.DELETE("/admin/stickers/blocklist/{sha256}", { params: { path: { sha256 } } }));
}

export async function getStickerSettings(): Promise<StickerSettings> {
  return (await hubCall((rest) => rest.GET("/hub/settings"))) as StickerSettings;
}

export async function saveStickerSettings(patch: Partial<StickerSettings>): Promise<void> {
  await hubCall((rest) => rest.PATCH("/hub", { body: patch }));
}
