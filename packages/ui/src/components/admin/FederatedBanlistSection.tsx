import { useEffect, useState } from "react";
import { useDraftSection } from "../settings/SettingsDraft";
import { useTranslation } from "react-i18next";
import { formatPubkey, formatRelative } from "@wavvon/core";
import type { BanlistSource, FederatedBanEntry, BanlistOverride } from "../../types";

export interface FederatedBanlistActions {
  getBanlistSettings: () => Promise<{ publish_banlist: boolean; sources: BanlistSource[] }>;
  getBanlistEntries: (source?: string) => Promise<FederatedBanEntry[]>;
  getBanlistOverrides: () => Promise<BanlistOverride[]>;
  addBanlistSource: (url: string, policy: "hard-reject" | "soft-flag") => Promise<void>;
  removeBanlistSource: (url: string) => Promise<void>;
  updateBanlistSourcePolicy: (url: string, policy: "hard-reject" | "soft-flag") => Promise<void>;
  addBanlistOverride: (
    targetPubkey: string,
    overrideType: "whitelist" | "blacklist",
    reason?: string,
  ) => Promise<void>;
  removeBanlistOverride: (targetPubkey: string) => Promise<void>;
  setBanlistPublish: (publish: boolean) => Promise<void>;
}

type Policy = "hard-reject" | "soft-flag";

/** The ban lists this hub follows, each with what a match does, and the local
 *  exceptions that beat them. Lives in hub settings > Joining > Entry
 *  requirements; the item a Flag match raises is read in Moderation. */
