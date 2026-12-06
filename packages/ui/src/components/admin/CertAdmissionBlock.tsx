import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatPubkey } from "@wavvon/core";
import type { CertAdmissionSettings, CertType } from "../../types";
import { IssuerHubPicker, type IssuerHub } from "../settings/IssuerHubPicker";
import { Switch } from "../settings/Switch";
import { SettingsListRow } from "../settings/SettingsListRow";

/**
 * The rows of "Con un certificato" (certified-admission.md): whole trusted hubs,
 * specific certificate types of a hub, whether a certificate stands in for an
 * invite, and what happens to everyone else. Edits `settings` in place; the
 * section saves it. `disabled` keeps the rows on screen while they cannot be used.
 */
export function CertAdmissionBlock({ settings, onChange, knownHubs, lookupHub, listCertTypes, disabled }: {
  settings: CertAdmissionSettings;
  onChange: (next: CertAdmissionSettings) => void;
  knownHubs: IssuerHub[];
  lookupHub: (url: string) => Promise<IssuerHub>;
  /** A hub's published catalogue, by its base URL. */
  listCertTypes: (hubUrl: string) => Promise<CertType[]>;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const trustedTypes = settings.cert_trusted_types ?? [];
  const urls = settings.cert_issuer_urls ?? {};
  const [typesByIssuer, setTypesByIssuer] = useState<Record<string, CertType[]>>({});
  const [pickHub, setPickHub] = useState("");
  const [pickType, setPickType] = useState("");
  const [adding, setAdding] = useState<"hub" | "type" | null>(null);

  const hubs: IssuerHub[] = [
    ...knownHubs,
    ...[...settings.cert_trusted_issuers, ...trustedTypes.map((tt) => tt.issuer)]
      .filter((pk, i, all) => all.indexOf(pk) === i && !knownHubs.some((h) => h.pubkey === pk))
      .map((pk) => ({ pubkey: pk, name: formatPubkey(pk), url: urls[pk] ?? "" })),
  ];
  const hubName = (pk: string) => hubs.find((h) => h.pubkey === pk)?.name ?? formatPubkey(pk);

  async function loadTypes(pk: string) {
    const url = hubs.find((h) => h.pubkey === pk)?.url || urls[pk];
    if (!url || typesByIssuer[pk]) return;
    try {
      const types = await listCertTypes(url);
      setTypesByIssuer((m) => ({ ...m, [pk]: types }));
    } catch {
      setTypesByIssuer((m) => ({ ...m, [pk]: [] }));
    }
  }

  useEffect(() => {
    for (const tt of trustedTypes) void loadTypes(tt.issuer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trustedTypes.length, knownHubs.length]);

  const typeName = (issuer: string, id: string) =>
    typesByIssuer[issuer]?.find((x) => x.id === id)?.name ?? formatPubkey(id);

  function addType() {
    const hub = hubs.find((h) => h.pubkey === pickHub);
    if (!hub || !pickType) return;
    if (trustedTypes.some((tt) => tt.issuer === hub.pubkey && tt.cert_type === pickType)) return;
    onChange({
      ...settings,
      cert_trusted_types: [...trustedTypes, { issuer: hub.pubkey, cert_type: pickType }],
      // An address makes the issuer pullable, which is how a real client is
      // admitted: no client presents certificates itself.
      cert_issuer_urls: hub.url ? { ...urls, [hub.pubkey]: hub.url } : urls,
    });
    setPickType("");
  }

  const trustedHubs = settings.cert_trusted_issuers;
  const setTrusted = (hub: IssuerHub, on: boolean) => {
    const nextUrls = { ...urls };
    if (on && hub.url) nextUrls[hub.pubkey] = hub.url;
    const issuers = trustedHubs.filter((x) => x !== hub.pubkey);
    onChange({ ...settings, cert_trusted_issuers: on ? [...issuers, hub.pubkey] : issuers, cert_issuer_urls: nextUrls });
  };

  const items = (entries: { key: string; text: string; name: string; remove: () => void }[], empty: string) =>
    entries.length === 0 ? empty : (
      <span className="jn-items">
        {entries.map((e) => (
          <span key={e.key} className="jn-item">
            {e.text}
            <button type="button" className="jn-x" disabled={disabled} aria-label={t("hub.admin.certs.admission.remove_named", { name: e.name })} onClick={e.remove}>×</button>
          </span>
        ))}
      </span>
    );

  return (
    <>
      <SettingsListRow
        title={t("hub.admin.join.cert_hubs")}
        description={items(
          trustedHubs.map((pk) => ({
            key: pk,
            text: `${hubName(pk)} · ${t("hub.admin.join.any_cert")}`,
            name: hubName(pk),
            remove: () => setTrusted(hubs.find((h) => h.pubkey === pk) ?? { pubkey: pk, name: hubName(pk), url: urls[pk] ?? "" }, false),
          })),
          t("hub.admin.join.cert_hubs_none"),
        )}
        extra={adding === "hub" && (
          <IssuerHubPicker
            hubs={hubs.filter((h) => !trustedHubs.includes(h.pubkey))}
            trusted={new Set()}
            onToggle={(hub, on) => { if (on) { setTrusted(hub, true); setAdding(null); } }}
            lookupHub={lookupHub}
          />
        )}
      >
        <button type="button" className="btn-secondary btn-small" disabled={disabled} onClick={() => setAdding(adding === "hub" ? null : "hub")}>
          {t("hub.admin.join.add_hub")}
        </button>
      </SettingsListRow>
      <SettingsListRow
        title={t("hub.admin.join.cert_types")}
        description={items(
          trustedTypes.map((tt) => ({
            key: `${tt.issuer}:${tt.cert_type}`,
            text: `${hubName(tt.issuer)} · ${typeName(tt.issuer, tt.cert_type)}`,
            name: typeName(tt.issuer, tt.cert_type),
            remove: () => onChange({ ...settings, cert_trusted_types: trustedTypes.filter((x) => x !== tt) }),
          })),
          t("hub.admin.join.cert_types_none"),
        )}
        extra={adding === "type" && (
          <div className="jn-pick">
            <select
              aria-label={t("hub.admin.certs.admission.pick_hub")}
              value={pickHub}
              onChange={(e) => { setPickHub(e.target.value); setPickType(""); void loadTypes(e.target.value); }}
            >
              <option value="">{t("hub.admin.certs.admission.pick_hub")}</option>
              {hubs.filter((h) => h.url).map((h) => <option key={h.pubkey} value={h.pubkey}>{h.name}</option>)}
            </select>
            <select
              aria-label={t("hub.admin.certs.admission.pick_type")}
              value={pickType}
              disabled={!pickHub || !(typesByIssuer[pickHub]?.length)}
              onChange={(e) => setPickType(e.target.value)}
            >
              <option value="">
                {pickHub && typesByIssuer[pickHub]?.length === 0
                  ? t("hub.admin.certs.admission.no_types")
                  : t("hub.admin.certs.admission.pick_type")}
              </option>
              {(typesByIssuer[pickHub] ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
            <button type="button" className="btn-secondary btn-small" onClick={addType} disabled={!pickHub || !pickType}>
              {t("hub.admin.certs.admission.add")}
            </button>
          </div>
        )}
      >
        <button type="button" className="btn-secondary btn-small" disabled={disabled} onClick={() => setAdding(adding === "type" ? null : "type")}>
          {t("hub.admin.join.add_type")}
        </button>
      </SettingsListRow>
      <SettingsListRow title={t("hub.admin.join.cert_invite")} description={t("hub.admin.join.cert_invite_hint")}>
        <Switch label={t("hub.admin.join.cert_invite")} checked={!!settings.cert_replaces_invite} disabled={disabled} onChange={(v) => onChange({ ...settings, cert_replaces_invite: v })} />
      </SettingsListRow>
      <SettingsListRow title={t("hub.admin.join.others")}>
        <div className="vs-seg" role="radiogroup" aria-label={t("hub.admin.join.others")}>
          <button type="button" role="radio" aria-checked={settings.cert_others !== "refuse"} className={settings.cert_others !== "refuse" ? "active" : undefined} disabled={disabled} onClick={() => onChange({ ...settings, cert_others: "lobby" })}>
            {t("hub.admin.join.others_lobby")}
          </button>
          <button type="button" role="radio" aria-checked={settings.cert_others === "refuse"} className={settings.cert_others === "refuse" ? "active" : undefined} disabled={disabled} onClick={() => onChange({ ...settings, cert_others: "refuse" })}>
            {t("hub.admin.join.others_refuse")}
          </button>
        </div>
      </SettingsListRow>
    </>
  );
}
