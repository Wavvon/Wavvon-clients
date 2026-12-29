import { invoke } from "@tauri-apps/api/core";
import type { SavedSticker } from "@wavvon/sdk";
import type {
  AdminSticker,
  Sticker,
  StickerBlockEntry,
  StickerPack,
  StickerPacksActions,
  StickerSettings,
  StickerSettingsActions,
  StickerStorageActions,
  StickerUsage,
} from "@wavvon/ui";

// Each shell command is one typed operation of the SDK and adds the session
// token; a failure rejects with "<status>:<body>", which the shared UI maps.

export const listStickerPacks = () => invoke<StickerPack[]>("sticker_packs_list");

export const ensureChannelSticker = (channelId: string, entry: SavedSticker) =>
  invoke<Sticker>("sticker_ensure_in_channel", {
    channelId,
    sha256: entry.sha256,
    originHubUrl: entry.origin_hub_url,
    name: entry.name.slice(0, 32),
  });

export const holdSticker = async (entry: SavedSticker): Promise<void> => {
  await invoke("sticker_hold", {
    sha256: entry.sha256,
    originHubUrl: entry.origin_hub_url,
    name: entry.name.slice(0, 32),
  });
};

export const addCopyToStickerPack = (packId: string, sha256: string) =>
  invoke<Sticker>("sticker_copy_to_pack", { packId, sha256 });

async function fileToBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export const stickerPacksActions: StickerPacksActions = {
  listPacks: listStickerPacks,
  createPack: (name) => invoke<StickerPack>("sticker_pack_create", { name }),
  renamePack: (packId, name) => invoke<void>("sticker_pack_rename", { packId, name }),
  deletePack: (packId) => invoke<void>("sticker_pack_delete", { packId }),
  uploadSticker: async (packId, name, file) =>
    invoke<Sticker>("sticker_upload", { packId, name, fileB64: await fileToBase64(file) }),
  removeSticker: (packId, stickerId) => invoke<void>("sticker_remove", { packId, stickerId }),
};

/** On hubs with `content.edit`: sticker names edit in place, and the size limit reads without hub.settings. */
export const stickerPacksActionsWithEdit: StickerPacksActions = {
  ...stickerPacksActions,
  renameSticker: (packId, stickerId, name) => invoke<Sticker>("sticker_rename", { packId, stickerId, name }),
  getLimits: () => invoke<{ stickers_max_file_bytes: number }>("sticker_limits"),
};

export const stickerStorageActions: StickerStorageActions = {
  listStored: ({ sort, limit, cursor }) =>
    invoke<AdminSticker[]>("sticker_stored_list", { sort, limit, cursor: cursor ?? null }),
  getUsage: () => invoke<StickerUsage>("sticker_usage"),
  deleteSticker: (id, block) => invoke<void>("sticker_stored_delete", { id, block }),
  listBlocklist: () => invoke<StickerBlockEntry[]>("sticker_blocklist"),
  unblock: (sha256) => invoke<void>("sticker_unblock", { sha256 }),
};

export const stickerSettingsActions: StickerSettingsActions = {
  getSettings: () => invoke<StickerSettings>("hub_settings_get"),
  saveSettings: async (patch) => {
    await invoke("hub_settings_patch", { body: patch });
  },
};