export function FederatedBanlistSection({ actions }: { actions: FederatedBanlistActions }) {
  const { t } = useTranslation();
  const [sources, setSources] = useState<BanlistSource[]>([]);
  const [entries, setEntries] = useState<FederatedBanEntry[]>([]);
  const [overrides, setOverrides] = useState<BanlistOverride[]>([]);
  const [publishBanlist, setPublishBanlist] = useState(false);
  const [savedPublish, setSavedPublish] = useState(false);
  const [entriesOpen, setEntriesOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addingSource, setAddingSource] = useState(false);
  const [addingOverride, setAddingOverride] = useState(false);

  const [newSourceUrl, setNewSourceUrl] = useState("");
  const [newSourcePolicy, setNewSourcePolicy] = useState<Policy>("hard-reject");

  const [newOverridePubkey, setNewOverridePubkey] = useState("");
  const [newOverrideType, setNewOverrideType] = useState<"whitelist" | "blacklist">("whitelist");
  const [newOverrideReason, setNewOverrideReason] = useState("");

  async function load() {
    setError(null);
    try {
      const [settingsData, entriesData, overridesData] = await Promise.all([
        actions.getBanlistSettings(),
        actions.getBanlistEntries(),
        actions.getBanlistOverrides(),
      ]);
      setSources(settingsData.sources);
      setPublishBanlist(settingsData.publish_banlist);
      setSavedPublish(settingsData.publish_banlist);
      setEntries(entriesData);
      setOverrides(overridesData);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function change(fn: () => Promise<void>, after?: () => void) {
    try {
      await fn();
      after?.();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  // Sources and overrides are list actions and apply at once; the publish
  // switch is a setting and waits for the page's Save.
  useDraftSection(
    "banlist-publish",
    publishBanlist !== savedPublish,
    async () => {
      await actions.setBanlistPublish(publishBanlist);
      setSavedPublish(publishBanlist);
    },
    () => setPublishBanlist(savedPublish),
  );

  const initials = (s: string) => s.replace(/^https?:\/\//, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim().slice(0, 2).toUpperCase();
  const policySelect = (value: Policy, onChange: (p: Policy) => void, label: string) => (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as Policy)}>
      <option value="hard-reject">{t("hub.admin.banlist.policy.hard")}</option>
      <option value="soft-flag">{t("hub.admin.banlist.policy.soft")}</option>
    </select>
  );

  return (
    <div className="entry-banlists">
      {error && <p className="error-text" role="alert">{error}</p>}
      <p className="muted">{t("hub.admin.banlist.intro")}</p>
      <div className="cert-admission-lists">
        <div className="cert-admission-box">
          <h3>{t("hub.admin.banlist.followed")}</h3>
          {sources.length > 0 && (
            <ul className="cert-admission-rows">
              {sources.map((s) => (
                <li key={s.url}>
                  <span className="cert-admission-av" aria-hidden="true">{initials(s.url)}</span>
                  <span className="cert-admission-what">
                    <span style={{ wordBreak: "break-all" }}>{s.url}</span>
                    <span className="muted entry-banlists-sub">{t("hub.admin.banlist.added", { when: formatRelative(s.added_at) })}</span>
                  </span>
                  {policySelect(s.policy, (p) => void change(() => actions.updateBanlistSourcePolicy(s.url, p)), t("hub.admin.banlist.policy_for", { name: s.url }))}
                  <button
                    type="button"
                    className="btn-secondary btn-small"
                    aria-label={t("hub.admin.certs.admission.remove_named", { name: s.url })}
                    onClick={() => void change(() => actions.removeBanlistSource(s.url))}
                  >
                    {t("hub.admin.certs.admission.remove")}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {addingSource ? (
            <div className="cert-admission-pick">
              <input
                type="url"
                placeholder="https://hub.example/federation/banlist"
                aria-label={t("hub.admin.banlist.source_url")}
                value={newSourceUrl}
                onChange={(e) => setNewSourceUrl(e.target.value)}
              />
              {policySelect(newSourcePolicy, setNewSourcePolicy, t("hub.admin.banlist.col.policy"))}
              <button
                type="button"
                className="btn-secondary btn-small"
                disabled={!newSourceUrl.trim()}
                onClick={() => void change(() => actions.addBanlistSource(newSourceUrl.trim(), newSourcePolicy), () => { setNewSourceUrl(""); setAddingSource(false); })}
              >
                {t("hub.admin.certs.admission.add")}
              </button>
            </div>
          ) : (
            <button type="button" className="cert-admission-add-btn" onClick={() => setAddingSource(true)}>{t("hub.admin.banlist.add_source")}</button>
          )}
        </div>

        <div className="cert-admission-box">
          <h3>{t("hub.admin.banlist.overrides")}</h3>
          {overrides.length > 0 && (
            <ul className="cert-admission-rows">
              {overrides.map((o) => (
                <li key={o.target_pubkey}>
                  <span className="cert-admission-what">
                    <span className="member-pk" title={o.target_pubkey}>{formatPubkey(o.target_pubkey)}</span>
                    {o.reason && <span className="muted entry-banlists-sub">{o.reason}</span>}
                  </span>
                  <span className="badge-chip">{t(`hub.admin.banlist.override.${o.override_type}`)}</span>
                  <button
                    type="button"
                    className="btn-secondary btn-small"
                    aria-label={t("hub.admin.certs.admission.remove_named", { name: formatPubkey(o.target_pubkey) })}
                    onClick={() => void change(() => actions.removeBanlistOverride(o.target_pubkey))}
                  >
                    {t("hub.admin.certs.admission.remove")}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {addingOverride ? (
            <div className="cert-admission-pick">
              <input
                type="text"
                placeholder={t("hub.admin.banlist.pubkey_placeholder")}
                aria-label={t("hub.admin.banlist.pubkey_placeholder")}
                value={newOverridePubkey}
                onChange={(e) => setNewOverridePubkey(e.target.value)}
              />
              <select aria-label={t("hub.admin.banlist.col.type")} value={newOverrideType} onChange={(e) => setNewOverrideType(e.target.value as "whitelist" | "blacklist")}>
                <option value="whitelist">{t("hub.admin.banlist.override.whitelist")}</option>
                <option value="blacklist">{t("hub.admin.banlist.override.blacklist")}</option>
              </select>
              <input
                type="text"
                placeholder={t("hub.admin.banlist.reason_placeholder")}
                aria-label={t("hub.admin.banlist.reason_placeholder")}
                value={newOverrideReason}
                onChange={(e) => setNewOverrideReason(e.target.value)}
              />
              <button
                type="button"
                className="btn-secondary btn-small"
                disabled={!newOverridePubkey.trim()}
                onClick={() => void change(
                  () => actions.addBanlistOverride(newOverridePubkey.trim(), newOverrideType, newOverrideReason.trim() || undefined),
                  () => { setNewOverridePubkey(""); setNewOverrideReason(""); setAddingOverride(false); },
                )}
              >
                {t("hub.admin.certs.admission.add")}
              </button>
            </div>
          ) : (
            <button type="button" className="cert-admission-add-btn" onClick={() => setAddingOverride(true)}>{t("hub.admin.banlist.add_override")}</button>
          )}
        </div>
      </div>

      <label className="roles-perm-row">
        <span className="roles-perm-text">
          <span>{t("hub.admin.banlist.publish")}</span>
        </span>
        <input type="checkbox" role="switch" className="roles-switch" checked={publishBanlist} onChange={(e) => setPublishBanlist(e.target.checked)} />
      </label>

      <button
        type="button"
        className="btn-secondary btn-small"
        style={{ alignSelf: "flex-start" }}
        onClick={() => setEntriesOpen((o) => !o)}
        aria-expanded={entriesOpen}
      >
        {entriesOpen ? "▾" : "▸"} {t("hub.admin.banlist.entries.title", { count: entries.length })}
      </button>
      {entriesOpen && (
        entries.length === 0 ? (
          <p className="muted">{t("hub.admin.banlist.entries_empty")}</p>
        ) : (
          <table className="members-table">
            <thead>
              <tr>
                <th>{t("hub.admin.banlist.col.source_hub")}</th>
                <th>{t("hub.admin.banlist.col.target")}</th>
                <th>{t("hub.admin.banlist.col.reason")}</th>
                <th>{t("hub.admin.banlist.col.synced")}</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e, idx) => (
                <tr key={idx}>
                  <td className="member-pk">{e.source_hub_pubkey.slice(0, 8)}</td>
                  <td className="member-pk">{e.target_master_pubkey.slice(0, 8)}</td>
                  <td>{e.reason ?? <span className="muted">—</span>}</td>
                  <td>{formatRelative(e.synced_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      )}
    </div>
  );
}
