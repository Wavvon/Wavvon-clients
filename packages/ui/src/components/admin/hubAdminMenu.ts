import type { SettingsMenuGroup, SettingsMenuItem } from "../settings/SettingsShell";

export type HubAdminTab =
  | "card"
  | "behaviour"
  | "theme"
  | "visibility"
  | "entry"
  | "invites"
  | "survey"
  | "requests"
  | "members"
  | "roles"
  | "badges"
  | "certificates"
  | "reports"
  | "bans"
  | "raid"
  | "audit"
  | "emoji"
  | "stickers"
  | "soundboard"
  | "attachments"
  | "channelicons"
  | "alliances"
  | "otherhubs"
  | "programs"
  | "integrations";

type Group = "hub" | "entry" | "people" | "moderation" | "content" | "links";

const ORDER: [Group, HubAdminTab[]][] = [
  ["hub", ["card", "behaviour", "theme", "visibility"]],
  ["entry", ["entry", "invites", "survey", "requests"]],
  ["people", ["members", "roles", "badges", "certificates"]],
  ["moderation", ["reports", "bans", "raid", "audit"]],
  ["content", ["emoji", "stickers", "soundboard", "attachments", "channelicons"]],
  ["links", ["alliances", "otherhubs", "programs", "integrations"]],
];

// The hub settings menu (settings redesign, Wavvon-clients#580): groups and
// order are fixed and every entry is always there. One the viewer cannot open
// is in `disabled` with its reason: greyed, not selectable, still searchable
// (Wavvon-clients#632).
export function hubAdminMenu(
  t: (key: string, values?: Record<string, unknown>) => string,
  counts: Partial<Record<HubAdminTab, number>>,
  keywords: Partial<Record<HubAdminTab, string[]>>,
  disabled: Partial<Record<HubAdminTab, string>>,
): SettingsMenuGroup<HubAdminTab>[] {
  const item = (id: HubAdminTab): SettingsMenuItem<HubAdminTab> => ({
    id,
    label: t(`settings.menu.hub.${id}`),
    count: counts[id],
    keywords: keywords[id],
    disabled: disabled[id],
  });
  return ORDER
    .map(([group, tabs]) => ({
      id: group,
      label: t(`settings.menu.hub_group.${group}`),
      items: tabs.map(item),
    }));
}

// Every permission one of the hub settings pages is opened by (the `needs(...)`
// lists in HubAdminPage). A member holding any of them gets the door; the
// pages they lack are greyed inside.
export const HUB_ADMIN_PERMISSIONS = [
  "hub.settings",
  "hub.appearance",
  "hub.admission",
  "identity.recovery.approve",
  "directory.publish",
  "invites.create",
  "invites.revoke",
  "invites.manage",
  "surveys.manage",
  "members.read",
  "roles.manage",
  "badges.manage",
  "certs.settings",
  "certs.issue",
  "moderation.reports.read",
  "moderation.ban.permanent",
  "moderation.ban.temporary",
  "banlist.read",
  "banlist.settings",
  "moderation.settings",
  "audit.read",
  "emojis.manage",
  "stickers.packs.manage",
  "stickers.moderate",
  "voice.soundboard.manage",
  "alliances.manage",
  "webhooks.incoming.manage",
  "webhooks.outgoing.manage",
] as const;

export function canOpenHubAdmin(can: (permission: string) => boolean): boolean {
  return HUB_ADMIN_PERMISSIONS.some(can);
}
