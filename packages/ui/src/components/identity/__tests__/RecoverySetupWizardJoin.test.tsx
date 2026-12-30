// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { RecoverySetupWizard, type HubOption, type RecoverySetupActions } from "../RecoverySetupWizard";
import { HubCardContext, type HubCardActions } from "../../HubCardPopover";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function render(joined: HubOption[], join: HubCardActions["join"]) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const card: HubCardActions = { isJoined: () => false, open: () => undefined, join };
  const draw = (j: HubOption[]) =>
    root.render(
      <HubCardContext.Provider value={card}>
        <RecoverySetupWizard
          identityId="id"
          joined={j}
          homeHubs={[]}
          policy={null}
          start="hubs"
          actions={{ dropTotps: () => {} } as unknown as RecoverySetupActions}
          onClose={() => undefined}
        />
      </HubCardContext.Provider>,
    );
  act(() => draw(joined));
  return { host, draw: (j: HubOption[]) => act(() => draw(j)) };
}

function addAddress(host: HTMLElement, url: string) {
  const input = host.querySelector<HTMLInputElement>(".st-field-row input")!;
  act(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(input, url);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  act(() => host.querySelector<HTMLButtonElement>(".st-field-row button")!.click());
}

const ticked = (host: HTMLElement) =>
  [...host.querySelectorAll<HTMLInputElement>(".recovery-hub-list input")].filter((i) => i.checked).length;

describe("adding a home hub by address", () => {
  it("joins a hub this identity is not in, and ticks it only once joined", () => {
    const join = vi.fn();
    const { host, draw } = render([], join);
    addAddress(host, "https://new.example/");
    expect(join).toHaveBeenCalledWith("https://new.example");
    expect(ticked(host)).toBe(0);
    draw([{ url: "https://new.example", name: "New" }]);
    expect(ticked(host)).toBe(1);
  });

  it("ticks a hub already joined without opening the join flow", () => {
    const join = vi.fn();
    const { host } = render([{ url: "https://a.example", name: "A" }], join);
    addAddress(host, "https://a.example");
    expect(join).not.toHaveBeenCalled();
    expect(ticked(host)).toBe(1);
  });

  it("knows a joined hub typed without its scheme", () => {
    const join = vi.fn();
    const { host } = render([{ url: "http://localhost:3620", name: "B" }], join);
    addAddress(host, "localhost:3620");
    expect(join).not.toHaveBeenCalled();
    expect(ticked(host)).toBe(1);
  });

  it("ticks a hub joined from an address typed without its scheme", () => {
    const join = vi.fn();
    const { host, draw } = render([], join);
    addAddress(host, "hub.example.com");
    expect(join).toHaveBeenCalledWith("hub.example.com");
    draw([{ url: "https://hub.example.com/", name: "Hub" }]);
    expect(ticked(host)).toBe(1);
  });
});
