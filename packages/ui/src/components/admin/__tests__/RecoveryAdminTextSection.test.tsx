// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { DraftProvider, useDraftRegistry, type DraftState } from "../../settings/SettingsDraft";
import { RecoveryAdminTextSection } from "../RecoveryAdminTextSection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let draft: DraftState;

function Harness({ children }: { children: ReactNode }) {
  const reg = useDraftRegistry();
  draft = reg.state;
  return <DraftProvider value={reg.register}>{children}</DraftProvider>;
}

function type(area: HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, value);
  area.dispatchEvent(new Event("input", { bubbles: true }));
}

async function mount(get: () => Promise<string | null>, save: (t: string) => Promise<void>) {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <Harness>
          <RecoveryAdminTextSection actions={{ get, save }} />
        </Harness>
      </I18nextProvider>,
    );
  });
  return { host, root, area: host.querySelector("textarea")! };
}

describe("Hub admin: how the admins decide as a recovery guardian", () => {
  beforeAll(async () => {
    await initI18n("en");
  });

  it("loads the hub's text, saves an edit trimmed, and clears with an empty one", async () => {
    const save = vi.fn(async () => undefined);
    const { host, root, area } = await mount(async () => "We call you.", save);
    expect(area.value).toBe("We call you.");
    expect(draft.dirty).toBe(false);
    await act(async () => type(area, "  We call you, then ask two questions.\n"));
    expect(draft.dirty).toBe(true);
    await act(async () => draft.onSave());
    expect(save).toHaveBeenLastCalledWith("We call you, then ask two questions.");
    expect(draft.dirty).toBe(false);
    await act(async () => type(area, ""));
    await act(async () => draft.onSave());
    expect(save).toHaveBeenLastCalledWith("");
    act(() => root.unmount());
    host.remove();
  });

  it("refuses a text over the hub's limit before sending it", async () => {
    const save = vi.fn(async () => undefined);
    const { host, root, area } = await mount(async () => null, save);
    expect(area.value).toBe("");
    await act(async () => type(area, "è".repeat(1001)));
    expect(host.textContent).toContain("1001 / 1000");
    await act(async () => draft.onSave());
    expect(save).not.toHaveBeenCalled();
    expect(draft.error).toContain("1000");
    act(() => root.unmount());
    host.remove();
  });
});
