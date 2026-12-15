import { useState } from "react";
import { VoiceSettings, type StoredVoiceValues } from "@wavvon/ui";
import { loadPttConfig, savePttConfig } from "../../../utils/pttConfig";
import { PICK_OUTPUT, promptOutputDevice, useWebAudioDevices } from "../useWebAudioDevices";
import { readMediaOutputDevice, writeMediaOutputDevice } from "../../../hooks/useMediaOutputDevice";
import { useWebMicTest } from "../useWebMicTest";

// The voice audio profile is persisted under this key; App reads it when
// joining voice, so the key and shape must stay in sync with App's reader.
const VOICE_PROFILE_KEY = "wavvon.audio_profile";
const INPUT_KEY = "wavvon.audioInputDevice";
const OUTPUT_KEY = "wavvon.audioOutputDevice";

interface AudioProfileConfig {
  profile: "standard" | "music" | "custom";
  customBitrate: number | null;
  customApp: "voip" | "audio" | "lowdelay";
  customNoiseSuppress: boolean;
  customVad: boolean;
  /** Sensitivity that applies under every gating profile. */
  vadThreshold: number;
  /** Overrides vadThreshold inside custom only; saved equal to it, since the
   *  settings page has a single sensitivity. */
  customVadThreshold: number;
  customChannels: 1 | 2;
  customFrameMs: 20 | 40 | 60;
  customComplexity: number;
}

const DEFAULT_AUDIO_PROFILE: AudioProfileConfig = {
  profile: "standard",
  customBitrate: null,
  customApp: "voip",
  customNoiseSuppress: true,
  customVad: true,
  vadThreshold: 0.02,
  customVadThreshold: 0.02,
  customChannels: 1,
  customFrameMs: 20,
  customComplexity: 9,
};

function loadAudioProfile(): AudioProfileConfig {
  try {
    const raw = localStorage.getItem(VOICE_PROFILE_KEY);
    if (raw) return { ...DEFAULT_AUDIO_PROFILE, ...(JSON.parse(raw) as Partial<AudioProfileConfig>) };
  } catch { /* use defaults */ }
  return DEFAULT_AUDIO_PROFILE;
}

function stored(key: string): string {
  try { return localStorage.getItem(key) ?? ""; } catch { return ""; }
}

function loadValues(): StoredVoiceValues {
  const p = loadAudioProfile();
  const ptt = loadPttConfig();
  return {
    inputDevice: stored(INPUT_KEY),
    outputDevice: stored(OUTPUT_KEY),
    mode: ptt.enabled ? "ptt" : "vad",
    vadThreshold: p.vadThreshold,
    pttKey: ptt.key,
    profile: p.profile,
    customApp: p.customApp,
    customBitrate: p.customBitrate,
    customNoiseSuppress: p.customNoiseSuppress,
    customVad: p.customVad,
    customFrameMs: p.customFrameMs,
    customComplexity: p.customComplexity,
    mediaOutputDevice: readMediaOutputDevice(),
  };
}

function setOrRemove(key: string, value: string) {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch { /* no storage */ }
}

export function VoiceTab() {
  const [saved, setSaved] = useState(loadValues);
  const devices = useWebAudioDevices();
  const micTest = useWebMicTest(() => void devices.refresh());

  async function save(v: StoredVoiceValues) {
    if (v.outputDevice === PICK_OUTPUT) {
      v = { ...v, outputDevice: await promptOutputDevice() };
      void devices.refresh();
    }
    const prev = loadAudioProfile();
    localStorage.setItem(VOICE_PROFILE_KEY, JSON.stringify({
      ...prev,
      profile: v.profile,
      customBitrate: v.customBitrate,
      customApp: v.customApp,
      customNoiseSuppress: v.customNoiseSuppress,
      customVad: v.customVad,
      vadThreshold: v.vadThreshold,
      customVadThreshold: v.vadThreshold,
      customFrameMs: v.customFrameMs,
      customComplexity: v.customComplexity,
    }));
    setOrRemove(INPUT_KEY, v.inputDevice);
    setOrRemove(OUTPUT_KEY, v.outputDevice);
    savePttConfig({ enabled: v.mode === "ptt", key: v.pttKey });
    writeMediaOutputDevice(v.mediaOutputDevice);
    setSaved(loadValues());
  }

  return (
    <VoiceSettings
      saved={saved}
      onSave={save}
      inputs={devices.inputs}
      outputs={devices.outputs}
      outputUnsupported={devices.outputUnsupported}
      mediaOutputs={devices.mediaOutputs}
      micTest={micTest}
    />
  );
}
