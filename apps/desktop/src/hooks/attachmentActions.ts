import { invoke } from "@tauri-apps/api/core";
import type { AttachmentSettings, AttachmentSettingsActions, RecoveryAdminTextActions } from "@wavvon/ui";

export const attachmentSettingsActions: AttachmentSettingsActions = {
  getSettings: () => invoke<AttachmentSettings>("hub_settings_get"),
  saveSettings: (patch) => invoke<void>("hub_settings_patch", { body: patch }),
};

/** The hub admins' own words on how they decide as a recovery guardian. */
export const recoveryAdminTextActions: RecoveryAdminTextActions = {
  get: async () => (await invoke<{ recovery_admin_text?: string | null }>("hub_settings_get")).recovery_admin_text ?? null,
  save: (text) => invoke<void>("hub_settings_patch", { body: { recovery_admin_text: text } }),
};
