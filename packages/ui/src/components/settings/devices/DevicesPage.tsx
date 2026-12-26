import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { formatDate, formatRelative } from "@wavvon/core";
import type { DeviceView, IdentityStatus } from "../../../identityTypes";
import { DEFAULT_IDLE_DAYS, IDLE_DAY_CHOICES, isCutOff } from "../../../identityTypes";
import { SettingsCard } from "../voice/SettingsCard";
import { SettingsListRow } from "../SettingsListRow";
import { hubErrorText } from "../../../utils/hubErrorText";

interface Props {
  status: IdentityStatus | null;
  devices: DeviceView[] | null;
  /** Local names the user gave devices on this machine, by subkey. */
  aliases?: Record<string, string>;
  onRename?: (subkey: string, name: string) => void;
  error?: string | null;
  busy?: boolean;
  /** Opens Settings → Identity & recovery, where a home hub is chosen. */
  onChooseHomeHub: () => void;
  /** Master: starts linking with the idle limit and history choice of the link dialog. */
  onLink: (idleDays: number, history: boolean) => void;
  /** The linking under way (code, QR, fingerprints), shown under the button. */
  linkFlow?: ReactNode;
  onUnlink: (d: DeviceView) => void;
  onIdleDays: (d: DeviceView, days: number) => void;
  /** Master: hands the master role to `d`, once it offered and the fingerprints match. */
  onMakeMaster: (d: DeviceView) => void;
  /** The transfer under way. */
  transferFlow?: ReactNode;
  /** Linked device: offers itself to the master; the flow shows the fingerprint. */
  onBecomeMaster: () => void;
  /** Linked device: signs its own retirement and deletes the account here. */
  onRemoveThisDevice: () => void;
}

function idleText(t: (k: string, o?: Record<string, unknown>) => string, days?: number): string {
  if (days === undefined) return t("devices.idle.unset");
  return days === 0 ? t("devices.idle.never") : t("devices.idle.days", { count: days });
}

/** Settings → Devices (identity-control-ux.md §5): one list on every device;
 *  the master manages, a linked device reads. */
