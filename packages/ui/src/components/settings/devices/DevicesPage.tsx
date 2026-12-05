import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { SettingsCard } from "../voice/SettingsCard";
import { SettingsListRow } from "../SettingsListRow";

export interface DeviceRowData {
  id: string;
  name: string;
  /** What is known of it: "this device · web", "added 3 weeks ago". */
  meta: string;
  isThis: boolean;
  canRevoke: boolean;
}

interface Props {
  devices: DeviceRowData[];
  loading?: boolean;
  busy?: boolean;
  error?: string | null;
  onRename: (id: string, name: string) => void | Promise<void>;
  onRevoke: (id: string) => void;
  /** Step 2: starts a pairing offer. */
  onShowCode: () => void;
  showCodeDisabled?: boolean;
  /** The pairing under way (code, waiting, fingerprints to confirm), shown under step 2. */
  pairingFlow?: ReactNode;
}

/** U-Dispositivi: the devices signed in as this account, and how to add one. */
export function DevicesPage({ devices, loading, busy, error, onRename, onRevoke, onShowCode, showCodeDisabled, pairingFlow }: Props) {
  const { t } = useTranslation();
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  async function commit(d: DeviceRowData) {
    const name = draft.trim().slice(0, 48);
    setRenamingId(null);
    if (name && name !== d.name) await onRename(d.id, name);
  }

  return (
    <section>
      <h1>{t("settings.menu.user.devices")}</h1>
      <p className="st-lead">{t("settings.devices.page.lead")}</p>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("settings.devices.page.linked")}</h2>
        <SettingsCard>
          {loading && <p className="muted vs-row">{t("modal.loading")}</p>}
          {devices.map((d) => (
            <SettingsListRow
              key={d.id}
              lead={<span className="st-tile" aria-hidden="true" />}
              title={renamingId === d.id ? (
                <input
                  type="text"
                  autoFocus
                  value={draft}
                  maxLength={48}
                  aria-label={t("settings.account.devices.name_label")}
                  placeholder={t("settings.account.devices.name_placeholder")}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={() => void commit(d)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void commit(d);
                    if (e.key === "Escape") setRenamingId(null);
                  }}
                />
              ) : d.name}
              description={d.meta}
            >
              <button type="button" className="btn-small" disabled={busy} onMouseDown={(e) => e.preventDefault()} onClick={() => { setRenamingId(d.id); setDraft(d.name); }}>
                {t("settings.devices.page.rename")}
              </button>
              {d.canRevoke && (
                <button type="button" className="btn-small danger" disabled={busy} onClick={() => onRevoke(d.id)}>
                  {t("settings.devices.page.revoke")}
                </button>
              )}
            </SettingsListRow>
          ))}
        </SettingsCard>
        {error && <p className="vs-error" role="alert">{error}</p>}
      </div>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("settings.devices.page.link_new")}</h2>
        <SettingsCard>
          <SettingsListRow title={<span className="st-step">{t("settings.devices.page.step1")}</span>} />
          <SettingsListRow title={<span className="st-step">{t("settings.devices.page.step2")}</span>} extra={pairingFlow}>
            <button type="button" className="btn-small btn-primary" disabled={showCodeDisabled || !!pairingFlow} onClick={onShowCode}>
              {t("settings.devices.page.show_code")}
            </button>
          </SettingsListRow>
          <SettingsListRow title={<span className="st-step">{t("settings.devices.page.step3")}</span>} />
        </SettingsCard>
      </div>
    </section>
  );
}
