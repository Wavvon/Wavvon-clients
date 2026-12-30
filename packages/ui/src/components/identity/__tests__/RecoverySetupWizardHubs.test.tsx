// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import { RecoverySetupWizard, type RecoverySetupActions } from "../RecoverySetupWizard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(async () => {
  await initI18n();
  await i18n.changeLanguage("en");
});

describe("the wizard after a home hub left the list", () => {
  it("counts a passkey on the hubs that are left and drops the admin guardian of the one that went", async () => {
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RecoverySetupWizard
            identityId="id"
            joined={[{ url: "https://b.example", name: "B" }]}
            homeHubs={["https://b.example"]}
            policy={{
              threshold: 2,
              waitDays: 7,
              issuedAt: 1,
              homeHubs: ["https://a.example", "https://b.example"],
              guardians: [
                { factorId: "t", kind: "totp", label: "App" },
                { factorId: "p", kind: "passkey", label: "Key", passkeyHubs: ["https://a.example", "https://b.example"] },
                { factorId: "x", kind: "admin", adminHubUrl: "https://a.example" },
              ],
            }}
            start="guardians"
            actions={{ adminHubs: async () => [], dropTotps: () => {}, passkeyHubs: async () => [] } as unknown as RecoverySetupActions}
            onClose={() => undefined}
          />
        </I18nextProvider>,
      );
    });
    const text = host.textContent ?? "";
    expect(text).toContain("registered on 1 of 1 home hubs");
    expect(text).not.toContain("2 of 1");
    expect(host.querySelectorAll(".recovery-guardian-list li").length).toBe(2);
    root.unmount();
  });

  it("opens the passkey registration on the new home hubs straight away when asked", async () => {
    const host = document.createElement("div");
    const root = createRoot(host);
    const extended: string[] = [];
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RecoverySetupWizard
            identityId="id"
            joined={[{ url: "https://a.example", name: "A" }, { url: "https://b.example", name: "B" }]}
            homeHubs={["https://a.example", "https://b.example"]}
            policy={{
              threshold: 1,
              waitDays: 7,
              issuedAt: 1,
              homeHubs: ["https://a.example"],
              guardians: [{ factorId: "p", kind: "passkey", label: "Key", passkeyHubs: ["https://a.example"] }],
            }}
            start="guardians"
            extend="p"
            actions={{ adminHubs: async () => [], dropTotps: () => {}, passkeyHubs: async () => [], extendPasskey: async (id: string) => void extended.push(id) } as unknown as RecoverySetupActions}
            onClose={() => undefined}
          />
        </I18nextProvider>,
      );
    });
    expect(extended).toEqual(["p"]);
    expect(host.textContent ?? "").toContain("b.example");
    root.unmount();
  });
});
