// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { chatStickerActions, dmStickerOf, stickerOfDm } from "../chatStickerActions";
import type { StickerActions } from "../stickerActions";
import type { Sticker } from "../../../types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BASE = {
  hubUrl: "https://a.example", hubName: "A", joinedHubUrls: ["https://a.example"],
  sendPackSticker: async () => { throw new Error("not this hub's channel"); },
  sendSavedSticker: async () => { throw new Error("not this hub's channel"); },
} as unknown as StickerActions;

const BYTES = new Uint8Array([1, 2, 3, 4]);
async function hex(b: Uint8Array): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (x) => x.toString(16).padStart(2, "0")).join("");
}

afterEach(() => { vi.unstubAllGlobals(); });

describe("stickers in a DM (Wavvon-clients#843)", () => {
  beforeAll(async () => { await initI18n("en"); });

  it("the picker sends what it picked, with the active hub as the origin of its own packs", async () => {
    const sent = vi.fn(async () => {});
    const actions = chatStickerActions(BASE, sent);
    await actions.sendPackSticker("c1", { sha256: "ab", name: "wave" } as Sticker);
    expect(sent).toHaveBeenCalledWith({ sha256: "ab", origin_hub_url: "https://a.example", origin_hub_name: "A", name: "wave" });
    await actions.sendSavedSticker("c1", { sha256: "cd", name: "nod", origin_hub_url: "https://b.example", origin_hub_name: "B" } as never);
    expect(sent).toHaveBeenLastCalledWith({ sha256: "cd", origin_hub_url: "https://b.example", origin_hub_name: "B", name: "nod" });
  });

  it("a DM sticker carries the bytes it was sent with, and a wrong hash is refused", async () => {
    const sha = await hex(BYTES);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(BYTES, { headers: { "content-type": "image/png" } })));
    const s = await dmStickerOf({ sha256: sha, origin_hub_url: "https://a.example", origin_hub_name: "A", name: "wave" }, "https://a.example", []);
    expect(s).toMatchObject({ sha256: sha, mime: "image/png", data_b64: "AQIDBA==", name: "wave" });
    expect(stickerOfDm(s).url).toBe("data:image/png;base64,AQIDBA==");
    await expect(dmStickerOf({ sha256: "00".repeat(32), origin_hub_url: "https://a.example", origin_hub_name: "A", name: "x" }, "https://a.example", []))
      .rejects.toThrow("sticker_unavailable");
  });

});
