// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import { act, createRef } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { ChannelComposer } from "../ChannelComposer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("a composer on a hub that cannot do it here (Wavvon-clients#1097)", () => {
  beforeAll(async () => { await initI18n("en"); });

  it("shows attach, poll, stickers and voice messages disabled with the reason, not hidden", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    await act(async () => {
      createRoot(host).render(
        <I18nextProvider i18n={i18n}>
          <ChannelComposer
            channelName="allied-chat" activeHubUrl="https://here.example" inputText="" replyTarget={null}
            users={[]} messageInputRef={createRef<HTMLInputElement>()}
            onInputTextChange={() => {}} onKeyDown={() => {}} onSend={() => {}} onPingTyping={() => {}} onSetReplyTarget={() => {}}
            unsupportedReason="Too old"
          />
        </I18nextProvider>,
      );
    });
    const sticker = host.querySelector(`[aria-label="${i18n.t("stickers.picker.open")}"]`) as HTMLButtonElement;
    expect(sticker.disabled).toBe(true);
    expect(sticker.title).toBe("Too old");
    const voice = host.querySelector(`[aria-label="${i18n.t("voice_message.hold")}"]`) as HTMLButtonElement;
    expect(voice.disabled).toBe(true);
    expect(voice.title).toBe("Too old");
    await act(async () => { (host.querySelector(`[aria-label="${i18n.t("composer.more_actions")}"]`) as HTMLButtonElement).click(); });
    const items = [...host.querySelectorAll(".composer-more-item")] as HTMLButtonElement[];
    expect(items.map((b) => [b.disabled, b.title])).toEqual([[true, "Too old"], [true, "Too old"]]);
  });

  it("disables all of it, with the reason, for someone who may not write here", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    await act(async () => {
      createRoot(host).render(
        <I18nextProvider i18n={i18n}>
          <ChannelComposer
            channelName="officers" activeHubUrl="https://here.example" inputText="half a thought" replyTarget={null}
            users={[]} messageInputRef={createRef<HTMLInputElement>()} attach={{ add: () => {}, count: 0 }}
            onInputTextChange={() => {}} onKeyDown={() => {}} onSend={() => {}} onPingTyping={() => {}} onSetReplyTarget={() => {}}
            onShowPollComposer={() => {}} onSendVoice={async () => {}} disabledReason="No permission"
          />
        </I18nextProvider>,
      );
    });
    const input = host.querySelector("input[type=text]") as HTMLInputElement;
    expect([input.disabled, input.placeholder, input.value]).toEqual([true, "No permission", "half a thought"]);
    expect([...host.querySelectorAll("button")].filter((b) => !b.disabled).map((b) => b.getAttribute("aria-label"))).toEqual([i18n.t("composer.more_actions")]);
  });
});
