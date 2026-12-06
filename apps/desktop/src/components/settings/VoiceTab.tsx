import { useMemo } from "react";
import { VoiceSettings, type StoredVoiceValues } from "@wavvon/ui";
import type { useVoice } from "../../hooks/useVoice";

export function VoiceTab({ voice }: { voice: ReturnType<typeof useVoice> }) {
  const saved = useMemo<StoredVoiceValues>(() => ({
    inputDevice: voice.voiceInputDevice,
    outputDevice: voice.voiceOutputDevice,
    mode: voice.voiceMode,
    vadThreshold: voice.vadThreshold,
    pttKey: voice.pttKey,
    profile: voice.audioProfile,
    customApp: voice.customApp,
    customBitrate: voice.customBitrate,
    customNoiseSuppress: voice.customNoiseSuppress,
    customVad: voice.customVad,
    customFrameMs: voice.customFrameMs,
    customComplexity: voice.customComplexity,
    mediaOutputDevice: voice.mediaOutputDeviceId,
  }), [
    voice.voiceInputDevice, voice.voiceOutputDevice, voice.voiceMode, voice.vadThreshold, voice.pttKey,
    voice.audioProfile, voice.customApp, voice.customBitrate, voice.customNoiseSuppress, voice.customVad,
    voice.customFrameMs, voice.customComplexity, voice.mediaOutputDeviceId,
  ]);

  return (
    <VoiceSettings
      saved={saved}
      onSave={voice.saveVoiceValues}
      inputs={voice.audioInputs.map((d) => ({ id: d, label: d }))}
      outputs={voice.audioOutputs.map((d) => ({ id: d, label: d }))}
      mediaOutputs={voice.mediaOutputDevices.map((d) => ({ id: d.deviceId, label: d.label }))}
      micTest={{ testing: voice.micTesting, level: voice.micLevel, onToggle: () => void voice.toggleMicTest(), playsBack: true }}
    />
  );
}
