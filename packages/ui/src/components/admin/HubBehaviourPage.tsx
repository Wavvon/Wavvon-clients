import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { Channel } from "@wavvon/core";
import type { NameColorMode } from "../../types";
import { moveChannelOptions } from "../../utils/voiceMove";
import { Switch } from "../settings/Switch";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { SettingsListRow } from "../settings/SettingsListRow";
import { timeZoneOptions } from "../../utils/timeZones";
import { RecoveryAdminTextSection, type RecoveryAdminTextActions } from "./RecoveryAdminTextSection";

const AFK_TIMEOUTS = [60, 300, 600, 900, 1800, 3600];
const NAME_COLOR_MODES: NameColorMode[] = ["role_over_user", "user_over_role", "role_only", "user_only", "none"];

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
  /** On a hub advertising `recovery.admin.guardiantext`: how its admins decide a recovery. */
  recoveryText?: RecoveryAdminTextActions;
}

/** H-Comportamento: everyday behaviour of the hub. Every field is part of the page's draft. */
export function HubBehaviourPage(p: Props) {
  const { t } = useTranslation();
  // About 400 zones, each formatted once per open of the page.
  const zones = useMemo(() => timeZoneOptions(), []);
  const timeouts = AFK_TIMEOUTS.includes(p.afkTimeoutSecs) ? AFK_TIMEOUTS : [...AFK_TIMEOUTS, p.afkTimeoutSecs].sort((a, b) => a - b);
  return (
    <section>
      <h1>{t("settings.menu.hub.behaviour")}</h1>
      <p className="st-lead">{t("hub.admin.behaviour.lead")}</p>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.behaviour.general")}</h2>
        <SettingsCard>
          <SettingsListRow title={t("hub.admin.behaviour.timezone")} description={t("hub.admin.behaviour.timezone_hint")}>
            {zones ? (
              <select aria-label={t("hub.admin.behaviour.timezone")} value={p.timezone} onChange={(e) => p.onTimezoneChange(e.target.value)}>
                <option value="">{t("hub.admin.overview.timezone_unset")}</option>
                {zones.map((z) => <option key={z.zone} value={z.zone}>{`(${z.offsetLabel}) ${z.zone}`}</option>)}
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

      {p.recoveryText && (
        <div className="vs-group">
          <h2 className="vs-group-title">{t("hub.admin.recovery_text.group")}</h2>
          <SettingsCard>
            <RecoveryAdminTextSection actions={p.recoveryText} />
          </SettingsCard>
        </div>
      )}
    </section>
  );
}
