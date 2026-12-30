// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { HUB_ADMIN_PERMISSIONS, canOpenHubAdmin } from "../admin/hubAdminMenu";
import { HubMenuItems, type HubMenuItemsProps } from "../layout/HubMenuItems";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const holding = (...perms: string[]) => (p: string) => perms.includes(p);

describe("canOpenHubAdmin", () => {
  it("opens for any single permission behind a page", () => {
    for (const p of HUB_ADMIN_PERMISSIONS) expect(canOpenHubAdmin(holding(p))).toBe(true);
  });

  it("stays shut for permissions no page uses", () => {
    expect(canOpenHubAdmin(holding("messages.send", "channels.manage"))).toBe(false);
    expect(canOpenHubAdmin(holding())).toBe(false);
  });
});

const buttons = (host: HTMLElement) => [...host.querySelectorAll("button")].map((b) => b.textContent);
function click(host: HTMLElement, text: string) {
  const b = [...host.querySelectorAll("button")].find((x) => x.textContent === text);
  act(() => { b?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
}

function renderMenu(over: Partial<HubMenuItemsProps>) {
  const props: HubMenuItemsProps = {
    variant: "dropdown",
    onDone: vi.fn(),
    activeHubId: "h",
    isAdmin: false,
    hubNotifyMode: {},
    notifyModeLabels: { all: "all", mentions: "mentions", silent: "silent" },
    unreadByChannel: {},
    onOpenHubAdmin: vi.fn(),
    onOpenHubAdminInvites: vi.fn(),
    onOpenQuickInvite: vi.fn(),
    onOpenCreateChannel: vi.fn(),
    onSetHubMode: vi.fn(),
    onClearHubUnread: vi.fn(),
    onRemoveHub: vi.fn(),
    ...over,
  };
  const host = document.createElement("div");
  document.body.appendChild(host);
  act(() => { createRoot(host).render(<HubMenuItems {...props} />); });
  return { props, host };
}

describe("HubMenuItems hub settings door", () => {
  it("shows the entry to a non-owner who holds a page permission", () => {
    const { props: p, host } = renderMenu({ canOpenHubAdmin: true });
    click(host, "hub.settings");
    expect(p.onOpenHubAdmin).toHaveBeenCalled();
  });

  it("hides the entry without one", () => {
    const { host } = renderMenu({ canOpenHubAdmin: false });
    expect(buttons(host)).not.toContain("hub.settings");
  });

  it("routes Invite people to Invites for whoever may also revoke", () => {
    const { props: withPage, host } = renderMenu({ canCreateInvites: true, canOpenHubAdminInvites: true });
    click(host, "hub.invite_people");
    expect(withPage.onOpenHubAdminInvites).toHaveBeenCalled();
  });

  it("keeps the quick invite otherwise", () => {
    const { props: p, host } = renderMenu({ canCreateInvites: true, canOpenHubAdminInvites: false });
    click(host, "hub.invite_people");
    expect(p.onOpenQuickInvite).toHaveBeenCalled();
    expect(p.onOpenHubAdminInvites).not.toHaveBeenCalled();
  });
});