export function DevicesPage(props: Props) {
  const { status, devices, aliases, onRename, error, busy } = props;
  const { t } = useTranslation();
  const [linkOpen, setLinkOpen] = useState(false);
  const [idle, setIdle] = useState<number>(DEFAULT_IDLE_DAYS);
  const [history, setHistory] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);

  const noHub = !status || (status.homeHubs !== null && status.homeHubs.length === 0);
  const cutOff = isCutOff(status);
  const isMaster = !!status?.isMaster;
  const master = status?.masterLabel ?? t("identity.master_unknown");
  const name = (d: DeviceView) => aliases?.[d.subkey] ?? (d.label || t("settings.devices.page.unnamed"));

  return (
    <section>
      <h1>{t("settings.menu.user.devices")}</h1>
      <p className="st-lead">{t("devices.page.lead")}</p>

      {noHub && (
        <div className="identity-banner identity-banner-warning" role="status">
          <p className="identity-banner-text">{t("identity.needs_home_hub")}</p>
          <div className="identity-banner-actions">
            <button type="button" className="btn-small" onClick={props.onChooseHomeHub}>{t("identity.page.choose_hub")}</button>
          </div>
        </div>
      )}
      {!noHub && !isMaster && !cutOff && <p className="st-lead">{t("devices.page.slave", { master })}</p>}

      <div className="vs-group">
        <h2 className="vs-group-title">{t("settings.devices.page.linked")}</h2>
        <SettingsCard>
          {cutOff && <p className="muted vs-row">{t("identity.notice.detached")}</p>}
          {!noHub && !cutOff && devices === null && !error && <p className="muted vs-row">{t("modal.loading")}</p>}
          {devices?.map((d) => (
            <SettingsListRow
              key={d.deviceId}
              lead={<span className="st-tile" aria-hidden="true" />}
              title={renaming === d.subkey ? (
                <input
                  type="text"
                  autoFocus
                  value={draft}
                  maxLength={48}
                  aria-label={t("settings.account.devices.name_label")}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={() => { setRenaming(null); if (draft.trim()) onRename?.(d.subkey, draft.trim()); }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") { setRenaming(null); if (draft.trim()) onRename?.(d.subkey, draft.trim()); }
                    if (e.key === "Escape") setRenaming(null);
                  }}
                />
              ) : (
                <>
                  {name(d)}{" "}
                  <span className={`device-badge ${d.isMaster ? "device-badge-master" : ""}`}>
                    {d.isMaster ? t("identity.badge.master") : t("identity.badge.linked")}
                  </span>
                  {d.isThisDevice && <span className="muted"> · {t("devices.this_device")}</span>}
                </>
              )}
              description={
                <>
                  {[
                    d.lastSeenAt ? t("devices.last_used", { when: formatRelative(d.lastSeenAt) }) : t("devices.never_seen"),
                    !d.isMaster ? t("devices.idle.label", { value: idleText(t, d.idleDays) }) : null,
                    t("devices.linked_at", { date: formatDate(new Date(d.linkedAt * 1000)) }),
                  ].filter(Boolean).join(" · ")}
                  {d.blocked && <span className="identity-warning-text jn-line">{t("devices.key_changed")}</span>}
                </>
              }
            >
              {onRename && (
                <button type="button" className="btn-small" disabled={busy} onMouseDown={(e) => e.preventDefault()} onClick={() => { setRenaming(d.subkey); setDraft(name(d)); }}>
                  {t("settings.devices.page.rename")}
                </button>
              )}
              {isMaster && !d.isMaster && (
                <>
                  <select
                    aria-label={t("devices.idle.aria", { device: name(d) })}
                    value={d.idleDays ?? ""}
                    disabled={busy}
                    onChange={(e) => props.onIdleDays(d, Number(e.target.value))}
                  >
                    {d.idleDays === undefined && <option value="">{t("devices.idle.unset")}</option>}
                    {IDLE_DAY_CHOICES.map((n) => <option key={n} value={n}>{idleText(t, n)}</option>)}
                  </select>
                  <button type="button" className="btn-small" disabled={busy} onClick={() => props.onMakeMaster(d)}>{t("devices.make_master")}</button>
                  <button type="button" className="btn-small danger" disabled={busy} onClick={() => props.onUnlink(d)}>{t("devices.unlink")}</button>
                </>
              )}
            </SettingsListRow>
          ))}
        </SettingsCard>
        {props.transferFlow}
        {error && !cutOff && <p className="vs-error" role="alert">{hubErrorText(error)}</p>}
      </div>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("settings.devices.page.link_new")}</h2>
        <SettingsCard>
          {!linkOpen && !props.linkFlow && (
            <SettingsListRow title={t("devices.link.title")} description={noHub ? t("identity.needs_home_hub") : !isMaster ? t("devices.page.slave", { master }) : t("devices.link.lead")}>
              <button type="button" className="btn-small btn-primary" disabled={noHub || !isMaster || busy} onClick={() => setLinkOpen(true)}>
                {t("devices.link.button")}
              </button>
            </SettingsListRow>
          )}
          {linkOpen && !props.linkFlow && (
            <div className="vs-row devices-link-dialog">
              <label>
                {t("devices.link.idle")}{" "}
                <select value={idle} onChange={(e) => setIdle(Number(e.target.value))}>
                  {IDLE_DAY_CHOICES.map((n) => <option key={n} value={n}>{idleText(t, n)}</option>)}
                </select>
              </label>
              <p className="muted">{t("devices.link.idle_hint")}</p>
              <label>
                <input type="checkbox" checked={history} onChange={(e) => setHistory(e.target.checked)} /> {t("devices.link.history")}
              </label>
              <div className="st-actions">
                <button type="button" className="btn-small" onClick={() => setLinkOpen(false)}>{t("modal.cancel")}</button>
                <button type="button" className="btn-small btn-primary" onClick={() => { setLinkOpen(false); props.onLink(idle, history); }}>
                  {t("devices.link.show_code")}
                </button>
              </div>
            </div>
          )}
          {props.linkFlow && <div className="vs-row">{props.linkFlow}</div>}
        </SettingsCard>
      </div>

      {!isMaster && !noHub && (
        <div className="vs-group">
          <h2 className="vs-group-title">{t("devices.this_device_group")}</h2>
          <SettingsCard>
            <SettingsListRow title={t("devices.become_master.title")} description={cutOff ? t("identity.notice.detached") : t("devices.become_master.lead", { master })}>
              <button type="button" className="btn-small" disabled={busy || cutOff} onClick={props.onBecomeMaster}>{t("devices.become_master.button")}</button>
            </SettingsListRow>
            <SettingsListRow title={t("devices.remove_this.title")} description={t("devices.remove_this.lead")}>
              {confirmRemove ? (
                <>
                  <button type="button" className="btn-small" onClick={() => setConfirmRemove(false)}>{t("modal.cancel")}</button>
                  <button type="button" className="btn-small danger" disabled={busy} onClick={props.onRemoveThisDevice}>{t("devices.remove_this.confirm")}</button>
                </>
              ) : (
                <button type="button" className="btn-small danger" disabled={busy} onClick={() => setConfirmRemove(true)}>{t("devices.remove_this.button")}</button>
              )}
            </SettingsListRow>
          </SettingsCard>
        </div>
      )}
    </section>
  );
}
