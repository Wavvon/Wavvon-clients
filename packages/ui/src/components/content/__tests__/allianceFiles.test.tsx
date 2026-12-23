// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { AllianceView } from "../AllianceView";
import type { AllianceSharedChannel } from "../../../types";
import type { PendingFilesState } from "../../../hooks/usePendingFiles";
import { sendToAllianceChannel } from "../../../utils/allianceSend";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CHANNEL = { channel_id: "c1", channel_name: "piazza", hub_name: "Orbita 8" } as AllianceSharedChannel;
const FILES: PendingFilesState = {
  files: [], add: () => {}, remove: () => {}, toggleAsFile: () => {},
  take: () => ({ files: [], sent: () => {}, putBack: () => {} }),
};

async function mount(files?: PendingFilesState, onSendVoice?: (f: File) => Promise<void>) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  await act(async () => {
    createRoot(host).render(
      <I18nextProvider i18n={i18n}>
        <AllianceView
          selectedAllianceChannel={{ alliance_id: "al1", alliance_name: "Patto", channel: CHANNEL }}
          allianceMessages={[]}
          inputText=""
          knownDisplayNames={new Set()}
          myDisplayName={null}
          onInputTextChange={() => {}}
          onSendAllianceMessage={() => {}}
          onOpenImage={() => {}}
          scrollback={{ ref: { current: null }, onScroll: () => {} }}
          files={files}
          onSendVoice={onSendVoice}
        />
      </I18nextProvider>,
    );
  });
  return host;
}

describe("files and voice messages in an alliance channel (Wavvon-clients#843)", () => {
  beforeAll(async () => { await initI18n("en"); });

  it("offers attaching and recording where the hubs carry files, and shows attaching disabled elsewhere", async () => {
    const hold = `[aria-label="${i18n.t("voice_message.hold")}"]`;
    const more = `[aria-label="${i18n.t("composer.more_actions")}"]`;
    const withFiles = await mount(FILES, async () => {});
    await act(async () => { (withFiles.querySelector(more) as HTMLButtonElement).click(); });
    expect(withFiles.textContent).toContain(i18n.t("composer.attach"));
    expect(withFiles.querySelector(hold)).toBeTruthy();
    const without = await mount();
    const btn = without.querySelector(more) as HTMLButtonElement | null;
    if (btn) await act(async () => { btn.click(); });
    // Disabled with the reason, not hidden (Wavvon-clients#1097).
    const attach = [...without.querySelectorAll(".composer-more-item")].find((b) => b.textContent?.includes(i18n.t("composer.attach"))) as HTMLButtonElement;
    expect(attach.disabled).toBe(true);
    expect(attach.title).toBe(i18n.t("errors.hub_too_old"));
    const voice = without.querySelector(hold) as HTMLButtonElement;
    expect(voice.disabled).toBe(true);
    expect(voice.title).toBe(i18n.t("errors.hub_too_old"));
  });

  it("sends a message with files and no text", async () => {
    const send = vi.fn(async () => {});
    const res = await sendToAllianceChannel({ send, refresh: async () => [], onError: () => {} }, "  ", true);
    expect(res.ok).toBe(true);
    expect(send).toHaveBeenCalledWith("");
  });
});

describe("a voice message's waveform source", () => {
  it("reads a hub's own upload and an allied one through the alliance route", async () => {
    const { voiceUpload } = await import("../../../utils/voiceMessage");
    expect(voiceUpload("/uploads/u%201")).toEqual({ id: "u 1" });
    expect(voiceUpload("/alliances/al1/uploads/u2")).toEqual({ allianceId: "al1", id: "u2" });
    expect(voiceUpload("https://elsewhere/uploads/u3")).toBeNull();
  });
});
