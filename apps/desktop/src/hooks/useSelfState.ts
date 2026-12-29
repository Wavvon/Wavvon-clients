import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Hub } from "../types";
import { isVisit } from "../utils/allianceVisit";
import { useHubCapabilities } from "./useHubCapabilities";
import type { useVoice } from "./useVoice";

/** What the hub of the room we are in supports, which need not be the open
 *  one. A visit needs a hub as new as ours. */
export function useRoomSupports(voiceHubId: string | null, hubs: Hub[]): (cap: string) => boolean {
  const caps = useHubCapabilities(hubs.find((h) => h.hub_id === voiceHubId)?.hub_url ?? null);
  return (cap) => (!!voiceHubId && isVisit(voiceHubId)) || caps.includes(cap);
}

/** Tells the room our mute and deafen state, whatever is on the screen.
 *  Push-to-talk mutes between key presses, which is not being muted, so a
 *  push-to-talk member reports only a deafen. */
export function useSelfState(voice: ReturnType<typeof useVoice>, hubs: Hub[]): void {
  const { voiceHubId } = voice;
  const supported = useRoomSupports(voiceHubId, hubs)("voice.mute.state");
  useEffect(() => {
    if (!voice.voiceChannelId || !voiceHubId || !supported) return;
    invoke("send_hub_ws_raw_to", {
      hubId: voiceHubId,
      payload: JSON.stringify({
        type: "voice_self_state",
        channel_id: voice.voiceChannelId,
        muted: voice.voiceMode !== "ptt" && voice.selfMuted,
        deafened: voice.selfDeafened,
      }),
    }).catch(() => { /* the next change resends */ });
  }, [voice.joins, voice.voiceChannelId, voice.selfMuted, voice.selfDeafened, voice.voiceMode, voiceHubId, supported]);
}
