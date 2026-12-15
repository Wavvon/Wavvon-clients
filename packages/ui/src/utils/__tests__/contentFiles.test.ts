import { describe, expect, it } from "vitest";
import { cleanEmojiName, emojiNameFromFile, formatBytes, stickerNameFromFile } from "../contentFiles";

describe("emojiNameFromFile", () => {
  it("takes the name from the file", () => {
    expect(emojiNameFromFile("decollo.png", new Set())).toBe("decollo");
  });

  it("keeps only what a :name: token can hold", () => {
    expect(emojiNameFromFile("Città di notte!.webp", new Set())).toBe("Citta_di_notte");
    expect(emojiNameFromFile("🚀.png", new Set())).toBe("emoji");
  });

  it("does not repeat a name the hub already has", () => {
    expect(emojiNameFromFile("razzo.png", new Set(["razzo"]))).toBe("razzo_2");
    expect(emojiNameFromFile("razzo.png", new Set(["razzo", "razzo_2"]))).toBe("razzo_3");
  });

  it("stays within 32 characters with its suffix", () => {
    const long = "a".repeat(40);
    const name = emojiNameFromFile(`${long}.png`, new Set(["a".repeat(32)]));
    expect(name.length).toBe(32);
    expect(name.endsWith("_2")).toBe(true);
  });
});

describe("cleanEmojiName", () => {
  it("drops characters a message could not match", () => {
    expect(cleanEmojiName("piano di:volo")).toBe("piano_divolo");
  });
});

describe("stickerNameFromFile", () => {
  it("keeps spaces, drops the extension", () => {
    expect(stickerNameFromFile("piano di volo.gif")).toBe("piano di volo");
  });
});

describe("formatBytes", () => {
  it("writes sizes the way the pages say them", () => {
    expect(formatBytes(512 * 1024, "it")).toBe("512 KB");
    expect(formatBytes(1.4 * 1024 * 1024, "it")).toBe("1,4 MB");
    expect(formatBytes(3.2 * 1024 ** 3, "it")).toBe("3,2 GB");
    expect(formatBytes(10 * 1024 ** 3, "en")).toBe("10 GB");
    expect(formatBytes(0, "it")).toBe("0 KB");
  });
});
