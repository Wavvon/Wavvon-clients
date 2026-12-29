import { useMemo } from "react";
import { allSessions } from "@platform";
import { useWhisper as useSharedWhisper } from "@wavvon/ui";
import type { WhisperTarget } from "@wavvon/ui";
import { currentRoom } from "../platform/voiceRoom";
import { loadWhisperLists, saveWhisperLists } from "../utils/whisperLists";
import { loadWhisperOptout, saveWhisperOptout } from "../utils/whisperOptout";

interface UseWhisperParams {
  activeHubId: string | null;
  voiceChannelId: string | null;
}

// Web's platform half of the shared whisper hook: localStorage for the named
// lists and the opt-out, and the voice room (the SDK) for transport.
//
// The opt-out goes to *every* connected session, not just the active hub. The
// hub holds it per connection, and a user who opted out meant it everywhere.
export function useWhisper({ activeHubId, voiceChannelId }: UseWhisperParams) {
  const deps = useMemo(
    () => ({
      loadLists: (hubId: string) => loadWhisperLists(hubId),
      saveLists: (hubId: string, lists: Parameters<typeof saveWhisperLists>[1]) =>
        saveWhisperLists(hubId, lists),
      loadOptout: loadWhisperOptout,
      saveOptout: saveWhisperOptout,
      // The room's own call, so a whisper in an alliance room reaches the hub
      // that carries it.
      sendStart: (targets: WhisperTarget[]) => {
        try {
          currentRoom()?.startWhisper(targets.map((t) => ({ type: t.type, id: t.id })));
        } catch {
          /* not connected */
        }
      },
      sendStop: () => {
        try {
          currentRoom()?.stopWhisper();
        } catch {
          /* not connected */
        }
      },
      sendOptout: (enabled: boolean) => {
        // An allied hub's room is on no session of ours.
        try {
          currentRoom()?.setWhisperOptout(enabled);
        } catch {
          /* not connected */
        }
        for (const s of allSessions()) {
          try {
            s.ws?.setWhisperOptout(enabled);
          } catch {
            /* not connected */
          }
        }
      },
    }),
    [],
  );

  return useSharedWhisper({ activeHubId, voiceChannelId, ...deps });
}
