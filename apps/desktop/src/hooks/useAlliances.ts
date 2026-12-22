import { useMemo, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { readFileAsB64, useAlliances as useSharedAlliances } from "@wavvon/ui";
import type { AllianceInfo, AllianceSharedChannel, Message } from "../types";

export type { SelectedAllianceChannel, AlliancesReturn } from "@wavvon/ui";

// Desktop's half of the shared alliance hook: the Tauri commands, and nothing
// else. Selection and messages used to live in useChannelMessages here — they
// are alliance state, so they moved in with the rest of it when the two app
// copies converged (2026-09-07).
export function useAlliances(setError: (msg: string) => void) {
  const onError = useRef(setError);
  onError.current = setError;

  const deps = useMemo(
    () => ({
      listAlliances: () => invoke<AllianceInfo[]>("list_alliances"),
      listSharedChannels: (allianceId: string) =>
        invoke<AllianceSharedChannel[]>("list_alliance_shared_channels", { allianceId }),
      getChannelMessages: (allianceId: string, channelId: string, before?: string) =>
        invoke<Message[]>("get_alliance_channel_messages", { allianceId, channelId, cursor: before }),
      sendChannelMessage: async (allianceId: string, channelId: string, content: string, attachmentIds?: string[], stickerId?: string) => {
        await invoke("send_alliance_channel_message", { allianceId, channelId, content, attachmentIds, stickerId });
      },
      ensureChannelSticker: (allianceId: string, channelId: string, s: { sha256: string; origin_hub_url: string; name: string }) =>
        invoke<{ id: string }>("ensure_alliance_sticker", { allianceId, channelId, sha256: s.sha256, originHubUrl: s.origin_hub_url, name: s.name }),
      uploadChannelFile: async (allianceId: string, channelId: string, file: File, asFile: boolean) =>
        invoke<{ id: string }>("upload_alliance_attachment", {
          allianceId,
          channelId,
          filename: file.name,
          mimeType: file.type || "application/octet-stream",
          bytesB64: await readFileAsB64(file),
          asFile,
        }),
      onError: (message: string) => onError.current(message),
    }),
    [],
  );

  return useSharedAlliances(deps);
}
