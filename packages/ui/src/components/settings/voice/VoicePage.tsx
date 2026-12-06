import { useTranslation } from "react-i18next";
import { MicActivationCards } from "./MicActivationCards";
import { MicTestNote } from "./MicTestNote";
import { SettingsCard, SettingsCardRow } from "./SettingsCard";
import { WebcamCard } from "./WebcamCard";
import type { DeviceOption, MicTestState, VoiceSettingsValues } from "./voiceSettingsTypes";

interface Props {
  values: VoiceSettingsValues;
  patch: (p: Partial<VoiceSettingsValues>) => void;
  inputs: DeviceOption[];
  outputs: DeviceOption[];
  /** The browser cannot route sound to another speaker. */
  outputUnsupported?: boolean;
  micTest: MicTestState;
  onAdvanced: () => void;
}

/** U-Voce: devices, how the mic opens, the webcam. */
export function VoicePage({ values, patch, inputs, outputs, outputUnsupported, micTest, onAdvanced }: Props) {
  const { t } = useTranslation();
  const systemDefault = t("settings.voice.devices.system_default");
  const gate = { enabled: values.mode === "vad" && values.profile !== "music" && (values.profile !== "custom" || values.customVad), threshold: values.vadThreshold };
  const options = (list: DeviceOption[]) => list.map((d) => <option key={d.id} value={d.id}>{d.label}</option>);
  return (
    <section>
      <h1>{t("settings.menu.user.voice")}</h1>
      <p>{t("settings.voice.page.subtitle")}</p>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("settings.voice.page.devices")}</h2>
        <SettingsCard>
          <SettingsCardRow title={t("settings.voice.microphone")} htmlFor="voice-input" below={<MicTestNote micTest={micTest} gate={gate} />}>
            <div className="vs-inline">
              <select id="voice-input" value={values.inputDevice} onChange={(e) => patch({ inputDevice: e.target.value })}>
                <option value="">{systemDefault}</option>
                {options(inputs)}
              </select>
              <button type="button" className="btn-small" onClick={() => micTest.onToggle(values.inputDevice)}>
                {micTest.testing ? t("settings.voice.mic_test.stop") : t("settings.voice.page.test")}
              </button>
            </div>
          </SettingsCardRow>
          <SettingsCardRow title={t("settings.voice.page.speakers")} description={outputUnsupported ? t("settings.voice.page.output_unsupported") : undefined} htmlFor="voice-output">
            <select id="voice-output" value={values.outputDevice} disabled={outputUnsupported} onChange={(e) => patch({ outputDevice: e.target.value })}>
              <option value="">{systemDefault}</option>
              {options(outputs)}
            </select>
          </SettingsCardRow>
        </SettingsCard>
        <p className="vs-group-foot">{t("settings.voice.page.next_join")}</p>
      </div>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("settings.voice.page.activation")}</h2>
        <MicActivationCards
          mode={values.mode}
          onMode={(mode) => patch({ mode })}
          threshold={values.vadThreshold}
          onThreshold={(vadThreshold) => patch({ vadThreshold })}
          level={micTest.level}
          pttKey={values.pttKey}
          onPttKey={(pttKey) => patch({ pttKey })}
        />
      </div>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("settings.camera.device_label")}</h2>
        <WebcamCard
          device={values.cameraDevice}
          onDevice={(cameraDevice) => patch({ cameraDevice })}
          mode={values.bgMode}
          source={values.bgSource}
          onBackground={(bgMode, bgSource) => patch({ bgMode, bgSource })}
        />
      </div>

      <p className="vs-advanced-link">
        {t("settings.voice.page.advanced_lead")}{" "}
        <button type="button" className="pc-link" onClick={onAdvanced}>{t("settings.voice.page.advanced_link")}</button>
      </p>
    </section>
  );
}
