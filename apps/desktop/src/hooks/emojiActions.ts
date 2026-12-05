import { invoke } from "@tauri-apps/api/core";
import type { HubEmoji, HubEmojiActions } from "@wavvon/ui";

// Through the shell's content pass-through, which adds the session token.
function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  return invoke<T>("sticker_api", { method, path, body: body ?? null });
}

export const emojiActions: HubEmojiActions = {
  listEmojis: () => api<HubEmoji[]>("GET", "/emojis"),
  uploadEmoji: (name, mime, dataB64) => api<void>("POST", "/admin/emojis", { name, mime, data_b64: dataB64 }),
  deleteEmoji: (id) => api<void>("DELETE", `/admin/emojis/${encodeURIComponent(id)}`),
};

/** On hubs with `content.edit`. */
export const emojiActionsWithRename: HubEmojiActions = {
  ...emojiActions,
  renameEmoji: (id, name) => api<void>("PATCH", `/admin/emojis/${encodeURIComponent(id)}`, { name }),
};

export const saveSoundboardSettings = (maxClipSecs: number) =>
  api<{ max_clip_secs: number; max_clip_bytes: number }>("PATCH", "/soundboard/settings", { max_clip_secs: maxClipSecs });

export const updateSoundboardClipEmoji = (id: string, emoji: string | null) =>
  api<unknown>("PATCH", `/soundboard/${encodeURIComponent(id)}`, { emoji });
