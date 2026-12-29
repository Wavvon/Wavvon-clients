import type { Page } from "@playwright/test";

// The menu entry that holds each user-settings section (English labels), so a
// spec can ask for a section by the name it always had.
const USER_ENTRY: Record<string, string> = {
  Profile: "Profile",
  "Trusted issuers": "Privacy and blocks",
  Voice: "Voice and video",
  Camera: "Voice and video",
  Appearance: "Appearance",
  Keybinds: "Keybinds",
  Notifications: "Notifications",
  "About & credits": "Help and information",
  "Help & FAQ": "Help and information",
  "Manage accounts": "Account and backup",
  Recovery: "Identity & recovery",
  "Identity & recovery": "Identity & recovery",
  Devices: "Devices",
  "Blocked users": "Privacy and blocks",
};

// A count pill is part of the accessible name ("Requests 2"), and so is the
// label of a warning triangle ("Identity & recovery Needs a home hub…").
function menuName(entry: string) {
  return new RegExp("^" + entry.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "( \\d+)?( [A-Z].*)?$");
}

/** Opens a user-settings page by its menu entry (the settings must already be open). */
export async function openSettingsSection(page: Page, section: string) {
  // An entry's own current name works too.
  const entry = USER_ENTRY[section] ?? (Object.values(USER_ENTRY).includes(section) ? section : undefined);
  if (!entry) throw new Error(`unknown settings section: ${section}`);
  await page.locator(".settings-menu").getByRole("button", { name: menuName(entry) }).click();
}

// The menu entry that holds each hub-settings section (English labels).
const HUB_ENTRY: Record<string, string> = {
  Identity: "Hub card", Tags: "Hub card",
  Behaviour: "Behaviour", "Voice and channels": "Behaviour",
  Theme: "Theme and languages", Languages: "Theme and languages",
  Discovery: "Visibility", "Online widget": "Visibility",
  "Entry requirements": "Who can join",
  Invites: "Invites",
  Survey: "Questionnaire", Application: "Questionnaire",
  "Approval queue": "Requests", "Recovery requests": "Requests",
  Members: "Members", Roles: "Roles", Badges: "Badges and crest",
  Reports: "Reports", Bans: "Bans", "Audit log": "Activity log",
  "Channel icons": "Channel icons",
  Emoji: "Emoji",
  "Sticker packs": "Stickers", "Sticker settings": "Stickers", "Stored stickers": "Stickers",
  Soundboard: "Soundboard",
  Attachments: "Attachments", "Message limits": "Attachments",
  Alliances: "Alliances", Webhooks: "Integrations",
};

/** Opens a hub-settings page by its menu entry (the settings must already be open). */
export async function openHubAdminSection(page: Page, section: string) {
  const entry = HUB_ENTRY[section];
  if (!entry) throw new Error(`unknown hub settings section: ${section}`);
  await page.locator(".settings-menu").getByRole("button", { name: menuName(entry) }).click();
}
