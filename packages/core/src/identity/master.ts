import { gcm } from "@noble/ciphers/aes";
import { hexToBytes, bytesToHex } from "../hex";

// The hub-synced prefs blob (blocked users, cross-device voice settings) is
// E2E-encrypted — home hubs only ever hold ciphertext. The key comes from the
// SDK's derivePrefsBlobKey. Layout, as wavvon_identity's decrypt_prefs() reads it:
//   AES-256-GCM, ciphertext = nonce[12] || ciphertext+tag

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

/** Encrypt prefs into blob ciphertext (hex): nonce[12] || AES-256-GCM(ct+tag),
 *  the layout decryptPrefsBlob and Rust's decrypt_prefs both expect. */
export function encryptPrefsBlob(contents: PrefsBlobContents, blobKey: Uint8Array): string {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(contents));
  const ciphertext = gcm(blobKey, nonce).encrypt(plaintext);
  const out = new Uint8Array(nonce.length + ciphertext.length);
  out.set(nonce, 0);
  out.set(ciphertext, nonce.length);
  return bytesToHex(out);
}

/** Decrypt the prefs blob ciphertext (hex) fetched from a home hub. */
export function decryptPrefsBlob(ciphertextHex: string, blobKey: Uint8Array): PrefsBlobContents {
  const data = hexToBytes(ciphertextHex);
  if (data.length < 12) throw new Error("Prefs blob ciphertext too short.");
  const nonce = data.slice(0, 12);
  const ciphertext = data.slice(12);
  const plaintext = gcm(blobKey, nonce).decrypt(ciphertext);
  return JSON.parse(new TextDecoder().decode(plaintext)) as PrefsBlobContents;
}
