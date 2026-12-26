import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { CertAdmissionSettings, CertType } from "../../types";
import type { IssuerHub } from "../settings/IssuerHubPicker";
import { CertAdmissionBlock } from "./CertAdmissionBlock";
import { EntryBaseRules, type EntryBaseRulesActions } from "./EntryBaseRules";
import { useDraftSection } from "../settings/SettingsDraft";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { hubErrorText } from "../../utils/hubErrorText";

export interface EntryRequirementsActions extends EntryBaseRulesActions {
  getCertSettings: () => Promise<CertAdmissionSettings>;
  saveCertSettings: (settings: Partial<CertAdmissionSettings>) => Promise<void>;
  /** A hub's catalogue by base URL: the types another hub offers to trust. */
  listCertTypes: (hubUrl?: string) => Promise<CertType[]>;
  /** Hubs to offer as issuers: the ones this client joined and this hub's
   *  alliance partners. */
  listKnownHubs: () => Promise<IssuerHub[]>;
  lookupHub: (url: string) => Promise<IssuerHub>;
}

interface Props {
  actions: EntryRequirementsActions;
  hubName: string;
  requireApproval: boolean;
  approvalByApplication: boolean;
  onRequireApprovalChange: (v: boolean) => void;
  minSecurityLevel: number;
  onMinSecurityLevelChange: (v: number) => void;
}

const NO_CERTS: CertAdmissionSettings = {
  cert_auto_issue: false,
  cert_min_age_days: 0,
  cert_validity_days: 0,
  cert_trusted_issuers: [],
  cert_trusted_types: [],
  cert_others: "lobby",
  cert_replaces_invite: false,
  cert_issuer_urls: {},
};

/** H-Ingresso, "Chi può entrare": who comes in and how, without a certificate and with one. */
export function EntryRequirementsSection({ actions, hubName, requireApproval, approvalByApplication, onRequireApprovalChange, minSecurityLevel, onMinSecurityLevelChange }: Props) {
  const { t } = useTranslation();
  const [settings, setSettings] = useState<CertAdmissionSettings | null>(null);
  const [knownHubs, setKnownHubs] = useState<IssuerHub[]>([]);
  const [saved, setSaved] = useState<CertAdmissionSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    actions.getCertSettings().then((s) => { setSettings(s); setSaved(s); }).catch((e) => setLoadError(String(e)));
    actions.listKnownHubs().then(setKnownHubs).catch(() => setKnownHubs([]));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Only what this section edits: the issuing rule lives in Members and a
  // stale copy of it must not overwrite a newer one.
  const edited = (s: CertAdmissionSettings | null) => s && {
    cert_trusted_issuers: s.cert_trusted_issuers,
    cert_trusted_types: s.cert_trusted_types ?? [],
    cert_others: s.cert_others,
    cert_replaces_invite: !!s.cert_replaces_invite,
    cert_issuer_urls: s.cert_issuer_urls ?? {},
  };
  const patch = edited(settings);
  useDraftSection(
    "entry-certs",
    !!patch && JSON.stringify(patch) !== JSON.stringify(edited(saved)),
    async () => {
      if (!patch) return;
      await actions.saveCertSettings(patch);
      setSaved(settings);
    },
    () => setSettings(saved),
  );

  const usable = !!settings && settings.cert_others !== undefined;
  const reason = loadError
    ? hubErrorText(loadError)
    : !settings
      ? t("hub.admin.certs.loading")
      : settings.cert_others === undefined
        ? t("hub.admin.entry.certs_unsupported")
        : null;

  return (
    <section>
      <h1>{t("settings.menu.hub.entry")}</h1>
      <p className="st-lead">{t("hub.admin.join.entry_lead")}</p>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.join.without_cert")}</h2>
        <SettingsCard>
          <EntryBaseRules
            actions={actions}
            hubName={hubName}
            requireApproval={requireApproval}
            approvalByApplication={approvalByApplication}
            onRequireApprovalChange={onRequireApprovalChange}
            minSecurityLevel={minSecurityLevel}
            onMinSecurityLevelChange={onMinSecurityLevelChange}
          />
        </SettingsCard>
      </div>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.join.with_cert")}</h2>
        <SettingsCard>
          {reason && <p className={`vs-row-desc jn-reason${loadError ? " error-text" : ""}`}>{reason}</p>}
          <CertAdmissionBlock
            settings={usable ? settings : NO_CERTS}
            onChange={setSettings}
            disabled={!usable}
            knownHubs={knownHubs}
            lookupHub={actions.lookupHub}
            listCertTypes={(url) => actions.listCertTypes(url)}
          />
        </SettingsCard>
      </div>
    </section>
  );
}
