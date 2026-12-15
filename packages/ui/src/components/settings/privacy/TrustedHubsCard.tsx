import { useState } from "react";
import { useTranslation } from "react-i18next";
import { formatPubkey, formatDate } from "@wavvon/core";
import { addTrustRoot, normalizePubkey, removeTrustRoot, type TrustRoot } from "../../../utils/trustRoots";
import { Avatar } from "../../Avatar";
import { IssuerHubPicker, type IssuerHub } from "../IssuerHubPicker";
import { SettingsCard } from "../voice/SettingsCard";
import { SettingsListRow } from "../SettingsListRow";

interface Props {
  roots: TrustRoot[];
  /** Trusting and untrusting are actions, saved at once. */
  onChange: (roots: TrustRoot[]) => void;
  lookupHub?: (url: string) => Promise<IssuerHub>;
}

/** "Badge di hub di cui non fai parte": the hubs whose badges you chose to believe. Trust is
 *  added from an unverified badge on a profile; removing it is here. */
export function TrustedHubsCard({ roots, onChange, lookupHub }: Props) {
  const { t } = useTranslation();
  const [pubkeyInput, setPubkeyInput] = useState("");
  const [labelInput, setLabelInput] = useState("");
  const pending = normalizePubkey(pubkeyInput);
  const alreadyTrusted = !!pending && roots.some((r) => r.pubkey === pending);
  const malformed = pubkeyInput.trim().length > 0 && !pending;

  return (
    <div className="vs-group">
      <h2 className="vs-group-title">{t("settings.privacy.page.badges")}</h2>
      <SettingsCard>
        <SettingsListRow title={t("settings.privacy.page.badges_when")} description={t("settings.privacy.page.badges_explain")} />
        {roots.map((r) => {
          const name = r.label || formatPubkey(r.pubkey);
          return (
            <SettingsListRow
              key={r.pubkey}
              lead={<Avatar name={name} pubkey={r.pubkey} size={36} />}
              title={name}
              description={r.since ? t("settings.privacy.page.trusted_since", { date: formatDate(r.since, { day: "numeric", month: "long" }) }) : t("settings.privacy.page.trusted")}
            >
              <button type="button" className="btn-small" onClick={() => onChange(removeTrustRoot(roots, r.pubkey))}>
                {t("settings.privacy.page.untrust")}
              </button>
            </SettingsListRow>
          );
        })}
        <SettingsListRow
          title={t("settings.privacy.page.badges_add")}
          description={t("settings.privacy.page.badges_add_desc")}
          extra={
            <details>
              <summary className="muted">{t("settings.privacy.page.badges_manual")}</summary>
              {lookupHub && (
                <IssuerHubPicker
                  hubs={[]}
                  hideEmpty
                  trusted={new Set(roots.map((r) => r.pubkey))}
                  onToggle={(hub, on) => onChange(on ? addTrustRoot(roots, hub.pubkey, hub.name, hub.url) : removeTrustRoot(roots, hub.pubkey))}
                  lookupHub={lookupHub}
                />
              )}
              <div className="st-field-row">
                <input type="text" value={pubkeyInput} onChange={(e) => setPubkeyInput(e.target.value)} placeholder={t("settings.privacy.trusted_issuers.pubkey_placeholder")} />
                <input type="text" value={labelInput} onChange={(e) => setLabelInput(e.target.value)} placeholder={t("settings.privacy.trusted_issuers.label_placeholder")} />
                <button
                  type="button"
                  className="btn-small"
                  disabled={!pending || alreadyTrusted}
                  onClick={() => {
                    onChange(addTrustRoot(roots, pubkeyInput, labelInput));
                    setPubkeyInput("");
                    setLabelInput("");
                  }}
                >
                  {t("settings.privacy.trusted_issuers.add")}
                </button>
              </div>
              {malformed && <p className="muted">{t("settings.privacy.trusted_issuers.malformed")}</p>}
              {alreadyTrusted && <p className="muted">{t("settings.privacy.trusted_issuers.already")}</p>}
            </details>
          }
        />
      </SettingsCard>
    </div>
  );
}
