import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DeviceOption } from "@wavvon/ui";

const supportsOutput = typeof AudioContext !== "undefined"
  && typeof (AudioContext.prototype as { setSinkId?: unknown }).setSinkId === "function";

// Screen-share audio plays from a media element, which routes on its own.
const supportsMediaOutput = typeof HTMLMediaElement !== "undefined"
  && typeof (HTMLMediaElement.prototype as { setSinkId?: unknown }).setSinkId === "function";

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
    outputs: outputs.map(option),
    outputUnsupported: !supportsOutput,
    mediaOutputs: supportsMediaOutput ? outputs.map(option) : undefined,
    refresh,
  };
}
