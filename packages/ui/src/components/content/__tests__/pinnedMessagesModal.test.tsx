// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { PinnedMessagesModal, type PinnedMessageEntry } from "../PinnedMessagesModal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function entry(id: string, content: string): PinnedMessageEntry {
  return {
    message_id: id,
    pinned_by: "ab".repeat(32),
    pinned_at: 1,
    message: { id, content, sender: "cd".repeat(32), sender_name: "Ada", created_at: 1 },
  };
}

describe("PinnedMessagesModal", () => {
  beforeAll(async () => {
    await initI18n();
  });

  it("reloads the list when pinsVersion moves (#775)", async () => {
    let pins: PinnedMessageEntry[] = [];
    let calls = 0;
    const getPins = () => {
      calls += 1;
      return Promise.resolve(pins);
    };
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const render = (version: number) =>
      root.render(
        <I18nextProvider i18n={i18n}>
          <PinnedMessagesModal
            channelName="general"
            canUnpin={false}
            getPins={getPins}
            unpinMessage={() => Promise.resolve()}
            onClose={() => {}}
            onScrollToMessage={() => {}}
            pinsVersion={version}
          />
        </I18nextProvider>,
      );

    await act(async () => render(0));
    expect(host.textContent).toContain("No pinned messages.");

    pins = [entry("m1", "pinned elsewhere")];
    await act(async () => render(1));
    expect(calls).toBe(2);
    expect(host.textContent).toContain("pinned elsewhere");

    await act(async () => root.unmount());
    host.remove();
  });
});
