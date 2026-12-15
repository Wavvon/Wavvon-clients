import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AttachmentSettings } from "../../types";
import { formatBytes } from "../../utils/contentFiles";
import { ErrorRetry } from "../ErrorRetry";
import { useDraftSection } from "../settings/SettingsDraft";
import { SettingsCard, SettingsCardRow } from "../settings/voice/SettingsCard";

const MB = 1024 * 1024;
const GB = 1024 * MB;

export interface AttachmentSettingsActions {
  getSettings: () => Promise<AttachmentSettings>;
  saveSettings: (patch: Partial<Omit<AttachmentSettings, "attachments_usage">>) => Promise<void>;
}

type Key = Exclude<keyof AttachmentSettings, "attachments_usage">;

/** The hub stores the total in bytes; the page edits it in GB. */
const CAP_MIN_GB = 0.1;
const CAP_MAX_GB = 10240;
/** "Mai" and the usual spans; a value set some other way is offered too. */
const RETENTION_DAYS = [0, 7, 30, 90, 180, 365, 730];

function gb(bytes: number): string {
  return String(Math.round((bytes / GB) * 10) / 10);
}

function draftOf(s: AttachmentSettings): Record<Key, string> {
  return {
    max_attachments_per_message: String(s.max_attachments_per_message),
    attachments_cap_bytes: gb(s.attachments_cap_bytes),
    attachments_warn_percent: String(s.attachments_warn_percent),
    attachments_retention_days: String(s.attachments_retention_days),
  };
}

function valueOf(key: Key, text: string): number {
  const n = Number(text.replace(",", "."));
  return key === "attachments_cap_bytes" ? Math.round(n * GB) : Math.round(n);
}

interface Props {
  /** Present on a hub advertising `attachments.stored`; without it only the
   *  per-message size is the hub's to set. */
  actions?: AttachmentSettingsActions;
  /** Per-message total in bytes, part of the hub settings' own draft. */
  maxAttachmentBytes: number;
  onMaxAttachmentBytesChange: (bytes: number) => void;
}

/** H-Allegati: how much of the hub's disk attachments use, the limits a
 *  message and the hub are held to, and when old attachments go. */
