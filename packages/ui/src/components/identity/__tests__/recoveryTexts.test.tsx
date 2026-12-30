// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n, { initI18n, setLanguage } from "../../../../../i18n/i18n";
import { FriendApprovalCard } from "../FriendApprovalCard";
import { HubWait } from "../HubWait";
import { IdentityNoticesBar } from "../IdentityBanners";
import { onPhone, placeText, thisDevicePlace } from "../guardianPlace";
import { policyOnNoHub, type IdentityStatus } from "../../../identityTypes";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(async () => {
  await initI18n();
  await i18n.changeLanguage("en");
});

async function show(el: ReactElement) {
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => root.render(<I18nextProvider i18n={i18n}>{el}</I18nextProvider>));
  return { host, root };
}

const approval = { requestHash: "h", identityId: "i", runningHubUrl: "https://a.example", deviceLabel: "Chrome", openedAt: 0 };

describe("a friend's recovery request", () => {
  it("that is over offers nothing to approve, only to dismiss", async () => {
    const onDecline = vi.fn();
    const { host, root } = await show(<FriendApprovalCard approval={{ ...approval, over: true }} name="Anna" onApprove={async () => {}} onDecline={onDecline} />);
    expect(host.textContent).toContain("The recovery of Anna is over");
    const buttons = [...host.querySelectorAll("button")];
    expect(buttons).toHaveLength(1);
    await act(async () => buttons[0]!.click());
    expect(onDecline).toHaveBeenCalled();
    root.unmount();
  });

  it("still open offers both answers", async () => {
    const { host, root } = await show(<FriendApprovalCard approval={approval} name="Anna" onApprove={async () => {}} onDecline={() => {}} />);
    expect(host.querySelectorAll("button")).toHaveLength(2);
    root.unmount();
  });
});

describe("guardians no home hub holds", () => {
  const status = (behindHubs: string[]) => ({ policy: { homeHubs: ["https://a.example", "https://b.example/"], behindHubs } }) as unknown as IdentityStatus;

  it("are told apart from a single hub left behind", () => {
    expect(policyOnNoHub(status([]))).toBe(false);
    expect(policyOnNoHub(status(["https://a.example"]))).toBe(false);
    expect(policyOnNoHub(status(["https://a.example/", "https://b.example"]))).toBe(true);
  });
});

describe("the notice after a cancelled recovery", () => {
  const notice = (provenKinds: ("phrase" | "totp")[]) => (
    <IdentityNoticesBar notices={[{ id: "n", kind: "recovery_cancelled", provenKinds }]} onDismiss={() => {}} onOpenGuardians={() => {}} onRemoveAccount={() => {}} onOpenRecoveryQueue={() => {}} />
  );

  it("speaks of one guardian or of several", async () => {
    const one = await show(notice(["phrase"]));
    expect(one.host.textContent).toContain("someone used it");
    one.root.unmount();
    const two = await show(notice(["phrase", "totp"]));
    expect(two.host.textContent).toContain("someone used them");
    two.root.unmount();
  });
});

describe("where a guardian is kept", () => {
  it("is shown in the reader's language, and as written when they typed it", async () => {
    await setLanguage("it");
    expect(placeText(i18n.t, "paper")).toBe("Carta");
    expect(placeText(i18n.t, "Bitwarden")).toBe("Bitwarden");
    await i18n.changeLanguage("en");
    expect(placeText(i18n.t, "paper")).toBe("Paper");
  });

  it("is the device's name, read from any other device", () => {
    const place = thisDevicePlace("Chrome on Windows");
    expect(placeText(i18n.t, place)).toBe("Chrome on Windows");
    // Twice the same place, so two guardians here get the warning; another
    // device of the same name is another place.
    expect(thisDevicePlace("Chrome on Windows")).toBe(place);
    localStorage.removeItem("wavvon.guardianDevice");
    expect(thisDevicePlace("Chrome on Windows")).not.toBe(place);
  });

  it("reads a guardian saved on 'This phone' as the reader's phone", () => {
    expect(placeText(i18n.t, "this_phone")).toBe("My phone");
  });

  it("knows a phone from a computer", () => {
    expect(onPhone("Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/140.0 Mobile Safari/537.36")).toBe(true);
    expect(onPhone("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36")).toBe(false);
  });
});

describe("the wait for a hub", () => {
  it("says after a while that the hub may be down", async () => {
    vi.useFakeTimers();
    const { host, root } = await show(<HubWait />);
    expect(host.textContent).toContain("Asking the hub");
    await act(async () => { vi.advanceTimersByTime(5000); });
    expect(host.textContent).toContain("may be down");
    root.unmount();
    vi.useRealTimers();
  });
});
