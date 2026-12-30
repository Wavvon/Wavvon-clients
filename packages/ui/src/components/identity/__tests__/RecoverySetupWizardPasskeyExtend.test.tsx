// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { RecoverySetupWizard, type RecoverySetupActions, type SetupState } from "../RecoverySetupWizard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

describe("a passkey guardian and a home hub added since", () => {
  it("is registered on the new hub only, keeping the factor, and stays one guardian", async () => {
    const actions = {
      extendPasskey: vi.fn(async () => undefined),
      registerPasskey: vi.fn(async () => undefined),
      passkeyHubs: vi.fn(async () => ["https://b.example"]),
      dropTotps: vi.fn(),
      adminHubs: vi.fn(async () => []),
      friendUnavailable: "",
    } as unknown as RecoverySetupActions;
    const host = document.createElement("div");
    document.body.appendChild(host);
    let left: SetupState | null = null;
    let root = createRoot(host);
    const draw = (resume?: SetupState) => act(async () => {
      root.render(
        <RecoverySetupWizard
          identityId="id"
          joined={[]}
          homeHubs={["https://a.example", "https://b.example"]}
          policy={{
            threshold: 2,
            waitDays: 7,
            homeHubs: ["https://a.example", "https://b.example"],
            issuedAt: 0,
            guardians: [{ factorId: "pk1", kind: "passkey", label: "YubiKey", passkeyHubs: ["https://a.example"] }],
          }}
          start="guardians"
          actions={actions}
          resume={resume}
          onState={(state) => { left = state; }}
          onClose={() => undefined}
        />,
      );
    });
    await draw();
    const button = (label: string) =>
      [...host.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === label)!;
    act(() => button("identity.wizard.passkey.extend").click());
    await flush();
    expect(actions.extendPasskey).toHaveBeenCalledWith("pk1");
    const offered = [...host.querySelectorAll(".recovery-hub-list li")].map((li) => li.textContent);
    expect(offered).toHaveLength(1);
    expect(offered[0]).toContain("b.example");
    expect(button("identity.wizard.next").disabled).toBe(true);
    act(() => button("identity.wizard.passkey.check").click());
    await flush();
    // Left here and found again, with the passkey just registered.
    act(() => root.unmount());
    root = createRoot(host);
    await draw(left!);
    expect(actions.extendPasskey).toHaveBeenCalledTimes(1);
    act(() => button("identity.wizard.next").click());
    const rows = [...host.querySelectorAll(".recovery-guardian-list li")];
    expect(rows).toHaveLength(1);
    expect(rows[0]!.textContent).toContain("YubiKey");
    expect(host.textContent).not.toContain("identity.wizard.passkey.extend");
  });
});
