// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import { act, createRef } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { DmView } from "../DmView";
import { MessageAttachments } from "../../Attachments";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ME = "aa".repeat(32);
const PEER = "bb".repeat(32);

async function render(node: React.ReactNode) {
  const el = document.createElement("div");
  document.body.appendChild(el);
  await act(async () => {
    createRoot(el).render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);
  });
  return el;
}

function dm(onSendVoice?: (f: File) => Promise<void>, conflict = false) {
  return (
    <DmView
      selectedConversation={{ id: "c1", members: [ME, PEER] } as never}
      dmMessages={{ c1: [] }}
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
      onSendVoice={onSendVoice}
      security={conflict ? { peer: PEER, conflict: true, blockedDevices: [], notices: [] } : undefined}
    />
  );
}

describe("voice messages in a DM, as in a channel (Wavvon-clients#843)", () => {
  beforeAll(async () => {
    await initI18n();
  });

  it("offers the record button where the app sends voice messages, and not elsewhere", async () => {
    const hold = () => `[aria-label="${i18n.t("voice_message.hold")}"]`;
    expect((await render(dm(async () => {}))).querySelector(hold())).toBeTruthy();
    expect((await render(dm())).querySelector(hold())).toBeNull();
  });

  it("keeps the record button, disabled, while an identity conflict blocks the conversation", async () => {
    const button = (await render(dm(async () => {}, true))).querySelector<HTMLButtonElement>(`[aria-label="${i18n.t("voice_message.hold")}"]`);
    expect(button?.disabled).toBe(true);
  });

  it("plays a voice message sealed into the message, not as a download", async () => {
    const el = await render(
      <MessageAttachments items={[{ name: "voice-message-1700000000000.webm", mime: "audio/webm", data_b64: "AAAA" }]} />,
    );
    expect(el.querySelector(".voice-message audio")).toBeTruthy();
    expect(el.querySelector("a[download]")).toBeNull();
  });
});
