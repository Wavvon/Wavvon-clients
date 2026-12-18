import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatDate, formatPubkey } from "@wavvon/core";
import { useDraftSection } from "../settings/SettingsDraft";
import { Switch } from "../settings/Switch";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { SettingsListRow } from "../settings/SettingsListRow";
import { useNames, type NameSource } from "./useNames";
import type { BanInfo, BanlistOverride, BanlistSource, FederatedBanEntry } from "../../types";

export interface FederatedBanlistActions {
  getBanlistSettings: () => Promise<{ publish_banlist: boolean; sources: BanlistSource[] }>;
  /** `source` is the followed hub's key, which its entries carry. */
  getBanlistEntries: (source?: string) => Promise<FederatedBanEntry[]>;
  getBanlistOverrides: () => Promise<BanlistOverride[]>;
  addBanlistSource: (url: string, policy: Policy) => Promise<void>;
  removeBanlistSource: (url: string) => Promise<void>;
  updateBanlistSourcePolicy: (url: string, policy: Policy) => Promise<void>;
  addBanlistOverride: (targetPubkey: string, overrideType: "whitelist" | "blacklist", reason?: string) => Promise<void>;
  removeBanlistOverride: (targetPubkey: string) => Promise<void>;
  setBanlistPublish: (publish: boolean) => Promise<void>;
}

type Policy = "hard-reject" | "soft-flag";
type OverrideType = "whitelist" | "blacklist";

interface Props {
  bans: BanInfo[];
  /** Absent when the viewer may not lift a ban. Rejects with the hub's message. */
  onUnban?: (pubkey: string) => Promise<void> | void;
  /** Present for a viewer holding `banlist.settings`. */
  banlist?: FederatedBanlistActions;
  names: NameSource;
}

const shortUrl = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/+$/, "");
const hostOf = (url: string) => shortUrl(url).split("/")[0];
// The hub fetches `<source>/federation/banlist` itself, so a pasted list
// address is cut back to the hub it belongs to.
const sourceUrl = (input: string) => input.trim().replace(/\/+$/, "").replace(/\/federation\/banlist$/, "");

/** H-Ban: who this hub banned, the other hubs' lists it follows, and the
 *  exceptions that beat them. Lifting a ban, following, unfollowing and the
 *  exceptions act at once; a list's policy and publishing wait for Save. */
