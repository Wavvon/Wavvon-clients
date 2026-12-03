import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { CertAdmissionSettings, CertIssuance, CertType } from "../../types";
import { CertTypesManager } from "./CertTypesManager";

export interface MemberCertActions {
  listCertIssuances: () => Promise<CertIssuance[]>;
  getCertSettings: () => Promise<CertAdmissionSettings>;
  saveCertSettings: (settings: Partial<CertAdmissionSettings>) => Promise<void>;
  /** `certType` names a type from this hub's catalogue; absent issues a
   *  plain standing certificate. */
  issueCertManual: (subjectPubkey: string, certType?: string) => Promise<void>;
  /** This hub's own catalogue when no URL is given. */
  listCertTypes: (hubUrl?: string) => Promise<CertType[]>;
  createCertType: (name: string, description?: string) => Promise<void>;
  deleteCertType: (id: string) => Promise<void>;
  revokeCert: (subjectPubkey: string) => Promise<void>;
}

interface Props {
  actions: MemberCertActions;
  issuedCount: number;
  types: CertType[];
  onTypesChanged: () => void;
}

/** The automatic-issuance rule above the member list: who gets a member
 *  certificate by themselves, and for how long it holds. */
export function MemberCertStrip({ actions, issuedCount, types, onTypesChanged }: Props) {
  const { t } = useTranslation();
  const [settings, setSettings] = useState<CertAdmissionSettings | null>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    actions.getCertSettings()
      .then(setSettings)
      .catch((e) => setError(String(e)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function save(next: CertAdmissionSettings) {
    setSettings(next);
    setError(null);
    try {
      // Only the issuing rule: the trusted lists belong to Entry requirements.
      await actions.saveCertSettings({
        cert_auto_issue: next.cert_auto_issue,
        cert_min_age_days: next.cert_min_age_days,
        cert_validity_days: next.cert_validity_days,
      });
    } catch (e) {
      setError(String(e));
    }
  }

  if (!settings) return error ? <p className="error-text">{error}</p> : null;

  return (
    <div className="member-cert-strip">
      <div className="certs-auto">
        <span className="certs-auto-text">
          <strong>{t("hub.admin.members.certs.title")}</strong>
          <span className="muted">
            {settings.cert_auto_issue
              ? t("hub.admin.members.certs.summary", { days: settings.cert_min_age_days, validity: settings.cert_validity_days, count: issuedCount })
              : t("hub.admin.certs.auto.summary_off")}
          </span>
        </span>
        <button type="button" className="btn-secondary btn-small" aria-expanded={editing} onClick={() => setEditing((v) => !v)}>
          {t("hub.admin.certs.auto.edit")}
        </button>
        <input
          type="checkbox"
          role="switch"
          className="roles-switch"
          aria-label={t("hub.admin.members.certs.title")}
          checked={settings.cert_auto_issue}
          onChange={(e) => void save({ ...settings, cert_auto_issue: e.target.checked })}
        />
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}
      {editing && (
        <>
          <div className="certs-auto-edit">
            <label>
              <span className="settings-label">{t("hub.admin.certs.auto.min_days")}</span>
              <input type="number" min={1} max={3650} value={settings.cert_min_age_days}
                onChange={(e) => setSettings({ ...settings, cert_min_age_days: Number(e.target.value) })} />
            </label>
            <label>
              <span className="settings-label">{t("hub.admin.certs.auto.validity")}</span>
              <input type="number" min={1} max={3650} value={settings.cert_validity_days}
                onChange={(e) => setSettings({ ...settings, cert_validity_days: Number(e.target.value) })} />
            </label>
            <button type="button" className="btn-primary btn-small" onClick={() => { void save(settings); setEditing(false); }}>
              {t("hub.admin.certs.save")}
            </button>
          </div>
          {settings.cert_others !== undefined && (
            <CertTypesManager actions={actions} types={types} onChanged={onTypesChanged} />
          )}
        </>
      )}
    </div>
  );
}
