import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { isKickedFromCurrentVoice } from "../utils/voiceKicked";

export interface VoiceKickedUxDeps {
  getVoiceChannelId: () => string | null;
  leaveVoice: () => void;
  onNotice: (message: string) => void;
}

// The hub has already dropped us from the room: tear the local session down
// and say so. Deliberately no rejoin — the user may do that by hand at once.
// Read through refs because WS handler registries are frozen at first render.
export function useVoiceKickedUx(deps: VoiceKickedUxDeps) {
  const { t } = useTranslation();
  const depsRef = useRef(deps);
  depsRef.current = deps;
  const tRef = useRef(t);
  tRef.current = t;

  function onVoiceKickedPush(raw: unknown) {
    const d = depsRef.current;
    if (!isKickedFromCurrentVoice(raw, d.getVoiceChannelId())) return;
    d.leaveVoice();
    d.onNotice(tRef.current("voice.kicked.notice"));
  }

  return { onVoiceKickedPush };
}
