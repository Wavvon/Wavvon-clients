// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { OtherHubsPage, type ServerTagsSectionActions } from "../OtherHubsPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function badgeActions(): ServerTagsSectionActions {
  return {
    getDiscoveryTags: vi.fn(),
    setDiscoveryTags: vi.fn(),
    listBadges: vi.fn().mockResolvedValue([]),
    listPendingBadges: vi.fn().mockResolvedValue([]),
    acceptBadge: vi.fn(),
    declineBadge: vi.fn(),
    removeBadge: vi.fn(),
    grantBadge: vi.fn(),
  };
}

async function mount(el: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  await act(async () => { createRoot(host).render(el); });
  return host;
}

describe("OtherHubsPage (#977)", () => {
  it("a badge manager without hub.settings gets the badges, with the crests locked", async () => {
    const actions = badgeActions();
    const host = await mount(<OtherHubsPage crestReason="needs hub.settings" badges={actions} />);
    expect(actions.listBadges).toHaveBeenCalled();
    expect(host.textContent).toContain("needs hub.settings");
    expect(host.querySelectorAll(".vs-locked")).toHaveLength(1);
    expect(host.querySelector('input[type="text"]')).not.toBeNull();
  });

  it("without badges.manage the badge parts are locked and the hub is not asked", async () => {
    const actions = badgeActions();
    const host = await mount(
      <OtherHubsPage crestReason="no cap" badges={actions} badgesReason="needs badges.manage" />,
    );
    expect(actions.listBadges).not.toHaveBeenCalled();
    expect(actions.listPendingBadges).not.toHaveBeenCalled();
    expect(host.querySelectorAll(".vs-locked")).toHaveLength(3);
    expect(host.querySelector('input[type="text"]')).toBeNull();
  });
});
