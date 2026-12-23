// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { StickerPicker } from "../StickerPicker";
import type { StickerActions } from "../stickerActions";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ALLY = { sha256: "ab", name: "apple", origin_hub_url: "https://ally.example", origin_hub_name: "Ally", saved_at: 1 };

describe("a saved sticker from a hub the user never joined (Wavvon-clients#1092)", () => {
  beforeAll(async () => { await initI18n("en"); });

  it("asks this hub to hold it when its image is missing, then loads it again", async () => {
    const hold = vi.fn(async () => {});
    const actions = {
      hubUrl: "https://here.example", hubName: "Here", joinedHubUrls: ["https://here.example"],
      listPacks: async () => [], sendPackSticker: async () => {}, sendSavedSticker: async () => {},
      addToPack: async () => {}, hold, canManagePacks: false, canUseExternal: true,
      collection: { stickers: [ALLY], editable: true, status: "ready", save: async () => {}, remove: async () => {} },
    } as unknown as StickerActions;
    const host = document.createElement("div");
    document.body.appendChild(host);
    await act(async () => {
      createRoot(host).render(<I18nextProvider i18n={i18n}><StickerPicker channelId="c1" actions={actions} onError={() => {}} /></I18nextProvider>);
    });
    await act(async () => { (host.querySelector(`[aria-label="${i18n.t("stickers.picker.open")}"]`) as HTMLButtonElement).click(); });
    const img = () => document.querySelector(".sticker-cell-img") as HTMLImageElement;
    expect(img().getAttribute("src")).toBe("https://here.example/stickers/ab");
    await act(async () => { img().dispatchEvent(new Event("error")); });
    expect(hold).toHaveBeenCalledWith(ALLY);
    expect(img().getAttribute("src")).toBe("https://here.example/stickers/ab?held=1");
    await act(async () => { img().dispatchEvent(new Event("error")); });
    expect(hold).toHaveBeenCalledTimes(1);
  });
});

describe("a refused sticker send (Wavvon-clients#1096)", () => {
  beforeAll(async () => { await initI18n("en"); });

  it("shows the refusal in the picker, naming the missing permission", async () => {
    const actions = {
      hubUrl: "https://here.example", hubName: "Here", joinedHubUrls: ["https://here.example"],
      listPacks: async () => [], sendPackSticker: async () => {},
      sendSavedSticker: async () => { throw Object.assign(new Error("Missing permission: messages.send"), { status: 403 }); },
      addToPack: async () => {}, canManagePacks: false, canUseExternal: true,
      collection: { stickers: [{ ...ALLY, origin_hub_url: "https://here.example" }], editable: true, status: "ready", save: async () => {}, remove: async () => {} },
    } as unknown as StickerActions;
    const onError = vi.fn();
    const host = document.createElement("div");
    document.body.appendChild(host);
    await act(async () => {
      createRoot(host).render(<I18nextProvider i18n={i18n}><StickerPicker channelId="c1" actions={actions} onError={onError} /></I18nextProvider>);
    });
    await act(async () => { (host.querySelector(`[aria-label="${i18n.t("stickers.picker.open")}"]`) as HTMLButtonElement).click(); });
    await act(async () => { (host.querySelector(".sticker-cell-btn") as HTMLElement).click(); });
    const alert = host.querySelector(".sticker-picker-refusal");
    expect(alert?.textContent).toContain("permission");
    expect(onError).toHaveBeenCalledWith(alert?.textContent);
  });

  it("names the missing permission when the desktop shell hands it on without a status", async () => {
    const actions = {
      hubUrl: "https://here.example", hubName: "Here", joinedHubUrls: ["https://here.example"],
      listPacks: async () => [], sendPackSticker: async () => {},
      sendSavedSticker: async () => { throw "Missing permission: messages.send"; },
      addToPack: async () => {}, canManagePacks: false, canUseExternal: true,
      collection: { stickers: [{ ...ALLY, origin_hub_url: "https://here.example" }], editable: true, status: "ready", save: async () => {}, remove: async () => {} },
    } as unknown as StickerActions;
    const onError = vi.fn();
    const host = document.createElement("div");
    document.body.appendChild(host);
    await act(async () => {
      createRoot(host).render(<I18nextProvider i18n={i18n}><StickerPicker channelId="c1" actions={actions} onError={onError} /></I18nextProvider>);
    });
    await act(async () => { (host.querySelector(`[aria-label="${i18n.t("stickers.picker.open")}"]`) as HTMLButtonElement).click(); });
    await act(async () => { (host.querySelector(".sticker-cell-btn") as HTMLElement).click(); });
    const alert = host.querySelector(".sticker-picker-refusal");
    expect(alert?.textContent).toContain("permission");
    expect(onError).toHaveBeenCalledWith(alert?.textContent);
  });
});
