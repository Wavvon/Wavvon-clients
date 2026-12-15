import { invoke } from "@tauri-apps/api/core";
import { base64ToBytes, bytesToBase64, type HubThemeActions, type HubThemeEntry } from "@wavvon/ui";

const api = <T>(method: string, path: string) => invoke<T>("sticker_api", { method, path, body: null });

export const hubThemeActions: HubThemeActions = {
  list: () => api<HubThemeEntry[]>("GET", "/hub/themes"),
  fetchPackage: async (id) => base64ToBytes(await invoke<string>("hub_theme_package", { id })),
  create: (bytes) => invoke<HubThemeEntry>("hub_theme_save", { id: null, fileB64: bytesToBase64(bytes) }),
  publish: (id, bytes) => invoke<HubThemeEntry>("hub_theme_save", { id, fileB64: bytesToBase64(bytes) }),
  use: async (id) => void (await api("PUT", `/hub/themes/${encodeURIComponent(id)}/use`)),
  remove: async (id) => void (await api("DELETE", `/hub/themes/${encodeURIComponent(id)}`)),
};
