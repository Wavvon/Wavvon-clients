// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Channel } from "@wavvon/core";
import { ChannelContextMenu } from "../ChannelContextMenu";
import { HubMenuItems } from "../../layout/HubMenuItems";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const category = { id: "cat", name: "Games", is_category: true } as unknown as Channel;

async function render(node: React.ReactNode): Promise<HTMLElement> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  await act(async () => { createRoot(host).render(node); });
  return host;
}

const button = (host: HTMLElement, label: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent === label) as HTMLButtonElement | undefined;

describe("creating a channel follows channels.manage (#1011)", () => {
  it("the channel menu shows the create entries disabled with the reason", async () => {
    const host = await render(
      <ChannelContextMenu
        menu={{ x: 0, y: 0, channel: category }}
        activeHubId={null}
        effectiveNotifyMode={() => "all"}
        onSetNotifyMode={() => {}}
        onClose={() => {}}
        createDisabledReason="no channels.manage"
      />,
    );
    for (const label of ["channel.ctx.create_in", "channel.create.button", "channel.ctx.create_category"]) {
      const b = button(host, label);
      expect(b?.disabled).toBe(true);
      expect(b?.title).toBe("no channels.manage");
    }
  });

  it("the channel menu offers them to a channel manager", async () => {
    const host = await render(
      <ChannelContextMenu
        menu={{ x: 0, y: 0, channel: category }}
        activeHubId={null}
        effectiveNotifyMode={() => "all"}
        onSetNotifyMode={() => {}}
        onClose={() => {}}
        onCreateChannelIn={() => {}}
        onCreateChannel={() => {}}
        onCreateCategory={() => {}}
      />,
    );
    expect(button(host, "channel.ctx.create_in")?.disabled).toBe(false);
  });

  it("the hub menu's Create is open to channels.manage and disabled with the reason without it", async () => {
    const menu = (canCreateChannels: boolean) => (
      <HubMenuItems
        variant="dropdown"
        onDone={() => {}}
        activeHubId="h"
        isAdmin={false}
        canCreateChannels={canCreateChannels}
        hubNotifyMode={{}}
        notifyModeLabels={{ all: "all", mentions: "mentions", silent: "silent" }}
        unreadByChannel={{}}
        onOpenHubAdmin={() => {}}
        onOpenHubAdminInvites={() => {}}
        onOpenCreateChannel={() => {}}
        onSetHubMode={() => {}}
        onClearHubUnread={() => {}}
        onRemoveHub={() => {}}
      />
    );
    expect(button(await render(menu(true)), "hub.create_channel")?.disabled).toBe(false);
    const locked = button(await render(menu(false)), "hub.create_channel");
    expect(locked?.disabled).toBe(true);
    expect(locked?.title).toBe("hub.admin.locked.permission");
  });
});
