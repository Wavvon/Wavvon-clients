// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { chatStickerActions, dmStickerOf, stickerOfDm } from "../chatStickerActions";
import type { StickerActions } from "../stickerActions";
import type { Sticker } from "../../../types";
import { AllianceView } from "../../content/AllianceView";
import type { AllianceSharedChannel, Message } from "../../../types";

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

describe("stickers in a DM and in an alliance channel (Wavvon-clients#843)", () => {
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

  it("an alliance sticker read through this hub loads from this hub", async () => {
    const msg = {
      id: "m1", channel_id: "c1", sender: "k", sender_name: "Ada", content: "", created_at: 1,
      sticker: { id: "s1", name: "wave", sha256: "ab", url: "/alliances/al1/stickers/ab", width: 0, height: 0, state: "ok" },
    } as unknown as Message;
    const host = document.createElement("div");
    document.body.appendChild(host);
    await act(async () => {
      createRoot(host).render(
        <I18nextProvider i18n={i18n}>
          <AllianceView
            selectedAllianceChannel={{ alliance_id: "al1", alliance_name: "Patto", channel: { channel_id: "c1", channel_name: "piazza", hub_name: "B" } as AllianceSharedChannel }}
            allianceMessages={[msg]}
            hubUrl="https://a.example/"
            inputText=""
            knownDisplayNames={new Set()}
            myDisplayName={null}
            onInputTextChange={() => {}}
            onSendAllianceMessage={() => {}}
            onOpenImage={() => {}}
            scrollback={{ ref: { current: null }, onScroll: () => {} }}
          />
        </I18nextProvider>,
      );
    });
    expect((host.querySelector(".sticker-message-img") as HTMLImageElement).getAttribute("src")).toBe("https://a.example/alliances/al1/stickers/ab");
  });
});
