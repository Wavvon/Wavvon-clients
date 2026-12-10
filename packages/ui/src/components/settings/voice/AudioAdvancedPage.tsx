import { useTranslation } from "react-i18next";
import { SettingsCard, SettingsCardRow } from "./SettingsCard";
import type { AudioProfileId, DeviceOption, PacketMs, SignalType, VoiceSettingsValues } from "./voiceSettingsTypes";

interface Props {
  values: VoiceSettingsValues;
  patch: (p: Partial<VoiceSettingsValues>) => void;
  /** Where a shared screen's sound can go; absent where the app cannot route it. */
  mediaOutputs?: DeviceOption[];
}

const PROFILES: { id: AudioProfileId; label: string }[] = [
  { id: "standard", label: "settings.voice.page.profile_standard" },
  { id: "music", label: "settings.voice.page.profile_music" },
  { id: "custom", label: "settings.voice.page.profile_custom" },
];
const SIGNALS: { id: SignalType; label: string }[] = [
  { id: "voip", label: "settings.voice.page.signal_voip" },
  { id: "audio", label: "settings.voice.page.signal_audio" },
  { id: "lowdelay", label: "settings.voice.page.signal_lowdelay" },
];
const PACKETS: PacketMs[] = [20, 40, 60];
const DEFAULT_BITRATE = 64;

function Switch({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <input id={id} type="checkbox" role="switch" className="roles-switch" aria-label={label} checked={checked} onChange={(e) => onChange(e.target.checked)} />;
}

/** U-AudioAvanzato: the second level of Voce e video. */
export function AudioAdvancedPage({ values, patch, mediaOutputs }: Props) {
  const { t } = useTranslation();
  const custom = values.profile === "custom";
  const auto = values.customBitrate === null;
  return (
    <section>
      <h1>{t("settings.voice.page.advanced_title")}</h1>
      <p>{t("settings.voice.page.advanced_subtitle")}</p>
      <p className="vs-group-foot">{t("settings.voice.page.next_join")}</p>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("settings.voice.page.quality")}</h2>
        <SettingsCard>
          <SettingsCardRow title={t("settings.voice.page.profile")} description={t("settings.voice.page.profile_desc")}>
            <div className="vs-seg" role="radiogroup" aria-label={t("settings.voice.page.profile")}>
              {PROFILES.map((p) => (
                <button key={p.id} type="button" role="radio" aria-checked={values.profile === p.id} className={values.profile === p.id ? "active" : undefined} onClick={() => patch({ profile: p.id })}>
                  {t(p.label)}
                </button>
              ))}
            </div>
          </SettingsCardRow>
        </SettingsCard>
      </div>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("settings.voice.page.profile_custom")}</h2>
        <fieldset className="vs-fieldset" disabled={!custom}>
          <SettingsCard>
            <SettingsCardRow title={t("settings.voice.page.signal")} htmlFor="adv-signal">
              <select id="adv-signal" value={values.customApp} onChange={(e) => patch({ customApp: e.target.value as SignalType })}>
                {SIGNALS.map((s) => <option key={s.id} value={s.id}>{t(s.label)}</option>)}
              </select>
            </SettingsCardRow>
            <SettingsCardRow
              title={t("settings.voice.bitrate.label")}
              description={auto ? t("settings.voice.page.bitrate_auto") : t("settings.voice.page.bitrate_value", { kbps: values.customBitrate })}
              htmlFor="adv-bitrate"
            >
              <div className="vs-inline">
                <input
                  id="adv-bitrate"
                  type="range"
                  className="vs-range"
                  min={6}
                  max={320}
                  step={2}
                  disabled={auto}
                  value={values.customBitrate ?? DEFAULT_BITRATE}
                  onChange={(e) => patch({ customBitrate: Number(e.target.value) })}
                />
                <label className="vs-auto" htmlFor="adv-bitrate-auto">{t("settings.voice.page.auto")}</label>
                <Switch id="adv-bitrate-auto" label={t("settings.voice.page.auto")} checked={auto} onChange={(on) => patch({ customBitrate: on ? null : DEFAULT_BITRATE })} />
              </div>
            </SettingsCardRow>
            <SettingsCardRow title={t("settings.voice.noise.label")} htmlFor="adv-noise">
              <Switch id="adv-noise" label={t("settings.voice.noise.label")} checked={values.customNoiseSuppress} onChange={(customNoiseSuppress) => patch({ customNoiseSuppress })} />
            </SettingsCardRow>
            <SettingsCardRow title={t("settings.voice.page.vad_detect")} description={t("settings.voice.page.vad_detect_desc")} htmlFor="adv-vad">
              <Switch id="adv-vad" label={t("settings.voice.page.vad_detect")} checked={values.customVad} onChange={(customVad) => patch({ customVad })} />
            </SettingsCardRow>
            <SettingsCardRow title={t("settings.voice.page.packet")} description={t("settings.voice.page.packet_desc")} htmlFor="adv-packet">
              <select id="adv-packet" value={values.customFrameMs} onChange={(e) => patch({ customFrameMs: Number(e.target.value) as PacketMs })}>
                {PACKETS.map((ms) => <option key={ms} value={ms}>{t("settings.voice.page.packet_ms", { ms })}</option>)}
              </select>
            </SettingsCardRow>
            <SettingsCardRow title={t("settings.voice.complexity.label")} description={t("settings.voice.page.complexity_desc")} htmlFor="adv-complexity">
              <input
                id="adv-complexity"
                type="range"
                className="vs-range"
                min={0}
                max={10}
                step={1}
                value={values.customComplexity}
                onChange={(e) => patch({ customComplexity: Number(e.target.value) })}
              />
            </SettingsCardRow>
          </SettingsCard>
        </fieldset>
      </div>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("settings.voice.page.screen_share")}</h2>
        <SettingsCard>
          <SettingsCardRow title={t("settings.voice.page.media_out")} description={mediaOutputs ? undefined : t("settings.voice.page.output_unsupported")} htmlFor="adv-media-out">
            <select id="adv-media-out" value={values.mediaOutputDevice} disabled={!mediaOutputs} onChange={(e) => patch({ mediaOutputDevice: e.target.value })}>
              <option value="">{t("settings.voice.page.speakers_default")}</option>
              {mediaOutputs?.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
            </select>
          </SettingsCardRow>
        </SettingsCard>
      </div>
    </section>
  );
}
