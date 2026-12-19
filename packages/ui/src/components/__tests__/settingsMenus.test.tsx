import React from "react";
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { userSettingsLayout } from "../settings/userSettingsLayout";
import { hubAdminMenu } from "../admin/hubAdminMenu";
import { searchSettings } from "../settings/settingsSearch";
import { SettingsShell } from "../settings/SettingsShell";
import { SaveNotice } from "../settings/SaveNotice";
import type { DraftState } from "../settings/SettingsDraft";

const t = (key: string) => key;

describe("user settings menu", () => {
  it("has the groups and entries in the agreed order, with Help pinned", () => {
    const { groups, pinned } = userSettingsLayout(t);
    expect(groups.map((g) => [g.id, g.items.map((i) => i.id)])).toEqual([
      ["me", ["profile"]],
      ["device", ["voice", "appearance", "keybinds", "notifications"]],
      ["account", ["account", "recovery", "devices", "privacy"]],
    ]);
    expect(pinned.id).toBe("help");
  });

  it("puts the dot on Account and backup only when told", () => {
    const entry = (attention?: string) =>
      userSettingsLayout(t, attention).groups.flatMap((g) => g.items).find((i) => i.id === "account");
    expect(entry()?.attention).toBeUndefined();
    expect(entry("no backup")?.attention).toBe("no backup");
  });

  it("puts the warning on Identity & recovery only when told", () => {
    const entry = (warning?: string) =>
      userSettingsLayout(t, undefined, warning).groups.flatMap((g) => g.items).find((i) => i.id === "recovery");
    expect(entry()?.warning).toBeUndefined();
    expect(entry("no home hub")?.warning).toBe("no home hub");
  });
});

describe("hub settings menu", () => {

  it("lists every entry in the agreed groups and order", () => {
    const groups = hubAdminMenu(t, {}, {}, {});
    expect(groups.map((g) => [g.id, g.items.map((i) => i.id)])).toEqual([
      ["hub", ["card", "behaviour", "theme", "visibility"]],
      ["entry", ["entry", "invites", "survey", "requests"]],
      ["people", ["members", "roles", "badges", "certificates"]],
      ["moderation", ["reports", "bans", "raid", "audit"]],
      ["content", ["emoji", "stickers", "soundboard", "attachments", "channelicons"]],
      ["links", ["alliances", "otherhubs", "programs", "integrations"]],
    ]);
  });

  it("keeps an entry the viewer cannot open, with its reason, and every group", () => {
    const disabled = { reports: "no", bans: "no", raid: "no", audit: "no", channelicons: "needs a permission" };
    const groups = hubAdminMenu(t, {}, {}, disabled);
    expect(groups.map((g) => g.id)).toContain("moderation");
    const items = groups.flatMap((g) => g.items);
    expect(items.find((i) => i.id === "channelicons")?.disabled).toBe("needs a permission");
    expect(items.find((i) => i.id === "members")?.disabled).toBeUndefined();
  });

  it("still finds a disabled entry in the search, marked with its reason", () => {
    const groups = hubAdminMenu(t, {}, { channelicons: ["icons"] }, { channelicons: "needs a permission" });
    expect(searchSettings(groups, "icons")).toEqual([
      { id: "channelicons", label: "settings.menu.hub.channelicons", groupLabel: "settings.menu.hub_group.content", disabled: "needs a permission" },
    ]);
  });

  it("carries the counters on Requests and Reports", () => {
    const items = hubAdminMenu(t, { requests: 3, reports: 2 }, {}, {}).flatMap((g) => g.items);
    expect(items.find((i) => i.id === "requests")?.count).toBe(3);
    expect(items.find((i) => i.id === "reports")?.count).toBe(2);
    expect(items.find((i) => i.id === "members")?.count).toBeUndefined();
  });
});

describe("SettingsShell", () => {
  const { groups, pinned } = userSettingsLayout(t, "no backup");
  const shell = (extra: Partial<React.ComponentProps<typeof SettingsShell>> = {}) =>
    renderToStaticMarkup(
      <SettingsShell
        header={<h2>Settings</h2>}
        groups={groups}
        pinned={pinned}
        active="voice"
        onSelect={() => {}}
        renderPage={(id) => <section>{id}</section>}
        onClose={() => {}}
        {...extra}
      />,
    );

  it("titles the page with the menu label and marks the entry active", () => {
    const html = shell();
    expect(html).toContain('<h1 class="settings-page-title">settings.menu.user.voice</h1>');
    expect(html).toContain('aria-current="page"');
    expect(html).toContain("settings.menu.group.account");
  });

  it("draws the backup dot and the pinned Help entry", () => {
    const html = shell();
    expect(html).toContain('aria-label="no backup"');
    expect(html).toContain("settings-menu-pinned");
  });

  it("greys a disabled entry with its reason and draws no badge on it", () => {
    const html = shell({
      groups: [{ id: "g", label: "G", items: [{ id: "a", label: "A", count: 3, disabled: "needs a permission" }] }],
      pinned: undefined,
      active: "b",
    });
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain('title="needs a permission"');
    expect(html).not.toContain("settings-menu-count");
  });

  it("draws a counter pill only for a positive count", () => {
    const html = shell({
      groups: [{ id: "g", label: "G", items: [{ id: "a", label: "A", count: 3 }, { id: "b", label: "B", count: 0 }] }],
      pinned: undefined,
      active: "a",
    });
    expect(html).toContain('<span class="settings-menu-count">3</span>');
    expect(html.match(/settings-menu-count/g)).toHaveLength(1);
  });
});

describe("SaveNotice", () => {
  const state = (over: Partial<DraftState>): DraftState => ({
    dirty: false, count: 0, saving: false, saved: false, error: null, flash: 0, onSave: () => {}, onCancel: () => {}, ...over,
  });

  it("is absent before the first change", () => {
    expect(renderToStaticMarkup(<SaveNotice state={state({})} />)).toBe("");
  });

  it("shows the count with Cancel and Save once something changed", () => {
    const html = renderToStaticMarkup(<SaveNotice state={state({ dirty: true, count: 1 })} />);
    expect(html).toContain("settings.draft.count");
    expect(html).toContain("settings.draft.cancel");
    expect(html).toContain("settings.draft.save");
  });
});
