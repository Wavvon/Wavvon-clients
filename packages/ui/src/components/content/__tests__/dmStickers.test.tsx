// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import { act, createRef } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { DmView } from "../DmView";
import type { DmMessage } from "../../../types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ME = "aa".repeat(32);
const PEER = "bb".repeat(32);

describe("a sticker in a DM (Wavvon-clients#843)", () => {
  beforeAll(async () => { await initI18n("en"); });

  it("shows the sticker from the bytes sealed in the message, and not its fallback text", async () => {
    const msg = {
      id: "m1", conversation_id: "c1", sender: PEER, content: "🏷️ Sticker: wave", created_at: 1,
      sticker: { name: "wave", mime: "image/png", data_b64: "AQIDBA==", sha256: "ab", origin_hub_url: "https://a.example", origin_hub_name: "A" },
    } as unknown as DmMessage;
    const el = document.createElement("div");
    document.body.appendChild(el);
    await act(async () => {
      createRoot(el).render(
        <I18nextProvider i18n={i18n}>
          <DmView
            selectedConversation={{ id: "c1", members: [ME, PEER] } as never}
            dmMessages={{ c1: [msg] }}
            publicKey={ME}
            blockedUsers={new Set()}
            users={[]}
            knownDisplayNames={new Set()}
            myDisplayName="Me"
            pendingAttachments={[]}
            inputText=""
            dmTypingByKey={{}}
            messagesEndRef={createRef()}
            onSetPendingAttachments={() => {}}
            onAttachFiles={() => {}}
            onInputTextChange={() => {}}
            onPingDmTyping={() => {}}
            onSendDm={() => {}}
            onOpenImage={() => {}}
          />
        </I18nextProvider>,
      );
    });
    expect((el.querySelector(".sticker-message-img") as HTMLImageElement).getAttribute("src")).toBe("data:image/png;base64,AQIDBA==");
    expect(el.textContent).not.toContain("🏷️ Sticker: wave");
  });
});
