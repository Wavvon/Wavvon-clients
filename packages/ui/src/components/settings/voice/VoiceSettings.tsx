import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { loadBgMode, loadBgSource, saveBg } from "../../../utils/backgroundProcessor";
import { useDraftSection } from "../SettingsDraft";
import { useSettingsSubpage } from "../SettingsSubpage";
import { AudioAdvancedPage } from "./AudioAdvancedPage";
import { VoicePage } from "./VoicePage";
import type { DeviceOption, MicTestState, StoredVoiceValues, VoiceSettingsValues } from "./voiceSettingsTypes";

const CAMERA_KEY = "wavvon.videoInputDevice";

interface Props {
  /** What the app has stored now; the camera and its background are kept here, in the browser's storage. */
  saved: StoredVoiceValues;
  /** Persists the draft's audio values; throws on failure so the draft is kept. */
  onSave: (values: StoredVoiceValues) => Promise<void>;
  inputs: DeviceOption[];
  outputs: DeviceOption[];
  outputUnsupported?: boolean;
  /** Where a shared screen's sound can go; absent where the app cannot route it. */
  mediaOutputs?: DeviceOption[];
  micTest: MicTestState;
}

function loadCamera() {
  let cameraDevice = "";
  try { cameraDevice = localStorage.getItem(CAMERA_KEY) ?? ""; } catch { /* no storage */ }
  return { cameraDevice, bgMode: loadBgMode(), bgSource: loadBgSource() };
}

function differing(a: VoiceSettingsValues, b: VoiceSettingsValues): (keyof VoiceSettingsValues)[] {
  return (Object.keys(a) as (keyof VoiceSettingsValues)[]).filter((k) => a[k] !== b[k]);
}

/** Voce e video and its second level, Audio avanzato, edited as one draft. */
export function VoiceSettings({ saved, onSave, inputs, outputs, outputUnsupported, mediaOutputs, micTest }: Props) {
  const { t } = useTranslation();
  const [camera, setCamera] = useState(loadCamera);
  const base = useMemo<VoiceSettingsValues>(() => ({ ...saved, ...camera }), [JSON.stringify(saved), camera]); // eslint-disable-line react-hooks/exhaustive-deps
  const [draft, setDraft] = useState(base);
  const [advanced, setAdvanced] = useState(false);
  const prevBase = useRef(base);

  // A change arriving from outside (settings finished loading, another window)
  // replaces the draft only when the draft held nothing of its own.
  useEffect(() => {
    const prev = prevBase.current;
    prevBase.current = base;
    setDraft((d) => (differing(d, prev).length === 0 ? base : d));
  }, [base]);

  const patch = useCallback((p: Partial<VoiceSettingsValues>) => setDraft((d) => ({ ...d, ...p })), []);

  const changed = differing(draft, base);

  async function save() {
    const { cameraDevice, bgMode, bgSource, ...audio } = draft;
    if (changed.some((k) => k !== "cameraDevice" && k !== "bgMode" && k !== "bgSource")) await onSave(audio);
    if (changed.some((k) => k === "cameraDevice" || k === "bgMode" || k === "bgSource")) {
      try {
        if (cameraDevice) localStorage.setItem(CAMERA_KEY, cameraDevice);
        else localStorage.removeItem(CAMERA_KEY);
      } catch { /* no storage */ }
      saveBg(bgMode, bgSource);
      setCamera({ cameraDevice, bgMode, bgSource });
      // The live call re-reads the camera and its background on this event.
      window.dispatchEvent(new Event("wavvon:bgchange"));
    }
  }

  useDraftSection("voice", changed.length, save, () => setDraft(base));

  useSettingsSubpage(advanced ? { title: t("settings.voice.page.advanced_title"), onBack: () => setAdvanced(false) } : null);

  return advanced ? (
    <AudioAdvancedPage values={draft} patch={patch} mediaOutputs={mediaOutputs} />
  ) : (
    <VoicePage
      values={draft}
      patch={patch}
      inputs={inputs}
      outputs={outputs}
      outputUnsupported={outputUnsupported}
      micTest={micTest}
      onAdvanced={() => setAdvanced(true)}
    />
  );
}
