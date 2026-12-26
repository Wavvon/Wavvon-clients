import { useMemo, useRef } from "react";
import { useAlliances as useSharedAlliances } from "@wavvon/ui";
import {
  listAlliances,
  listAllianceSharedChannels,
  getAllianceChannelMessages,
  sendAllianceChannelMessage,
  uploadAllianceFile,
  ensureAllianceSticker,
} from "@platform";

export type { SelectedAllianceChannel, AlliancesReturn } from "@wavvon/ui";

// Web's half of the shared alliance hook: the platform calls, and nothing
// else. The state and the flow live in packages/ui.
export function useAlliances(setError: (msg: string) => void) {
  // App.tsx passes an inline arrow, so memoising on it would rebuild the deps
  // every render. Read through a ref: it is only ever called.
  const onError = useRef(setError);
  onError.current = setError;

  const deps = useMemo(
    () => ({
      listAlliances,
      listSharedChannels: listAllianceSharedChannels,
      getChannelMessages: getAllianceChannelMessages,
      sendChannelMessage: async (id: string, allianceId: string, channelId: string, content: string, attachmentIds?: string[], stickerId?: string) => {
        await sendAllianceChannelMessage(id, allianceId, channelId, content, attachmentIds, stickerId);
      },
      ensureChannelSticker: ensureAllianceSticker,
      uploadChannelFile: (allianceId: string, channelId: string, file: File, asFile: boolean) =>
        uploadAllianceFile(allianceId, channelId, file, asFile),
      onError: (message: string) => onError.current(message),
    }),
    [],
  );

  return useSharedAlliances(deps);
}
