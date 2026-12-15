import { useEffect, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { formatDate } from "@wavvon/core";
import { Switch } from "../settings/Switch";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { SettingsListRow } from "../settings/SettingsListRow";

/** The hub's raid response settings (`/admin/settings/lockdown`). */
export interface LockdownSettings {
  enabled: boolean;
  freeze_minutes: number;
  raid_join_threshold: number;
  auto_lockdown: boolean;
  /** The most recent lockdown, on a hub with `moderation.pages`; null if
   *  there never was one, `ended_at` null while it holds. */
  last_lockdown?: { started_at: number; ended_at: number | null } | null;
}

export interface LockdownActions {
  getLockdown: () => Promise<LockdownSettings>;
  putLockdown: (settings: LockdownSettings) => Promise<LockdownSettings>;
}

type T = (key: string, values?: Record<string, unknown>) => string;

/** "20 minuti", "3 ore", "2 giorni": how long a lockdown held. */
export function lockdownSpan(t: T, secs: number): string {
  const minutes = Math.max(1, Math.round(secs / 60));
  if (minutes < 60) return t("hub.admin.mod.raid.span.minutes", { count: minutes });
  if (minutes < 24 * 60) return t("hub.admin.mod.raid.span.hours", { count: Math.round(minutes / 60) });
  return t("hub.admin.mod.raid.span.days", { count: Math.round(minutes / 1440) });
}

const clamp = (v: string, max: number) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));

/** H-Raid: the doors' state with the one button that closes or opens them,
 *  and the automatic lock. Everything applies at once, with no Save: in a
 *  raid there is no time. */
export function RaidPage({ actions }: { actions: LockdownActions }) {
  const { t } = useTranslation();
  const [settings, setSettings] = useState<LockdownSettings | null>(null);
  const [threshold, setThreshold] = useState("");
  const [freeze, setFreeze] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function show(s: LockdownSettings) {
    setSettings(s);
    setThreshold(String(s.raid_join_threshold));
    setFreeze(String(s.freeze_minutes));
  }

  useEffect(() => {
    actions.getLockdown().then(show, (e) => setError(e instanceof Error ? e.message : String(e)));
  }, [actions]);

  async function save(next: LockdownSettings) {
    setSaving(true);
    setError(null);
    try {
      const { enabled, freeze_minutes, raid_join_threshold, auto_lockdown } = next;
      await actions.putLockdown({ enabled, freeze_minutes, raid_join_threshold, auto_lockdown });
      // Read back: the answer to PUT carries no `last_lockdown`, and opening
      // the doors is what writes one.
      show(await actions.getLockdown());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      if (settings) show(settings);
    } finally {
      setSaving(false);
    }
  }

  if (!settings) return error ? <p className="error-text">{error}</p> : null;

  function commitNumbers() {
    if (!settings) return;
    const raid_join_threshold = clamp(threshold, 10000);
    const freeze_minutes = clamp(freeze, 1440);
    if (raid_join_threshold === settings.raid_join_threshold && freeze_minutes === settings.freeze_minutes) {
      show(settings);
      return;
    }
    void save({ ...settings, raid_join_threshold, freeze_minutes });
  }

  const last = settings.last_lockdown;
  const day = (at: number) => formatDate(at, { day: "numeric", month: "long" });
  const detail = settings.enabled
    ? last && last.ended_at === null
      ? t("hub.admin.mod.raid.closed_since", { date: formatDate(last.started_at, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) })
      : null
    : last && last.ended_at !== null
      ? t("hub.admin.mod.raid.last", { date: day(last.started_at), span: lockdownSpan(t, last.ended_at - last.started_at) })
      : null;
  const enter = (e: KeyboardEvent<HTMLInputElement>) => { if (e.key === "Enter") e.currentTarget.blur(); };

  return (
    <section>
      <h1>{t("settings.menu.hub.raid")}</h1>
      <p className="st-lead">{t("hub.admin.mod.raid.lead")}</p>
      {error && <p className="error-text" role="alert">{error}</p>}

      <div className={`st-alert md-doors${settings.enabled ? " closed" : ""}`} role="status">
        <div className="st-alert-text">
          <strong>{t(settings.enabled ? "hub.admin.mod.raid.closed" : "hub.admin.mod.raid.open")}</strong>
          {detail && <span>{detail}</span>}
        </div>
        <button
          type="button"
          className={settings.enabled ? "btn-small" : ["btn-small", "danger"].join(" ")}
          disabled={saving}
          onClick={() => void save({ ...settings, enabled: !settings.enabled })}
        >
          {t(settings.enabled ? "hub.admin.mod.raid.reopen" : "hub.admin.mod.raid.lock_now")}
        </button>
      </div>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.mod.raid.auto")}</h2>
        <SettingsCard>
          <SettingsListRow title={t("hub.admin.mod.raid.auto_on")} description={t("hub.admin.mod.raid.auto_on_desc")}>
            <Switch
              label={t("hub.admin.mod.raid.auto_on")}
              checked={settings.auto_lockdown}
              disabled={saving}
              onChange={(v) => void save({ ...settings, auto_lockdown: v })}
            />
          </SettingsListRow>
          <SettingsListRow title={t("hub.admin.mod.raid.threshold")} description={t("hub.admin.mod.raid.threshold_desc")}>
            <input
              type="number"
              className="hb-number"
              aria-label={t("hub.admin.mod.raid.threshold")}
              min={0}
              max={10000}
              value={threshold}
              disabled={saving}
              onChange={(e) => setThreshold(e.target.value)}
              onBlur={commitNumbers}
              onKeyDown={enter}
            />
          </SettingsListRow>
          <SettingsListRow title={t("hub.admin.mod.raid.freeze")} description={t("hub.admin.mod.raid.freeze_desc")}>
            <label className="pp-unit-field">
              <input
                type="number"
                aria-label={t("hub.admin.mod.raid.freeze")}
                min={0}
                max={1440}
                value={freeze}
                disabled={saving}
                onChange={(e) => setFreeze(e.target.value)}
                onBlur={commitNumbers}
                onKeyDown={enter}
              />
              <span>{t("hub.admin.mod.raid.minutes_unit")}</span>
            </label>
          </SettingsListRow>
        </SettingsCard>
      </div>
      <p className="pp-foot">{t("hub.admin.mod.raid.foot")}</p>
    </section>
  );
}