export function BansPage({ bans, onUnban, banlist, names }: Props) {
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [sources, setSources] = useState<BanlistSource[]>([]);
  const [overrides, setOverrides] = useState<BanlistOverride[]>([]);
  const [savedPublish, setSavedPublish] = useState<boolean | null>(null);
  const [publish, setPublish] = useState(false);
  const [policies, setPolicies] = useState<Record<string, Policy>>({});
  const [openEntries, setOpenEntries] = useState<string | null>(null);
  const [entries, setEntries] = useState<FederatedBanEntry[] | null>(null);
  const [newUrl, setNewUrl] = useState("");
  const [newPolicy, setNewPolicy] = useState<Policy>("soft-flag");
  const [newKey, setNewKey] = useState("");
  const [newType, setNewType] = useState<OverrideType>("whitelist");
  const [newReason, setNewReason] = useState("");

  async function load() {
    if (!banlist) return;
    try {
      const [settings, ov] = await Promise.all([banlist.getBanlistSettings(), banlist.getBanlistOverrides()]);
      setSources(settings.sources);
      setSavedPublish(settings.publish_banlist);
      setPublish(settings.publish_banlist);
      setOverrides(ov);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const policyChanges = sources.filter((s) => policies[s.url] && policies[s.url] !== s.policy);
  useDraftSection(
    "banlist",
    policyChanges.length + (savedPublish !== null && publish !== savedPublish ? 1 : 0),
    async () => {
      if (!banlist) return;
      for (const s of policyChanges) await banlist.updateBanlistSourcePolicy(s.url, policies[s.url]);
      if (savedPublish !== null && publish !== savedPublish) await banlist.setBanlistPublish(publish);
      setPolicies({});
      await load();
    },
    () => {
      setPolicies({});
      if (savedPublish !== null) setPublish(savedPublish);
    },
  );

  async function run(id: string, fn: () => Promise<void>, after?: () => void) {
    setBusy(id);
    setError(null);
    try {
      await fn();
      after?.();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function unban(pk: string) {
    if (!onUnban) return;
    setBusy(pk);
    setError(null);
    try {
      await onUnban(pk);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function toggleEntries(s: BanlistSource) {
    if (!banlist || !s.issuer_pubkey) return;
    if (openEntries === s.url) { setOpenEntries(null); return; }
    setOpenEntries(s.url);
    setEntries(null);
    try {
      setEntries(await banlist.getBanlistEntries(s.issuer_pubkey));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const policySelect = (value: Policy, onChange: (p: Policy) => void, label: string) => (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as Policy)}>
      <option value="hard-reject">{t("hub.admin.mod.bans.policy.hard")}</option>
      <option value="soft-flag">{t("hub.admin.mod.bans.policy.soft")}</option>
    </select>
  );

  const nameOf = useNames(
    [...bans.flatMap((x) => [x.target_public_key, x.banned_by]), ...overrides.map((o) => o.target_pubkey)],
    names,
  );
  const day = (at: number) => formatDate(at, { day: "numeric", month: "long" });

  return (
    <section>
      <h1>{t("settings.menu.hub.bans")}</h1>
      <p className="st-lead">{t("hub.admin.mod.bans.lead")}</p>
      {error && <p className="error-text" role="alert">{error}</p>}

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.mod.bans.ours")}</h2>
        <SettingsCard>
          {bans.length === 0 ? (
            <p className="muted md-empty">{t("hub.admin.bans.empty")}</p>
          ) : (
            <div role="table" aria-label={t("hub.admin.mod.bans.ours")}>
              <div className="md-table-head md-cols-ban" role="row">
                <span role="columnheader">{t("hub.admin.mod.col.who")}</span>
                <span role="columnheader">{t("hub.admin.mod.col.by")}</span>
                <span role="columnheader">{t("hub.admin.mod.col.when")}</span>
                <span />
              </div>
              {bans.map((b) => (
                <div key={b.target_public_key} className="md-table-row md-cols-ban" role="row">
                  <span role="cell" title={b.target_public_key}>
                    {b.reason?.trim()
                      ? t("hub.admin.mod.bans.who_reason", { name: nameOf(b.target_public_key), reason: b.reason.trim() })
                      : nameOf(b.target_public_key)}
                  </span>
                  <span role="cell" title={b.banned_by}>{nameOf(b.banned_by)}</span>
                  <span role="cell">
                    {day(b.created_at)}
                    <span className="muted"> · {b.expires_at ? t("hub.admin.mod.bans.until", { date: day(b.expires_at) }) : t("hub.admin.mod.bans.permanent")}</span>
                  </span>
                  <span role="cell" className="md-cell-action">
                    {onUnban && (
                      <button type="button" className="btn-small" disabled={busy === b.target_public_key} onClick={() => void unban(b.target_public_key)}>
                        {t("hub.admin.mod.bans.unban")}
                      </button>
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
        </SettingsCard>
      </div>

      {banlist && (
        <div className="vs-group">
          <h2 className="vs-group-title">{t("hub.admin.mod.bans.lists")}</h2>
          <SettingsCard>
            {sources.map((s) => {
              const label = s.name?.trim() || hostOf(s.url);
              const count = s.entry_count;
              return (
                <SettingsListRow
                  key={s.url}
                  title={label}
                  description={
                    <>
                      {shortUrl(s.url)} ·{" "}
                      {s.issuer_pubkey ? (
                        <button type="button" className="st-link md-inline-link" aria-expanded={openEntries === s.url} onClick={() => void toggleEntries(s)}>
                          {count !== undefined ? t("hub.admin.mod.bans.entries", { count }) : t("hub.admin.mod.bans.entries_unknown")}
                        </button>
                      ) : (
                        t("hub.admin.mod.bans.not_synced")
                      )}
                    </>
                  }
                  extra={openEntries === s.url ? (
                    entries === null ? <p className="muted">{t("hub.admin.reports.loading")}</p>
                      : entries.length === 0 ? <p className="muted">{t("hub.admin.banlist.entries_empty")}</p>
                      : (
                        <ul className="md-entries">
                          {entries.map((e) => (
                            <li key={e.target_master_pubkey}>
                              <span title={e.target_master_pubkey}>{names.known.get(e.target_master_pubkey) ?? formatPubkey(e.target_master_pubkey)}</span>
                              <span className="muted">{e.reason?.trim() ? `«${e.reason.trim()}»` : t("user.ctx.history_no_reason")}</span>
                              <span className="muted">{day(e.added_at)}</span>
                            </li>
                          ))}
                        </ul>
                      )
                  ) : undefined}
                >
                  {policySelect(policies[s.url] ?? s.policy, (p) => setPolicies((m) => ({ ...m, [s.url]: p })), t("hub.admin.banlist.policy_for", { name: label }))}
                  <button
                    type="button"
                    className="btn-small"
                    disabled={busy === s.url}
                    aria-label={t("hub.admin.certs.admission.remove_named", { name: label })}
                    onClick={() => void run(s.url, () => banlist.removeBanlistSource(s.url))}
                  >
                    {t("hub.admin.mod.remove")}
                  </button>
                </SettingsListRow>
              );
            })}
            <div className="st-field-row">
              <input
                type="url"
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                placeholder={t("hub.admin.mod.bans.list_url")}
                aria-label={t("hub.admin.mod.bans.list_url")}
              />
              {policySelect(newPolicy, setNewPolicy, t("hub.admin.banlist.col.policy"))}
              <button
                type="button"
                className="btn-small"
                disabled={!newUrl.trim() || busy === "add-source"}
                onClick={() => void run("add-source", () => banlist.addBanlistSource(sourceUrl(newUrl), newPolicy), () => setNewUrl(""))}
              >
                {t("hub.admin.mod.bans.follow")}
              </button>
            </div>
            {savedPublish !== null && (
              <SettingsListRow title={t("hub.admin.mod.bans.publish")} description={t("hub.admin.mod.bans.publish_desc")}>
                <Switch label={t("hub.admin.mod.bans.publish")} checked={publish} onChange={setPublish} />
              </SettingsListRow>
            )}
          </SettingsCard>
        </div>
      )}

      {banlist && (
        <div className="vs-group">
          <h2 className="vs-group-title">{t("hub.admin.mod.bans.exceptions")}</h2>
          <SettingsCard>
            {overrides.map((o) => (
              <SettingsListRow
                key={o.target_pubkey}
                title={<span title={o.target_pubkey}>{nameOf(o.target_pubkey)}</span>}
                description={[t(`hub.admin.mod.bans.exception.${o.override_type}`), ...(o.reason?.trim() ? [`«${o.reason.trim()}»`] : [])].join(" · ")}
              >
                <button
                  type="button"
                  className="btn-small"
                  disabled={busy === o.target_pubkey}
                  aria-label={t("hub.admin.certs.admission.remove_named", { name: nameOf(o.target_pubkey) })}
                  onClick={() => void run(o.target_pubkey, () => banlist.removeBanlistOverride(o.target_pubkey))}
                >
                  {t("hub.admin.mod.remove")}
                </button>
              </SettingsListRow>
            ))}
            <div className="st-field-row">
              <input
                type="text"
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                placeholder={t("hub.admin.mod.bans.pubkey")}
                aria-label={t("hub.admin.mod.bans.pubkey")}
              />
              <select aria-label={t("hub.admin.banlist.col.type")} value={newType} onChange={(e) => setNewType(e.target.value as OverrideType)}>
                <option value="whitelist">{t("hub.admin.banlist.override.whitelist")}</option>
                <option value="blacklist">{t("hub.admin.banlist.override.blacklist")}</option>
              </select>
              <button
                type="button"
                className="btn-small"
                disabled={!newKey.trim() || busy === "add-override"}
                onClick={() => void run(
                  "add-override",
                  () => banlist.addBanlistOverride(newKey.trim(), newType, newReason.trim() || undefined),
                  () => { setNewKey(""); setNewReason(""); },
                )}
              >
                {t("hub.admin.people.add")}
              </button>
            </div>
            {newKey.trim() && (
              <div className="st-field-row">
                <input
                  type="text"
                  value={newReason}
                  onChange={(e) => setNewReason(e.target.value)}
                  placeholder={t("hub.admin.banlist.reason_placeholder")}
                  aria-label={t("hub.admin.banlist.reason_placeholder")}
                />
              </div>
            )}
          </SettingsCard>
        </div>
      )}
    </section>
  );
}
