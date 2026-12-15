import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DeviceOption } from "@wavvon/ui";

// Screen-share audio plays from a media element, which routes on its own.
const supportsMediaOutput = typeof HTMLMediaElement !== "undefined"
  && typeof (HTMLMediaElement.prototype as { setSinkId?: unknown }).setSinkId === "function";

// Voice routes through the AudioContext where it can choose a device, and
// through a media element where only that can (Firefox): see voice.ts.
const supportsOutput = supportsMediaOutput || (typeof AudioContext !== "undefined"
  && typeof (AudioContext.prototype as { setSinkId?: unknown }).setSinkId === "function");

/** Firefox lists speakers only once the page may use the microphone; until
 *  then the list offers its own device prompt, run when the choice is saved
 *  (a click, which the prompt needs). */
export const PICK_OUTPUT = "__pick_output__";
const canPromptOutput = typeof navigator !== "undefined"
  && typeof (navigator.mediaDevices as { selectAudioOutput?: unknown } | undefined)?.selectAudioOutput === "function";

/** Runs the browser's speaker prompt; the chosen device id, or "" if none. */
export async function promptOutputDevice(): Promise<string> {
  try {
    const md = navigator.mediaDevices as MediaDevices & { selectAudioOutput: () => Promise<MediaDeviceInfo> };
    return (await md.selectAudioOutput()).deviceId;
  } catch {
    return "";
  }
}

/** The browser's microphones and speakers. Names stay blank until the mic is allowed once, so `refresh` is called after a test. */
export function useWebAudioDevices() {
  const { t } = useTranslation();
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([]);

  const refresh = useCallback(async () => {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      setInputs(all.filter((d) => d.kind === "audioinput"));
      setOutputs(all.filter((d) => d.kind === "audiooutput"));
    } catch {
      setInputs([]);
      setOutputs([]);
    }
  }, []);

  useEffect(() => {
    void refresh();
    navigator.mediaDevices?.addEventListener?.("devicechange", refresh);
    return () => navigator.mediaDevices?.removeEventListener?.("devicechange", refresh);
  }, [refresh]);

  const option = (d: MediaDeviceInfo, i: number): DeviceOption => ({
    id: d.deviceId,
    label: d.label || t("settings.voice.devices.unnamed", { n: i + 1 }),
  });

  return {
    inputs: inputs.map(option),
    outputs: outputs.length === 0 && supportsOutput && canPromptOutput
      ? [{ id: PICK_OUTPUT, label: t("settings.voice.devices.pick_output") }]
      : outputs.map(option),
    outputUnsupported: !supportsOutput,
    mediaOutputs: supportsMediaOutput ? outputs.map(option) : undefined,
    refresh,
  };
}
