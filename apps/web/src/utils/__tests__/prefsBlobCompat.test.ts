import { describe, it, expect } from "vitest";
import { decryptPrefsBlob } from "@wavvon/sdk";
import { hexToBytes } from "@wavvon/core";

// A ciphertext produced by the desktop shell's encrypt_prefs (HKDF-SHA256 key,
// AES-256-GCM, nonce[12] || ciphertext+tag) for the fixed entropy 0x01..0x20.
// Blobs written before the SDK took over the web's sync use the same layout, so
// this is what every existing blob must keep opening as.
const BLOB_KEY_HEX = "1b9b7050c27e40bccaef1efec2981dfc4b676093619782655a5427c1d08eaedd";
const BLOB_CIPHERTEXT_HEX =
  "00000000000000000000000065338dfb57de69d2d7dee5cbd93fefba9e93f9e4f966cf6909f30bd96b29b6ee9b597cc02040ccfab8729f3cc8a3d906c91007fb07cbbf2660413dfc7256156cf27e73b271f16acf6b8ce6472e28141800ecdc62";

describe("prefs blobs written before the SDK", () => {
  it("still decrypt", () => {
    expect(decryptPrefsBlob(BLOB_CIPHERTEXT_HEX, hexToBytes(BLOB_KEY_HEX))).toEqual({
      blocked_users: ["abc123"],
      voice_settings: { vad_threshold: 0.05 },
    });
  });

  it("are refused under another key, and when truncated", () => {
    expect(() => decryptPrefsBlob(BLOB_CIPHERTEXT_HEX, hexToBytes("ff".repeat(32)))).toThrow();
    expect(() => decryptPrefsBlob("00", hexToBytes(BLOB_KEY_HEX))).toThrow();
  });
});