export function AttachmentSettingsSection({ actions, maxAttachmentBytes, onMaxAttachmentBytesChange }: Props) {
  const { t, i18n } = useTranslation();
  const [settings, setSettings] = useState<AttachmentSettings | null>(null);
  const [draft, setDraft] = useState<Record<Key, string> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  /** `sent` is the draft a save just sent: a field changed since then is an
   *  edit made while saving, and the read-back must not overwrite it
   *  (Wavvon-clients#769). */
  async function load(sent?: Record<Key, string>) {
    if (!actions) return;
    setLoadError(null);
    try {
      const s = await actions.getSettings();
      setSettings(s);
      const fresh = draftOf(s);
      setDraft((d) => {
        if (!sent || !d) return fresh;
        const next = { ...fresh };
        for (const key of Object.keys(d) as Key[]) if (d[key] !== sent[key]) next[key] = d[key];
        return next;
      });
    } catch (e) {
      setLoadError(String(e));
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const patch: Partial<Record<Key, number>> = {};
  if (settings && draft) {
    for (const key of Object.keys(draft) as Key[]) {
      const next = valueOf(key, draft[key]);
      if (draft[key] !== draftOf(settings)[key] && Number.isFinite(next) && next !== settings[key]) patch[key] = next;
    }
  }
  useDraftSection(
    "attachments",
    Object.keys(patch).length,
    async () => {
      try {
        await actions!.saveSettings(patch);
      } catch {
        throw new Error(t("hub.admin.attachment_settings.save_failed"));
      }
      await load(draft ?? undefined);
    },
    () => { if (settings) setDraft(draftOf(settings)); },
  );

  const set = (key: Key) => (value: string) => setDraft((d) => (d ? { ...d, [key]: value } : d));
  const usage = settings?.attachments_usage;
  const pct = usage && usage.cap_bytes > 0 ? Math.min(100, (usage.used_bytes / usage.cap_bytes) * 100) : 0;
  const retention = draft ? Number(draft.attachments_retention_days) : 0;
  const retentionOptions = RETENTION_DAYS.includes(retention) ? RETENTION_DAYS : [...RETENTION_DAYS, retention].sort((a, b) => a - b);

  return (
    <section>
      <h1>{t("settings.menu.hub.attachments")}</h1>
      <p className="st-lead">{t("hub.admin.attachment_settings.lead")}</p>
      {actions && !settings && loadError && <ErrorRetry message={loadError} onRetry={load} />}

      {usage && (
        <div className="st-alert ct-usage" role="status">
          <div className="st-alert-text">
            <strong>{t("hub.admin.attachment_settings.used", { used: formatBytes(usage.used_bytes, i18n.language), cap: formatBytes(usage.cap_bytes, i18n.language) })}</strong>
            <span className="ct-bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
            {usage.warning && <span className="ct-usage-warning">{t("hub.admin.attachment_settings.warning")}</span>}
            {usage.evictions > 0 && <span>{t("hub.admin.attachment_settings.evictions", { count: usage.evictions })}</span>}
          </div>
        </div>
      )}

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.attachment_settings.limits")}</h2>
        <SettingsCard>
          <SettingsCardRow title={t("hub.admin.attachment_settings.per_message")}>
            <label className="pp-unit-field">
              <input
                type="number"
                aria-label={t("hub.admin.attachment_settings.per_message")}
                min={1}
                max={8}
                step={1}
                value={Math.max(1, Math.round(maxAttachmentBytes / MB))}
                onChange={(e) => onMaxAttachmentBytesChange(Number(e.target.value) * MB)}
              />
              <span>MB</span>
            </label>
          </SettingsCardRow>
          {draft && (
            <>
              <SettingsCardRow title={t("hub.admin.attachment_settings.files")}>
                <input
                  type="number"
                  className="hb-number"
                  aria-label={t("hub.admin.attachment_settings.files")}
                  min={1}
                  max={25}
                  value={draft.max_attachments_per_message}
                  onChange={(e) => set("max_attachments_per_message")(e.target.value)}
                />
              </SettingsCardRow>
              <SettingsCardRow title={t("hub.admin.attachment_settings.total")}>
                <label className="pp-unit-field">
                  <input
                    type="number"
                    aria-label={t("hub.admin.attachment_settings.total")}
                    min={CAP_MIN_GB}
                    max={CAP_MAX_GB}
                    step={0.1}
                    value={draft.attachments_cap_bytes}
                    onChange={(e) => set("attachments_cap_bytes")(e.target.value)}
                  />
                  <span>GB</span>
                </label>
              </SettingsCardRow>
              <SettingsCardRow title={t("hub.admin.attachment_settings.warn")}>
                <label className="pp-unit-field">
                  <input
                    type="number"
                    aria-label={t("hub.admin.attachment_settings.warn")}
                    min={50}
                    max={99}
                    value={draft.attachments_warn_percent}
                    onChange={(e) => set("attachments_warn_percent")(e.target.value)}
                  />
                  <span>%</span>
                </label>
              </SettingsCardRow>
            </>
          )}
        </SettingsCard>
      </div>

      {draft && (
        <div className="vs-group">
          <h2 className="vs-group-title">{t("hub.admin.attachment_settings.cleanup")}</h2>
          <SettingsCard>
            <SettingsCardRow
              title={t("hub.admin.attachment_settings.retention")}
              description={t("hub.admin.attachment_settings.retention_desc")}
              htmlFor="attachment-retention"
            >
              <select
                id="attachment-retention"
                value={String(retention)}
                onChange={(e) => set("attachments_retention_days")(e.target.value)}
              >
                {retentionOptions.map((d) => (
                  <option key={d} value={d}>{retentionLabel(t, d)}</option>
                ))}
              </select>
            </SettingsCardRow>
          </SettingsCard>
        </div>
      )}
    </section>
  );
}

function retentionLabel(t: (k: string, v?: Record<string, unknown>) => string, days: number): string {
  if (days === 0) return t("hub.admin.attachment_settings.never");
  if (days % 365 === 0) return t("hub.admin.attachment_settings.years", { count: days / 365 });
  if (days % 30 === 0 && days >= 180) return t("hub.admin.attachment_settings.months", { count: days / 30 });
  return t("hub.admin.attachment_settings.days", { count: days });
}
