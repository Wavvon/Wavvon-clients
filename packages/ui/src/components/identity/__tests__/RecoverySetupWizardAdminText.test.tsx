// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { RecoverySetupWizard, type RecoverySetupActions } from "../RecoverySetupWizard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

describe("choosing a hub's admins as guardian", () => {
  it("shows each hub's own text on how its admins decide, and nothing for a hub without one", async () => {
    const actions = {
      dropTotps: vi.fn(),
      adminHubs: vi.fn(async () => [
        { url: "https://a.example", text: "We call you on the number in your profile." },
        { url: "https://b.example", text: null },
      ]),
      passkeyHubs: vi.fn(async () => []),
      friendUnavailable: "",
    } as unknown as RecoverySetupActions;
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <RecoverySetupWizard
          identityId="id"
          joined={[]}
          homeHubs={["https://a.example", "https://b.example", "https://c.example"]}
          policy={{ threshold: 1, waitDays: 7, homeHubs: ["https://a.example", "https://b.example", "https://c.example"], issuedAt: 0, guardians: [] }}
          start="guardians"
          actions={actions}
          onClose={() => undefined}
        />,
      );
    });
    await flush();
    const card = [...host.querySelectorAll<HTMLButtonElement>(".recovery-kind-card")].find((b) => b.textContent?.includes("identity.wizard.card.admin.title"))!;
    act(() => card.click());
    const rows = [...host.querySelectorAll(".recovery-hub-list li")];
    expect(rows).toHaveLength(3);
    expect(rows[0]!.querySelector(".recovery-admin-text")!.textContent).toBe("We call you on the number in your profile.");
    expect(rows[1]!.querySelector(".recovery-admin-text")).toBeNull();
    expect(rows[1]!.querySelector("button")!.disabled).toBe(false);
    expect(rows[2]!.querySelector(".recovery-admin-text")).toBeNull();
    expect(rows[2]!.textContent).toContain("identity.wizard.admin.not_offered");
    expect(rows[2]!.querySelector("button")!.disabled).toBe(true);
    root.unmount();
  });
});
