import { useState } from "react";
import { useTranslation } from "react-i18next";
import { formatPubkey } from "@wavvon/core";
import { markHub, normalizePubkey, type HubStanding, type HubTrust } from "../../../utils/hubTrust";
import { Avatar } from "../../Avatar";
import { IssuerHubPicker, type IssuerHub } from "../IssuerHubPicker";
import { SettingsCard } from "../voice/SettingsCard";
import { SettingsListRow } from "../SettingsListRow";

interface Props {
  trust: HubTrust;
  /** Marking and removing are actions, saved at once. */
  onChange: (trust: HubTrust) => void;
  lookupHub?: (url: string) => Promise<IssuerHub>;
}

const TITLE = {
  trusted: "settings.privacy.page.trusted_hubs",
  distrusted: "settings.privacy.page.distrusted_hubs",
} as const;

const ADD_LABEL = {
  trusted: "user.profile.badge_trust",
  distrusted: "user.profile.badge_distrust",
} as const;

/** One list: its hubs with Remove, and a visible way to add one by address or key. */
function HubList({ standing, trust, onChange, lookupHub }: Props & { standing: HubStanding }) {
  const { t } = useTranslation();
  const [adding, setAdding] = useState(false);
  const [keyInput, setKeyInput] = useState("");
  const [labelInput, setLabelInput] = useState("");
  const list = trust[standing];
  const pending = normalizePubkey(keyInput);
  const malformed = keyInput.trim().length > 0 && !pending;
  const listed = new Set(list.map((h) => h.pubkey));

  return (
    <SettingsCard>
      <SettingsListRow title={t(TITLE[standing])} />
      {list.length === 0 && <p className="md-empty hub-trust-empty">{t("settings.privacy.page.hubs_empty")}</p>}
      {list.map((h) => {
        const name = h.label || formatPubkey(h.pubkey);
        return (
          <SettingsListRow
            key={h.pubkey}
            lead={<Avatar name={name} pubkey={h.pubkey} size={32} />}
            title={name}
            description={h.label ? formatPubkey(h.pubkey) : undefined}
          >
            <button type="button" className="btn-small" onClick={() => onChange(markHub(trust, h, null))}>
              {t("settings.privacy.page.hub_remove")}
            </button>
          </SettingsListRow>
        );
      })}
      <div className="hub-trust-add-row">
        {adding ? (
            <div className="hub-trust-add">
              {lookupHub && (
                <IssuerHubPicker
                  hubs={[]}
                  hideEmpty
                  trusted={listed}
                  onToggle={(hub, on) => onChange(markHub(trust, { pubkey: hub.pubkey, label: hub.name }, on ? standing : null))}
                  lookupHub={lookupHub}
                />
              )}
              <div className="st-field-row">
                <input
                  type="text"
                  value={keyInput}
                  onChange={(e) => setKeyInput(e.target.value)}
                  placeholder={t("settings.privacy.trusted_issuers.pubkey_placeholder")}
                  aria-label={t("settings.privacy.trusted_issuers.pubkey_placeholder")}
                />
                <input
                  type="text"
                  value={labelInput}
                  onChange={(e) => setLabelInput(e.target.value)}
                  placeholder={t("settings.privacy.trusted_issuers.label_placeholder")}
                  aria-label={t("settings.privacy.trusted_issuers.label_placeholder")}
                />
                <button
                  type="button"
                  className="btn-small"
                  disabled={!pending || listed.has(pending)}
                  onClick={() => {
                    onChange(markHub(trust, { pubkey: keyInput, label: labelInput }, standing));
                    setKeyInput("");
                    setLabelInput("");
                  }}
                >
                  {t(ADD_LABEL[standing])}
                </button>
              </div>
              {malformed && <p className="muted">{t("settings.privacy.trusted_issuers.malformed")}</p>}
            </div>
          ) : (
            <button type="button" className="btn-secondary btn-small" onClick={() => setAdding(true)}>
              {t("settings.privacy.page.hub_add")}
            </button>
          )}
      </div>
    </SettingsCard>
  );
}

/** The viewer's trusted and distrusted hubs: whose badges are marked on the
 *  profiles they open. Marking happens from a badge; this is where both lists
 *  are seen and edited. */
export function TrustedHubsCard(props: Props) {
  const { t } = useTranslation();
  return (
    <div className="vs-group">
      <h2 className="vs-group-title">{t("settings.privacy.page.hubs_title")}</h2>
      <p className="st-lead">{t("settings.privacy.page.hubs_explain")}</p>
      <HubList standing="trusted" {...props} />
      <HubList standing="distrusted" {...props} />
    </div>
  );
}
