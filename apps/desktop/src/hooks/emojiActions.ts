import { invoke } from "@tauri-apps/api/core";
import type { HubEmoji, HubEmojiActions } from "@wavvon/ui";

// The shell adds the session token; a refusal reads `<status>:<body>`.
export const emojiActions: HubEmojiActions = {
  listEmojis: () => invoke<HubEmoji[]>("emoji_list"),
  uploadEmoji: (name, mime, dataB64) => invoke<void>("emoji_upload", { name, mime, dataB64 }),
  deleteEmoji: (id) => invoke<void>("emoji_delete", { id }),
};

/** On hubs with `content.edit`. */
export const emojiActionsWithRename: HubEmojiActions = {
  ...emojiActions,
  renameEmoji: (id, name) => invoke<void>("emoji_rename", { id, name }),
};

export const saveSoundboardSettings = (maxClipSecs: number) =>
  invoke<{ max_clip_secs: number; max_clip_bytes: number }>("soundboard_save_settings", { maxClipSecs });

export const updateSoundboardClipEmoji = (id: string, emoji: string | null) =>
  invoke<unknown>("soundboard_set_clip_emoji", { id, emoji });
