// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { AllianceView, stickerHub } from "../AllianceView";
import type { AllianceSharedChannel, Message } from "../../../types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CHANNEL = { channel_id: "c1", channel_name: "piazza", hub_name: "Orbita 8" } as AllianceSharedChannel;
const SHA = "ab".repeat(32);

function msg(over: Partial<Message>): Message {
  return { id: "m", channel_id: "c1", sender: "aa".repeat(32), sender_name: "Ada", content: "", created_at: 1_700_000_000, ...over } as Message;
}

describe("an alliance channel message", () => {
  beforeAll(async () => {
    await initI18n("en");
  });

  it("shows the quoted message and a sticker sent with no text, from the hub that holds it", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <AllianceView
            selectedAllianceChannel={{ alliance_id: "al1", alliance_name: "Patto", channel: CHANNEL }}
            hubUrl="https://mine.example"
            allianceMessages={[
              msg({ id: "a", content: "the answer", reply_to: { message_id: "q", sender: "bb".repeat(32), sender_name: "Bea", content_preview: "the question" } }),
              msg({ id: "s", sticker: { id: "st", name: "wave", url: `https://owner.example/stickers/${SHA}`, sha256: SHA, width: 64, height: 64, origin_hub_url: null, origin_hub_name: null, state: "ok" } }),
            ]}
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
    const quote = host.querySelector(".message-reply-preview");
    expect(quote?.textContent).toContain("Bea");
    expect(quote?.textContent).toContain("the question");
    const img = host.querySelector("img.sticker-message-img") as HTMLImageElement | null;
    expect(img?.getAttribute("src")).toContain("https://owner.example/");
    expect(img?.getAttribute("alt")).toBe("wave");
    act(() => root.unmount());
    host.remove();
  });

  it("reads a sticker path against this hub and an absolute URL against its own hub", () => {
    // A path from an older relaying hub names no hub this view knows.
    expect(stickerHub(`/stickers/${SHA}`)).toBeUndefined();
    expect(stickerHub(`https://farm.example/hub/x/stickers/${SHA}`)).toBe("https://farm.example/hub/x");
  });
});
