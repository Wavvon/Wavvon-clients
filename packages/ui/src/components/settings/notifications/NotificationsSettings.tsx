import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useDraftSection } from "../SettingsDraft";
import { Switch } from "../Switch";
import { SettingsCard, SettingsCardRow } from "../voice/SettingsCard";

export interface NotificationValues {
  mentionSound: boolean;
  voiceSounds: boolean;
  /** Shown as "Compleanni": the cake beside whoever has one today. */
  birthdays: boolean;
  closedApp: boolean;
}

interface Props {
  saved: NotificationValues;
  /** Persists what changed; throws on failure so the draft is kept. */
  onSave: (changed: Partial<NotificationValues>) => Promise<void>;
  /** Notifications while Wavvon is closed; absent where the app has no such channel. */
  closedApp?: { supported: boolean; denied: boolean };
  /** Running inside an app shell: the permission is the app's, not a site's. */
  appShell?: boolean;
}

function systemPermission(): NotificationPermission | "unsupported" {
  return typeof Notification !== "undefined" ? Notification.permission : "unsupported";
}

/** U-Notifiche: sounds and alerts for this device. */
export function NotificationsSettings({ saved, onSave, closedApp, appShell }: Props) {
  const { t } = useTranslation();
  const [edits, setEdits] = useState<Partial<NotificationValues>>({});
  const [permission, setPermission] = useState(systemPermission);
  const values = { ...saved, ...edits };
  const changed = (Object.keys(edits) as (keyof NotificationValues)[]).filter((k) => edits[k] !== saved[k]);
  const patch = (p: Partial<NotificationValues>) => setEdits((e) => ({ ...e, ...p }));

  async function save() {
    const out: Partial<NotificationValues> = {};
    for (const k of changed) (out[k] as boolean) = values[k];
    await onSave(out);
    setEdits({});
  }

  useDraftSection("notifications", changed.length, save, () => setEdits({}));

  async function request() {
    if (typeof Notification === "undefined") return;
    try {
      await Notification.requestPermission();
    } catch {
      // the browser refused to ask; the state below says so
    }
    setPermission(systemPermission());
  }

  const systemDesc = appShell
    ? t(`settings.notif.system_desc_app.${permission}`)
    : t(`settings.notif.system_desc.${permission}`);
  // Blocked is said once, on the row above; this one only points at it.
  const blocked = (!appShell && permission === "denied") || !!closedApp?.denied;
  const closedAppDisabled = !closedApp?.supported || blocked;
  const closedDesc = !closedApp
    ? t("settings.notif.closed_app_unavailable")
    : blocked
      ? t("settings.notif.closed_needs_system")
      : !closedApp.supported
        ? t("settings.notifications.push.unsupported")
        : t("settings.notif.closed_desc");

  return (
    <section>
      <h1>{t("settings.menu.user.notifications")}</h1>
      <p>{t("settings.page.device_only")}</p>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("settings.notif.sounds")}</h2>
        <SettingsCard>
          <SettingsCardRow title={t("settings.notif.mention_sound")} htmlFor="notif-mention">
            <Switch id="notif-mention" label={t("settings.notif.mention_sound")} checked={values.mentionSound} onChange={(mentionSound) => patch({ mentionSound })} />
          </SettingsCardRow>
          <SettingsCardRow title={t("settings.notif.voice_sounds")} description={t("settings.notif.voice_sounds_desc")} htmlFor="notif-voice">
            <Switch id="notif-voice" label={t("settings.notif.voice_sounds")} checked={values.voiceSounds} onChange={(voiceSounds) => patch({ voiceSounds })} />
          </SettingsCardRow>
        </SettingsCard>
      </div>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("settings.notif.alerts")}</h2>
        <SettingsCard>
          <SettingsCardRow title={t("settings.notif.system")} description={systemDesc}>
            {permission === "default" && <button type="button" className="btn-small btn-primary" onClick={() => void request()}>{t("settings.notif.allow")}</button>}
          </SettingsCardRow>
          <SettingsCardRow
            title={t("settings.notif.closed")}
            description={closedDesc}
            htmlFor="notif-closed"
          >
            <Switch id="notif-closed" label={t("settings.notif.closed")} checked={values.closedApp && !closedAppDisabled} disabled={closedAppDisabled} onChange={(closedAppOn) => patch({ closedApp: closedAppOn })} />
          </SettingsCardRow>
          <SettingsCardRow title={t("settings.notif.birthdays")} description={t("settings.notif.birthdays_desc")} htmlFor="notif-birthdays">
            <Switch id="notif-birthdays" label={t("settings.notif.birthdays")} checked={values.birthdays} onChange={(birthdays) => patch({ birthdays })} />
          </SettingsCardRow>
        </SettingsCard>
      </div>

      <p className="vs-card vs-note">{t("settings.notif.per_hub_note")}</p>
    </section>
  );
}
