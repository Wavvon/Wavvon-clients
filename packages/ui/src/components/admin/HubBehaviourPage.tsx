import { useTranslation } from "react-i18next";
import type { Channel } from "@wavvon/core";
import type { NameColorMode } from "../../types";
import { moveChannelOptions } from "../../utils/voiceMove";
import { Switch } from "../settings/Switch";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { SettingsListRow } from "../settings/SettingsListRow";

// `Intl.supportedValuesOf` isn't in every configured lib target here yet
// (TS lib.esnext.intl); cast locally rather than widen the whole app's lib
// set for one feature-detected call.
const supportedTimeZones = (Intl as unknown as { supportedValuesOf?: (key: "timeZone") => string[] })
  .supportedValuesOf;

const AFK_TIMEOUTS = [60, 300, 600, 900, 1800, 3600];
const NAME_COLOR_MODES: NameColorMode[] = ["role_over_user", "user_over_role", "role_only", "user_only", "none"];
export const FAREWELL_MAX = 280;

interface Props {
  channels: Channel[];
  timezone: string;
  onTimezoneChange: (v: string) => void;
  birthdaysEnabled: boolean;
  onBirthdaysEnabledChange: (v: boolean) => void;
  nameColorMode: NameColorMode;
  onNameColorModeChange: (v: NameColorMode) => void;
  afkChannelId: string;
  onAfkChannelIdChange: (v: string) => void;
  afkTimeoutSecs: number;
  onAfkTimeoutSecsChange: (v: number) => void;
  maxChannelDepth: number;
  onMaxChannelDepthChange: (v: number) => void;
  farewellLabel: string;
  onFarewellLabelChange: (v: string) => void;
}

/** H-Comportamento: everyday behaviour of the hub. Every field is part of the page's draft. */
export function HubBehaviourPage(p: Props) {
  const { t } = useTranslation();
  const timeouts = AFK_TIMEOUTS.includes(p.afkTimeoutSecs) ? AFK_TIMEOUTS : [...AFK_TIMEOUTS, p.afkTimeoutSecs].sort((a, b) => a - b);
  return (
    <section>
      <h1>{t("settings.menu.hub.behaviour")}</h1>
      <p className="st-lead">{t("hub.admin.behaviour.lead")}</p>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.behaviour.general")}</h2>
        <SettingsCard>
          <SettingsListRow title={t("hub.admin.behaviour.timezone")} description={t("hub.admin.behaviour.timezone_hint")}>
            {typeof supportedTimeZones === "function" ? (
              <select aria-label={t("hub.admin.behaviour.timezone")} value={p.timezone} onChange={(e) => p.onTimezoneChange(e.target.value)}>
                <option value="">{t("hub.admin.overview.timezone_unset")}</option>
                {supportedTimeZones("timeZone").map((tz) => <option key={tz} value={tz}>{tz}</option>)}
              </select>
            ) : (
              <span className="muted">{t("hub.admin.overview.timezone_unsupported")}</span>
            )}
          </SettingsListRow>
          <SettingsListRow title={t("hub.admin.behaviour.birthdays")} description={t("hub.admin.behaviour.birthdays_hint")}>
            <Switch label={t("hub.admin.behaviour.birthdays")} checked={p.birthdaysEnabled} onChange={p.onBirthdaysEnabledChange} />
          </SettingsListRow>
          <SettingsListRow title={t("hub.admin.behaviour.name_colors")} description={t("hub.admin.behaviour.name_colors_hint")}>
            <select aria-label={t("hub.admin.behaviour.name_colors")} value={p.nameColorMode} onChange={(e) => p.onNameColorModeChange(e.target.value as NameColorMode)}>
              {NAME_COLOR_MODES.map((m) => <option key={m} value={m}>{t(`hub.admin.overview.name_colors.${m}`)}</option>)}
            </select>
          </SettingsListRow>
        </SettingsCard>
      </div>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.behaviour.channels")}</h2>
        <SettingsCard>
          <SettingsListRow title={t("hub.admin.behaviour.afk_channel")} description={t("hub.admin.behaviour.afk_channel_hint")}>
            <select aria-label={t("hub.admin.behaviour.afk_channel")} value={p.afkChannelId} onChange={(e) => p.onAfkChannelIdChange(e.target.value)}>
              <option value="">{t("hub.admin.behaviour.afk_channel_none")}</option>
              {moveChannelOptions(p.channels).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            {p.afkChannelId && (
              <select aria-label={t("hub.admin.overview.afk_timeout")} value={p.afkTimeoutSecs} onChange={(e) => p.onAfkTimeoutSecsChange(Number(e.target.value))}>
                {timeouts.map((s) => (
                  <option key={s} value={s}>
                    {s % 3600 === 0 ? t("hub.admin.behaviour.afk_after_hours", { count: s / 3600 }) : t("hub.admin.behaviour.afk_after_minutes", { count: Math.round(s / 60) })}
                  </option>
                ))}
              </select>
            )}
          </SettingsListRow>
          <SettingsListRow title={t("hub.admin.behaviour.max_depth")} description={t("hub.admin.behaviour.max_depth_hint")}>
            <input
              type="number"
              className="hb-number"
              aria-label={t("hub.admin.behaviour.max_depth")}
              min={0}
              max={20}
              value={p.maxChannelDepth}
              onChange={(e) => p.onMaxChannelDepthChange(Number(e.target.value))}
            />
          </SettingsListRow>
        </SettingsCard>
      </div>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.behaviour.farewell_section")}</h2>
        <SettingsCard>
          <SettingsListRow title={t("hub.admin.behaviour.farewell")} description={t("hub.admin.behaviour.farewell_hint", { max: FAREWELL_MAX })}>
            <span className="muted">{t("hub.admin.behaviour.farewell_count", { count: p.farewellLabel.length, max: FAREWELL_MAX })}</span>
          </SettingsListRow>
          <div className="vs-row">
            <input
              type="text"
              className="hb-wide"
              aria-label={t("hub.admin.behaviour.farewell")}
              maxLength={FAREWELL_MAX}
              value={p.farewellLabel}
              placeholder={t("hub.admin.overview.farewell_label_placeholder")}
              onChange={(e) => p.onFarewellLabelChange(e.target.value)}
            />
          </div>
        </SettingsCard>
      </div>
    </section>
  );
}
