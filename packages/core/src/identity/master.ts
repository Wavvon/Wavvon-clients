// Shapes of the hub-synced prefs blob. Sealing, signing and syncing it is the
// SDK's (PrefsBlobSync); these stay for the components that only type the contents.

/** One saved sticker (stickers.md section 2): a reference, never bytes. The
 *  origin is the hub whose pack the sticker belongs to, as verified by the hub
 *  the member saw it on. */
export interface SavedSticker {
  sha256: string;
  name: string;
  origin_hub_url: string;
  origin_hub_name: string;
  saved_at: number;
}

export interface PrefsBlobContents {
  blocked_users: string[];
  voice_settings: Record<string, unknown>;
  /** Viewer opt-out from the 🎂 birthday badge (decisions.md "triple opt-in"
   *  — the third layer, after the owner sharing and the hub allowing it).
   *  Optional so blobs written before this field existed still decode. */
  hide_birthdays?: boolean;
  /** Client-agnostic settings map: storage key -> its raw stored string. The
   *  key names are the client's own (web uses its localStorage keys), so a
   *  client only reads back what it wrote — adding a setting to the sync
   *  needs no change to this wire shape. Optional so older blobs decode, and
   *  every client must round-trip it untouched rather than drop it. */
  settings?: Record<string, string>;
  /** The saved-sticker collection. Optional so older blobs decode; every
   *  client must carry it forward on a push or the next write erases it. */
  stickers?: SavedSticker[];
}
