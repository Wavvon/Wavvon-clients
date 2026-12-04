import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { CertAdmissionSettings, CertType } from "../../types";
import type { IssuerHub } from "../settings/IssuerHubPicker";
import { CertAdmissionBlock } from "./CertAdmissionBlock";
import { EntryBaseRules, type EntryBaseRulesActions } from "./EntryBaseRules";
import { FederatedBanlistSection, type FederatedBanlistActions } from "./FederatedBanlistSection";
import { useDraftSection } from "../settings/SettingsDraft";

export interface EntryRequirementsActions extends EntryBaseRulesActions {
  getCertSettings: () => Promise<CertAdmissionSettings>;
  saveCertSettings: (settings: Partial<CertAdmissionSettings>) => Promise<void>;
  /** A hub's catalogue by base URL: the types another hub offers to trust. */
  listCertTypes: (hubUrl?: string) => Promise<CertType[]>;
  /** Hubs to offer as issuers: the ones this client joined and this hub's
   *  alliance partners. */
  listKnownHubs: () => Promise<IssuerHub[]>;
  lookupHub: (url: string) => Promise<IssuerHub>;
  banlist: FederatedBanlistActions;
}

interface Props {
  actions: EntryRequirementsActions;
  requireApproval: boolean;
  onRequireApprovalChange: (v: boolean) => void;
  minSecurityLevel: number;
  onMinSecurityLevelChange: (v: number) => void;
}

/** Hub settings > Joining > Entry requirements: everything that decides who
 *  comes in and how, in one place. */
export function EntryRequirementsSection({ actions, requireApproval, onRequireApprovalChange, minSecurityLevel, onMinSecurityLevelChange }: Props) {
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

  return (
    <section className="entry-requirements">
      <h1>{t("hub.admin.entry.title")}</h1>
      <p className="muted entry-intro">{t("hub.admin.entry.intro")}</p>

      <h2>{t("hub.admin.entry.without_cert")}</h2>
      <EntryBaseRules actions={actions} requireApproval={requireApproval} onRequireApprovalChange={onRequireApprovalChange} minSecurityLevel={minSecurityLevel} onMinSecurityLevelChange={onMinSecurityLevelChange} />

      <h2>{t("hub.admin.entry.accepted")}</h2>
      {loadError && <p className="error-text">{loadError}</p>}
      {!settings && !loadError && <p className="muted">{t("hub.admin.certs.loading")}</p>}
      {settings && settings.cert_others === undefined && <p className="muted">{t("hub.admin.entry.certs_unsupported")}</p>}
      {settings && settings.cert_others !== undefined && (
        <>
          <CertAdmissionBlock
            settings={settings}
            onChange={setSettings}
            knownHubs={knownHubs}
            lookupHub={actions.lookupHub}
            listCertTypes={(url) => actions.listCertTypes(url)}
          />
        </>
      )}

      <h2>{t("hub.admin.banlist.title")}</h2>
      <FederatedBanlistSection actions={actions.banlist} />
    </section>
  );
}
