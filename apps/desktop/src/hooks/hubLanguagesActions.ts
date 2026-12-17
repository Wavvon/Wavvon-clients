import { invoke } from "@tauri-apps/api/core";
import { bytesToBase64, readHubLangPackBytes, readHubLanguages, type HubLanguagesActions } from "@wavvon/ui";
import { withReadableErrors } from "../utils/publicHub";

export function makeHubLanguagesActions(hubUrl: string): HubLanguagesActions {
  return {
    list: () => withReadableErrors(hubUrl, () => readHubLanguages(hubUrl)),
    upload: async (bytes) => {
      await invoke("hub_language_upload", { fileB64: bytesToBase64(bytes) });
    },
    fetch: (sha256) => withReadableErrors(hubUrl, () => readHubLangPackBytes(hubUrl, sha256)),
    remove: async (sha256) => {
      await invoke("sticker_api", { method: "DELETE", path: `/hub/languages/${encodeURIComponent(sha256)}`, body: null });
    },
  };
}
