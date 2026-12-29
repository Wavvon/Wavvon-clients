// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { IdentityNoticesBar } from "../IdentityBanners";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(async () => {
  await initI18n();
  await i18n.changeLanguage("en");
});

describe("IdentityNoticesBar: a recovery waiting for a hub's admins", () => {
  it("names the hub and opens its queue", async () => {
    const onOpen = vi.fn();
    const onDismiss = vi.fn();
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <IdentityNoticesBar
            notices={[{ id: "n1", kind: "recovery_admin_pending", hubId: "hub-a", hubName: "Ritrovo" }]}
            onDismiss={onDismiss}
            onOpenGuardians={() => {}}
            onRemoveAccount={() => {}}
            onOpenRecoveryQueue={onOpen}
          />
        </I18nextProvider>,
      );
    });
    expect(host.textContent).toContain("A recovery names the admins of Ritrovo as guardian");
    const button = [...host.querySelectorAll("button")].find((b) => b.textContent === "Open requests");
    expect(button).toBeTruthy();
    await act(async () => button!.click());
    expect(onOpen).toHaveBeenCalledWith("hub-a");
    expect(onDismiss).toHaveBeenCalledWith("n1");
    root.unmount();
  });
});
