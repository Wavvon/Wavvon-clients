import { invoke } from "@tauri-apps/api/core";
import { base64ToBytes, bytesToBase64, type HubThemeActions, type HubThemeEntry } from "@wavvon/ui";

export const hubThemeActions: HubThemeActions = {
  list: () => invoke<HubThemeEntry[]>("hub_themes_list"),
  fetchPackage: async (id) => base64ToBytes(await invoke<string>("hub_theme_package", { id })),
  create: (bytes) => invoke<HubThemeEntry>("hub_theme_save", { id: null, fileB64: bytesToBase64(bytes) }),
  publish: (id, bytes) => invoke<HubThemeEntry>("hub_theme_save", { id, fileB64: bytesToBase64(bytes) }),
  use: async (id) => void (await invoke("hub_theme_use", { id })),
  remove: async (id) => void (await invoke("hub_theme_remove", { id })),
};
