import { invoke } from "@tauri-apps/api/core";
import type { AttachmentSettings, AttachmentSettingsActions } from "@wavvon/ui";

export const attachmentSettingsActions: AttachmentSettingsActions = {
  getSettings: () => invoke<AttachmentSettings>("hub_settings_get"),
  saveSettings: (patch) => invoke<void>("hub_settings_patch", { body: patch }),
};
