import { useEffect, useMemo, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useWhisper as useSharedWhisper } from "@wavvon/ui";
import type { WhisperTarget, WhisperList } from "@wavvon/ui";
import { loadWhisperOptout, saveWhisperOptout, refreshWhisperOptout } from "../utils/whisperOptout";

export type { WhisperTarget, WhisperList };

function sendOptoutTo(hubId: string, enabled: boolean): void {
  invoke("send_hub_ws_raw_to", { hubId, payload: JSON.stringify({ type: "voice_whisper_optout", enabled }) }).catch(() => {
    /* session raced away */
  });
}

interface UseWhisperParams {
  activeHubId: string | null;
  voiceChannelId: string | null;
  /** What carries the call: a hub's id, or the visit to an ally's room. */
  voiceLinkId: string | null;
}

// Desktop's platform half of the shared whisper hook: the Tauri shell for
// lists, transport and the opt-out, plus a Tauri event for inbound pushes —
// web gets those through its WS handler registry instead, which is why
// subscribeInbound is optional in the shared hook.
export function useWhisper({ activeHubId, voiceChannelId, voiceLinkId }: UseWhisperParams) {
  // Read through a ref so the deps object stays stable — rebuilding it on a
  // hub switch would re-run the list load and re-subscribe for no reason.
  const activeHubIdRef = useRef(activeHubId);
  activeHubIdRef.current = activeHubId;
  const visitId = voiceLinkId?.startsWith("visit:") ? voiceLinkId : null;
  const visitIdRef = useRef(visitId);
  visitIdRef.current = visitId;

  const deps = useMemo(
    () => ({
      loadLists: (hubId: string) => invoke<WhisperList[]>("load_whisper_lists", { hubId }),
      saveLists: (hubId: string, lists: WhisperList[]) => {
        invoke("save_whisper_lists", { hubId, lists }).catch(console.error);
      },
      loadOptout: loadWhisperOptout,
      saveOptout: saveWhisperOptout,
      refreshOptout: refreshWhisperOptout,
      sendStart: (targets: WhisperTarget[]) => {
        invoke("start_whisper", {
          targets: targets.map((t) => ({ type: t.type, id: t.id })),
        }).catch(console.error);
      },
      sendStop: () => {
        invoke("stop_whisper").catch(console.error);
      },
      // Per connection on the hub, and desktop authenticates per hub: the
      // active one, and the ally's whose room we are in.
      sendOptout: (enabled: boolean) => {
        for (const id of [activeHubIdRef.current, visitIdRef.current]) if (id) sendOptoutTo(id, enabled);
      },
      // The shell runs one voice session, possibly an alliance visit keyed by
      // a visit id rather than a hub, so every event belongs to the room the
      // member is in whichever hub is active.
      subscribeInbound: (
        _hubId: string,
        onEvent: (senderPubkey: string, isWhisper: boolean) => void,
      ) =>
        listen<{ sender_pubkey: string; is_whisper: boolean }>("voice-whisper-receiving", (e) =>
          onEvent(e.payload.sender_pubkey, e.payload.is_whisper),
        ),
    }),
    [],
  );

  const whisper = useSharedWhisper({ activeHubId, voiceChannelId, ...deps });
  const { whisperOptout } = whisper;
  // An ally's hub is told when we enter its room.
  useEffect(() => {
    if (visitId) sendOptoutTo(visitId, whisperOptout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visitId]);
  return whisper;
}
