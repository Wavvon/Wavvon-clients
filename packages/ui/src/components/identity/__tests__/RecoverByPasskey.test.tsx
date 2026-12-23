// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { RecoverIdentityFlow, type RecoverActions } from "../RecoverIdentityFlow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(async () => {
  await initI18n();
  await i18n.changeLanguage("en");
});

const ID = "ab".repeat(32);

function actions(over: Partial<RecoverActions>): RecoverActions {
  const none = () => Promise.reject(new Error("not used"));
  return {
    openBackup: none, findByPhrase: none, start: none, provePhrase: none, proveTotp: none,
    openPasskeyPage: none, refresh: none, complete: none, otherGuardians: none, abandon: none,
    passkeyLookupAvailable: async () => true,
    startPasskeyLookup: async () => "lk1",
    readPasskeyLookup: async () => null,
    ...over,
  };
}

async function mount(a: RecoverActions, keepFakeTimers = false) {
  vi.useFakeTimers();
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <RecoverIdentityFlow actions={a} attempt={null} defaultDeviceLabel="Test" onBack={() => {}} onDone={() => {}} />
      </I18nextProvider>,
    );
  });
  const hub = host.querySelector<HTMLInputElement>('input[type="url"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(hub, "https://home.example");
    hub.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { await vi.advanceTimersByTimeAsync(500); });
  if (!keepFakeTimers) vi.useRealTimers();
  const passkeyRadio = () => [...host.querySelectorAll<HTMLLabelElement>(".recovery-choice")].find((l) => l.textContent?.includes("With a passkey"))!.querySelector("input")!;
  const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === text);
  return { host, root, passkeyRadio, button };
}

describe("recovering an identity with a passkey", () => {
  it("opens the hub's page, then offers the identity it found", async () => {
    let found: string[] | null = null;
    const start = vi.fn(async () => "lk1");
    const { host, root, passkeyRadio, button } = await mount(actions({ startPasskeyLookup: start, readPasskeyLookup: async () => found }));
    expect(passkeyRadio().disabled).toBe(false);
    await act(async () => passkeyRadio().click());
    await act(async () => button("Open the passkey page")!.click());
    expect(start).toHaveBeenCalledWith("https://home.example");
    // A passkey that named nobody: the page stays open for another try.
    await act(async () => button("I've used my passkey")!.click());
    expect(host.textContent).toContain("has not found an identity yet");
    found = [ID];
    await act(async () => button("I've used my passkey")!.click());
    expect(host.querySelector(".recovery-hub-list code")).toBeTruthy();
    expect(button("Start the recovery") ?? [...host.querySelectorAll(".recovery-hub-list button")][0]).toBeTruthy();
    root.unmount();
  });

  it("is disabled, with the reason, on a hub that cannot find an identity by passkey", async () => {
    const { host, root, passkeyRadio } = await mount(actions({ passkeyLookupAvailable: async () => false }));
    expect(passkeyRadio().disabled).toBe(true);
    expect(host.textContent).toContain("this hub can't find an identity by a passkey");
    root.unmount();
  });

  it("says a hub that does not answer is unreachable, and asks it again", async () => {
    let up = false;
    const available = vi.fn(async () => { if (!up) throw new Error("connection refused"); return true; });
    const { host, root, passkeyRadio } = await mount(actions({ passkeyLookupAvailable: available }), true);
    expect(passkeyRadio().disabled).toBe(true);
    expect(host.textContent).toContain("this hub does not answer");
    expect(host.textContent).not.toContain("can't find an identity by a passkey");
    up = true;
    await act(async () => { await vi.advanceTimersByTimeAsync(5500); });
    // The retry renders, then asks again on its own timer.
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    vi.useRealTimers();
    expect(available.mock.calls.length).toBeGreaterThan(1);
    expect(passkeyRadio().disabled).toBe(false);
    root.unmount();
  });
});
