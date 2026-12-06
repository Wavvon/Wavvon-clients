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
// order are fixed, an entry is there only when `visible` says this viewer may
// use its page, and a group with no entry left is dropped. An entry in
// `disabled` stays in the menu, greyed, with that reason.
export function hubAdminMenu(
  t: (key: string, values?: Record<string, unknown>) => string,
  visible: Record<HubAdminTab, boolean>,
  counts: Partial<Record<HubAdminTab, number>>,
  keywords: Partial<Record<HubAdminTab, string[]>>,
  disabled: Partial<Record<HubAdminTab, string>> = {},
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
      items: tabs.filter((id) => visible[id]).map(item),
    }))
    .filter((g) => g.items.length > 0);
}
