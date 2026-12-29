// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { ChannelSettingsModal } from "../ChannelSettingsModal";
import type { ChannelPermissionsTabActions } from "../ChannelPermissionsTab";
import type { ChannelBansTabActions } from "../ChannelBansTab";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const channel = {
  id: "c1", name: "general", description: null, color: null, icon: null,
  custom_icon_svg: null, is_category: false,
};

async function mount(canEditChannelPermissions: boolean, canManageChannel: boolean, canBanInChannel?: boolean) {
  const pending = vi.fn(() => new Promise(() => {}));
  const permissionsActions = new Proxy({}, { get: () => pending }) as ChannelPermissionsTabActions;
  const host = document.createElement("div");
  document.body.appendChild(host);
  await act(async () => {
    createRoot(host).render(
      <ChannelSettingsModal
        channel={channel}
        saving={false}
        deleting={false}
        error={null}
        canEditChannelPermissions={canEditChannelPermissions}
        isAdmin={false}
        canManageChannel={canManageChannel}
        onSave={() => {}}
        onDelete={() => {}}
        onClose={() => {}}
        permissionsActions={permissionsActions}
        bansActions={permissionsActions as unknown as ChannelBansTabActions}
        canBanInChannel={canBanInChannel}
      />,
    );
  });
  return host;
}

const tabs = (host: HTMLElement) =>
  [...host.querySelectorAll<HTMLButtonElement>(".btn-primary, .btn-secondary")]
    .map((b) => ({ label: b.textContent, disabled: b.disabled }));

describe("ChannelSettingsModal tabs (#967)", () => {
  it("a channel manager without channels.permissions edits the channel and sees Permissions disabled", async () => {
    const host = await mount(false, true);
    expect(tabs(host).slice(0, 2)).toEqual([
      { label: "channel.settings.tab_settings", disabled: false },
      { label: "channel.settings.tab_permissions", disabled: true },
    ]);
    expect(host.querySelector("input")).not.toBeNull();
  });

  it("a member with only channels.permissions gets no settings tab", async () => {
    const host = await mount(true, false);
    expect(tabs(host).map((x) => x.label)).not.toContain("channel.settings.tab_settings");
    expect(tabs(host)[0]).toEqual({ label: "channel.settings.tab_permissions", disabled: false });
  });

  it("the Bans tab follows moderation.ban.permanent, not channels.permissions (#1011)", async () => {
    const bans = (host: HTMLElement) => tabs(host).find((x) => x.label === "channel.settings.tab_bans");
    expect(bans(await mount(true, true, false))).toEqual({ label: "channel.settings.tab_bans", disabled: true });
    expect(bans(await mount(false, true, true))).toEqual({ label: "channel.settings.tab_bans", disabled: false });
  });
});
