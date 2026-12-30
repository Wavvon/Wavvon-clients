// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { IdentityRecoveryPage } from "../IdentityRecoveryPage";
import type { RecoverySetupActions } from "../RecoverySetupWizard";
import { identityNeedsAttention, type IdentityStatus } from "../../../identityTypes";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(async () => {
  await initI18n();
  await i18n.changeLanguage("en");
});

function status(homeHubs: string[] | null): IdentityStatus {
  return {
    identityId: "id",
    isMaster: true,
    deviceLabel: "Laptop",
    masterLabel: "Laptop",
    homeHubs,
    policy: {
      threshold: 2,
      waitDays: 7,
      issuedAt: 1,
      homeHubs: ["https://b.example", "https://a.example"],
      guardians: [
        { factorId: "t", kind: "totp", label: "App" },
        { factorId: "p", kind: "passkey", label: "Key", passkeyHubs: ["https://b.example"] },
      ],
    },
    reviewPending: false,
    recoveries: [],
    notices: [],
    approvals: [],
  };
}

async function render(s: IdentityStatus): Promise<{ text: string; done: () => void }> {
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <IdentityRecoveryPage status={s} joined={[]} actions={{} as RecoverySetupActions} />
      </I18nextProvider>,
    );
  });
  return { text: host.textContent ?? "", done: () => root.unmount() };
}

describe("a passkey on the identity page", () => {
  it("offers to register it on a home hub added since", async () => {
    const r = await render(status(["https://b.example", "https://a.example"]));
    expect(r.text).toContain(i18n.t("identity.wizard.passkey.extend"));
    r.done();
  });

  it("offers nothing to extend when only a hub that left holds it", async () => {
    const r = await render(status(["https://a.example"]));
    expect(r.text).not.toContain(i18n.t("identity.wizard.passkey.extend"));
    r.done();
  });
});

describe("the home hubs on the identity page", () => {
  it("read as loading at first, and as a failure only when still unread", async () => {
    vi.useFakeTimers();
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <IdentityRecoveryPage status={status(null)} joined={[]} actions={{} as RecoverySetupActions} />
        </I18nextProvider>,
      );
    });
    expect(host.textContent).not.toContain(i18n.t("identity.page.hubs_unknown"));
    expect(host.textContent).toContain(i18n.t("modal.loading"));
    await act(async () => {
      vi.advanceTimersByTime(3000);
    });
    expect(host.textContent).toContain(i18n.t("identity.page.hubs_unknown"));
    root.unmount();
    vi.useRealTimers();
  });
});

describe("the wizard while a home hub goes down", () => {
  it("stays open with what was done so far", async () => {
    const host = document.createElement("div");
    const root = createRoot(host);
    const show = (s: IdentityStatus) =>
      act(async () => {
        root.render(
          <I18nextProvider i18n={i18n}>
            <IdentityRecoveryPage status={s} joined={[]} actions={{ adminHubs: async () => [], dropTotps: () => {} } as unknown as RecoverySetupActions} />
          </I18nextProvider>,
        );
      });
    const known = status(["https://b.example", "https://a.example"]);
    known.policy!.saveAgain = true;
    await show(known);
    const open = [...host.querySelectorAll("button")].find((b) => b.textContent === i18n.t("identity.page.review"))!;
    await act(async () => open.click());
    const wizard = host.querySelector("[role=dialog]");
    expect(wizard).not.toBeNull();
    await show(status(null));
    expect(host.querySelector("[role=dialog]")).toBe(wizard);
    root.unmount();
  });
});

describe("guardians the control chain does not carry", () => {
  it("ask to be saved again, and light the attention dot", async () => {
    const s = status(["https://b.example", "https://a.example"]);
    const text = i18n.t("identity.page.save_again");
    const before = await render(s);
    expect(before.text).not.toContain(text);
    expect(identityNeedsAttention(s)).toBe(false);
    before.done();
    s.policy!.saveAgain = true;
    const after = await render(s);
    expect(after.text).toContain(text);
    expect(identityNeedsAttention(s)).toBe(true);
    after.done();
  });
});
