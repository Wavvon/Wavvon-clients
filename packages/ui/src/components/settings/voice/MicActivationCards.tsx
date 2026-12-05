import { useTranslation } from "react-i18next";
import { PttKeyField } from "./PttKeyField";
import { SensitivityLine } from "./SensitivityLine";
import type { VoiceMode } from "./voiceSettingsTypes";

interface Props {
  mode: VoiceMode;
  onMode: (m: VoiceMode) => void;
  threshold: number;
  onThreshold: (v: number) => void;
  level: number;
  pttKey: string;
  onPttKey: (code: string) => void;
}

/** "Quando si accende il microfono": two cards, one picked. */
export function MicActivationCards({ mode, onMode, threshold, onThreshold, level, pttKey, onPttKey }: Props) {
  const { t } = useTranslation();
  return (
    <div className="vs-mode-cards" role="radiogroup" aria-label={t("settings.voice.page.activation")}>
      <div className={`vs-mode-card${mode === "vad" ? " selected" : ""}`}>
        <label className="vs-mode-head">
          <input type="radio" name="voice-mode" checked={mode === "vad"} onChange={() => onMode("vad")} />
          {t("settings.voice.page.vad_title")}
        </label>
        <p className="vs-mode-desc">{t("settings.voice.page.vad_desc")}</p>
        <SensitivityLine level={level} threshold={threshold} onChange={onThreshold} />
        <p className="vs-mode-hint">{t("settings.voice.page.vad_hint")}</p>
      </div>
      <div className={`vs-mode-card${mode === "ptt" ? " selected" : ""}`}>
        <label className="vs-mode-head">
          <input type="radio" name="voice-mode" checked={mode === "ptt"} onChange={() => onMode("ptt")} />
          {t("settings.voice.page.ptt_title")}
        </label>
        <p className="vs-mode-desc">{t("settings.voice.page.ptt_desc")}</p>
        <PttKeyField value={pttKey} onChange={onPttKey} />
        <p className="vs-mode-hint">{t("settings.voice.page.ptt_note")}</p>
      </div>
    </div>
  );
}
