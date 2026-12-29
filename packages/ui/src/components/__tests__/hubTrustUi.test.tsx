// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string, o?: Record<string, string>) => (o ? `${k}:${Object.values(o).join("|")}` : k) }),
}));
import { MemberBadgeChip } from "../users/MemberBadgeChip";
import { TrustedHubsCard } from "../settings/privacy/TrustedHubsCard";
import { EMPTY_HUB_TRUST, markHub, type HubTrust } from "../../utils/hubTrust";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const A = "a".repeat(64);
const badge = { id: "b1", label: "Champion", color: null, icon: null, program_pubkey: null, program_name: null };

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const click = (el: Element | null | undefined) => act(() => { (el as HTMLElement).click(); });
const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === text);

describe("a badge marked by its hub", () => {
  it("is a plain chip, unmarked, when the viewer cannot mark it", () => {
    act(() => root.render(<MemberBadgeChip badge={badge} />));
    expect(host.querySelector("button")).toBeNull();
    expect(host.querySelector(".role-badge")?.className).toBe("role-badge");
  });

  it("says its state in words as well as in its outline", () => {
    act(() => root.render(<MemberBadgeChip badge={badge} standing="distrusted" />));
    expect(host.querySelector(".role-badge")?.classList.contains("badge-distrusted")).toBe(true);
    expect(host.querySelector(".sr-only")?.textContent).toBe(", user.profile.badge_hub_distrusted");
  });

  it("opens a menu that marks the hub, and closes once a choice is made", () => {
    const onMark = vi.fn();
    act(() => root.render(<MemberBadgeChip badge={badge} hubName="Angeli" standing={null} onMark={onMark} />));
    click(host.querySelector("button.role-badge"));
    expect(button("user.profile.badge_clear")?.disabled).toBe(true);
    click(button("user.profile.badge_trust"));
    expect(onMark).toHaveBeenCalledWith("trusted");
    expect(host.querySelector(".badge-mark-menu")).toBeNull();
  });
});

describe("the two lists in Privacy", () => {
  function Harness({ initial }: { initial: HubTrust }) {
    const [trust, setTrust] = useState(initial);
    return <TrustedHubsCard trust={trust} onChange={setTrust} />;
  }

  it("shows each list, says where to mark a hub when one is empty, and removes an entry", () => {
    act(() => root.render(<Harness initial={markHub(EMPTY_HUB_TRUST, { pubkey: A, label: "Angeli" }, "distrusted")} />));
    expect(host.textContent).toContain("settings.privacy.page.trusted_hubs");
    expect(host.textContent).toContain("settings.privacy.page.hubs_empty");
    expect(host.textContent).toContain("Angeli");
    click(button("settings.privacy.page.hub_remove"));
    expect(host.textContent).not.toContain("Angeli");
  });

  it("adds a hub by key to the list whose button was pressed", () => {
    act(() => root.render(<Harness initial={EMPTY_HUB_TRUST} />));
    click(host.querySelectorAll(".hub-trust-add-row button")[1]);
    const input = host.querySelector<HTMLInputElement>(".hub-trust-add input")!;
    act(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(input, A);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    click(button("user.profile.badge_distrust"));
    const cards = host.querySelectorAll(".vs-card");
    expect(cards[0].textContent).not.toContain("aaaa");
    expect(cards[1].textContent).not.toContain("settings.privacy.page.hubs_empty");
  });
});
