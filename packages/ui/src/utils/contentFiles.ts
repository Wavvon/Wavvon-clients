/** What `:name:` substitution in a message matches (MessageContent's TOKEN). */
const EMOJI_NAME_CHAR = /[\w-]/;
const EMOJI_NAME_MAX = 32;
const STICKER_NAME_MAX = 32;

/** Keeps only the characters a `:name:` token can hold, so a name typed or
 *  taken from a file is one members can actually write. */
export function cleanEmojiName(raw: string): string {
  return Array.from(raw.normalize("NFD").replace(/[̀-ͯ]/g, ""))
    .map((c) => (EMOJI_NAME_CHAR.test(c) ? c : c === " " || c === "." ? "_" : ""))
    .join("")
    .slice(0, EMOJI_NAME_MAX);
}

function stem(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, "");
}

/** An emoji's name from its file ("decollo.png" → "decollo"), made unique
 *  against `taken` with a numeric suffix, because the hub refuses a second
 *  emoji with the same name. */
export function emojiNameFromFile(fileName: string, taken: Set<string>): string {
  const base = cleanEmojiName(stem(fileName)).replace(/^_+|_+$/g, "") || "emoji";
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = `_${n}`;
    const name = base.slice(0, EMOJI_NAME_MAX - suffix.length) + suffix;
    if (!taken.has(name)) return name;
  }
}

/** A sticker's name from its file, as the pack page shows it. */
export function stickerNameFromFile(fileName: string): string {
  return (stem(fileName).trim() || fileName).slice(0, STICKER_NAME_MAX);
}

const KB = 1024;
const MB = 1024 * 1024;
const GB = 1024 * MB;

/** "512 KB", "1,4 MB", "3,2 GB" in the reader's locale. */
export function formatBytes(bytes: number, lang: string): string {
  const n = (v: number) => new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(v);
  if (bytes >= GB) return `${n(bytes / GB)} GB`;
  if (bytes >= MB) return `${n(bytes / MB)} MB`;
  return `${bytes > 0 ? Math.max(1, Math.round(bytes / KB)) : 0} KB`;
}

/** What `POST /admin/emojis` takes: at most 90 000 base64 characters. */
export const EMOJI_MAX_BYTES = 67_000;
const EMOJI_TYPES = ["image/png", "image/webp", "image/gif", "image/jpeg"];
const EMOJI_SIZE = 128;

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function redraw(file: File): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, EMOJI_SIZE / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("not_image"))), "image/png");
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("not_image"));
    };
    img.src = url;
  });
}

/** The file as the hub stores an emoji. A small PNG, WebP, GIF or JPEG goes
 *  as it is (a GIF stays animated); anything else, or anything too big, is
 *  redrawn at 128 px. Rejects with "not_image" or "too_large". */
export async function prepareEmojiImage(file: File): Promise<{ mime: string; dataB64: string }> {
  if (EMOJI_TYPES.includes(file.type) && file.size <= EMOJI_MAX_BYTES) {
    return { mime: file.type, dataB64: toBase64(new Uint8Array(await file.arrayBuffer())) };
  }
  if (!file.type.startsWith("image/")) throw new Error("not_image");
  const blob = await redraw(file);
  if (blob.size > EMOJI_MAX_BYTES) throw new Error("too_large");
  return { mime: "image/png", dataB64: toBase64(new Uint8Array(await blob.arrayBuffer())) };
}
