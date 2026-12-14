// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import type { AttachmentSettings } from "../../../types";
import { DraftProvider, useDraftRegistry, type DraftState } from "../../settings/SettingsDraft";
import { AttachmentSettingsSection } from "../AttachmentSettingsSection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let draft: DraftState;

function Harness({ children }: { children: ReactNode }) {
  const reg = useDraftRegistry();
  draft = reg.state;
  return <DraftProvider value={reg.register}>{children}</DraftProvider>;
}

const base: AttachmentSettings = {
  max_attachments_per_message: 10,
  attachments_cap_bytes: 1024 ** 3,
  attachments_warn_percent: 80,
  attachments_retention_days: 0,
  attachments_usage: { used_bytes: 0, cap_bytes: 1024 ** 3, warning: false, evictions: 0 },
};

function choose(select: HTMLSelectElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, value);
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("Attachments: the read-back after Save", () => {
  beforeAll(async () => {
    await initI18n("en");
  });

  it("keeps an edit made while the save was in flight", async () => {
    let held = { ...base };
    let release: () => void = () => {};
    const actions = {
      getSettings: () => Promise.resolve({ ...held }),
      saveSettings: (patch: Partial<AttachmentSettings>) =>
        new Promise<void>((r) => { release = () => { held = { ...held, ...patch }; r(); }; }),
    };
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <Harness>
            <AttachmentSettingsSection actions={actions} maxAttachmentBytes={0} onMaxAttachmentBytesChange={() => {}} />
          </Harness>
        </I18nextProvider>,
      );
    });
    const select = host.querySelector("#attachment-retention") as HTMLSelectElement;
    await act(async () => choose(select, "90"));
    await act(async () => draft.onSave());
    // Saving: the admin changes the select again before the hub has answered.
    await act(async () => choose(select, "0"));
    await act(async () => release());
    expect(select.value).toBe("0");
    expect(draft.dirty).toBe(true);
    act(() => root.unmount());
    host.remove();
  });
});
