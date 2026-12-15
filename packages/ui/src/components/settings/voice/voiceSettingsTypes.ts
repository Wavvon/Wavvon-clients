import type { BackgroundMode } from "../../../utils/backgroundProcessor";

export type VoiceMode = "vad" | "ptt";
export type AudioProfileId = "standard" | "music" | "custom";
export type SignalType = "voip" | "audio" | "lowdelay";
export type PacketMs = 20 | 40 | 60;

export interface DeviceOption {
  id: string;
  label: string;
}

/** What "Voce e video" and "Audio avanzato" edit together, as one draft. */
export interface VoiceSettingsValues {
  inputDevice: string;
  outputDevice: string;
  mode: VoiceMode;
  vadThreshold: number;
  pttKey: string;
  profile: AudioProfileId;
  customApp: SignalType;
  /** null is "Auto". */
  customBitrate: number | null;
  customNoiseSuppress: boolean;
  customVad: boolean;
  customFrameMs: PacketMs;
  customComplexity: number;
  mediaOutputDevice: string;
  cameraDevice: string;
  bgMode: BackgroundMode;
  bgSource: string | null;
}

export interface MicTestState {
  testing: boolean;
  /** Raw RMS of the capture, 0..1, on the same scale as the sensitivity. */
  level: number;
  onToggle: (inputDevice: string) => void;
  /** The test sends the mic to the speakers, so the user hears themselves. */
  playsBack?: boolean;
}

export type StoredVoiceValues = Omit<VoiceSettingsValues, "cameraDevice" | "bgMode" | "bgSource">;
