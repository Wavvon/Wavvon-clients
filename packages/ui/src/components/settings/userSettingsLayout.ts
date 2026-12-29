import type { SettingsMenuGroup, SettingsMenuItem } from "./SettingsShell";

export type UserSettingsSection =
  | "profile"
  | "voice"
  | "appearance"
  | "keybinds"
  | "notifications"
  | "account"
  | "recovery"
  | "devices"
  | "privacy"
  | "help";

// The user settings menu (settings redesign, Wavvon-clients#580), one list for
// both apps so they cannot drift: which groups there are, in what order, and
// which page each entry opens. `accountAttention` puts the dot on Account e
// backup while no backup exists; `identityWarning` the yellow triangle on
// Identity & recovery while there is no home hub or no recovery
// (identity-control-ux.md §2). The home hubs live on that page.
export function userSettingsLayout(t: (key: string) => string, accountAttention?: string, identityWarning?: string): {
  groups: SettingsMenuGroup<UserSettingsSection>[];
  pinned: SettingsMenuItem<UserSettingsSection>;
  deviceWide: UserSettingsSection[];
} {
  const item = (id: UserSettingsSection, keywords?: string[], attention?: string, warning?: string): SettingsMenuItem<UserSettingsSection> =>
    ({ id, label: t(`settings.menu.user.${id}`), keywords, attention, warning });
  return {
    groups: [
      { id: "me", label: t("settings.menu.group.me"), items: [
        item("profile", [t("settings.profile.fields.bio_label"), t("settings.profile.fields.status_label"), t("settings.profile.fields.pronouns_label"), t("settings.account.certifications.label")]),
      ] },
      { id: "device", label: t("settings.menu.group.device"), items: [
        item("voice", [t("settings.voice.microphone"), t("settings.voice.page.speakers"), t("settings.voice.page.vad_title"), t("settings.voice.page.ptt_title"), t("settings.camera.device_label"), t("settings.camera.background_label"), t("settings.voice.page.advanced_title"), t("settings.voice.bitrate.label"), t("settings.voice.noise.label")]),
        item("appearance", [t("settings.theme.label"), t("settings.language.label")]),
        item("keybinds", [t("shortcuts.title")]),
        item("notifications", [t("settings.notifications.desktop.label"), t("settings.notifications.push.label"), t("settings.notifications.mention.label"), t("settings.notifications.voice_sounds.label"), t("settings.notifications.per_hub.label")]),
      ] },
      { id: "account", label: t("settings.menu.group.account"), items: [
        item("account", [t("settings.account.identity_backup.label"), t("settings.account.full_archive.label"), t("settings.account.local_data.label")], accountAttention),
        item("recovery", [t("identity.page.home_hubs"), t("identity.page.recovery"), t("identity.page.regenerate_phrase")], undefined, identityWarning),
        item("devices", [t("devices.link.button"), t("devices.make_master")]),
        item("privacy", [t("settings.account.blocked_users.title"), t("settings.privacy.trusted_issuers.label")]),
      ] },
    ],
    pinned: item("help", [t("settings.tabs.about")]),
    deviceWide: ["voice", "appearance", "keybinds", "notifications", "help"],
  };
}
