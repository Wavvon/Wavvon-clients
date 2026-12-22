import { useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import type { CertAdmissionSettings, CertIssuance, CertType } from "../../types";
import { askConfirm } from "../ConfirmDialog";
import { useDraftSection } from "../settings/SettingsDraft";
import { Switch } from "../settings/Switch";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { SettingsListRow } from "../settings/SettingsListRow";
import { hubErrorText } from "../../utils/hubErrorText";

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

type Rule = Pick<CertAdmissionSettings, "cert_auto_issue" | "cert_min_age_days" | "cert_validity_days">;

interface Props {
  actions: MemberCertActions;
  issuances: CertIssuance[];
  types: CertType[];
  onTypesChanged: () => void;
  /** "Membri" in the last line: the people page, where a certificate is given or taken. */
  onOpenMembers: () => void;
}

const ruleOf = (s: CertAdmissionSettings): Rule => ({
  cert_auto_issue: s.cert_auto_issue,
  cert_min_age_days: s.cert_min_age_days,
  cert_validity_days: s.cert_validity_days,
});

/** H-Certificati: who gets the member certificate by themselves, and the
 *  kinds of certificate this hub issues. The rule is part of the draft; adding
 *  and deleting a kind are immediate. */
export function CertificatesPage({ actions, issuances, types, onTypesChanged, onOpenMembers }: Props) {
  const { t } = useTranslation();
  const [settings, setSettings] = useState<CertAdmissionSettings | null>(null);
  const [rule, setRule] = useState<Rule | null>(null);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    actions.getCertSettings()
      .then((s) => { setSettings(s); setRule(ruleOf(s)); })
      .catch((e) => setError(String(e)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const saved = settings ? ruleOf(settings) : null;
  const changes = rule && saved ? (Object.keys(rule) as (keyof Rule)[]).filter((k) => rule[k] !== saved[k]).length : 0;
  useDraftSection(
    "certificates-rule",
    changes,
    async () => {
      if (!rule || !settings) return;
      await actions.saveCertSettings(rule);
      setSettings({ ...settings, ...rule });
    },
    () => setRule(saved),
  );

  async function run(fn: () => Promise<void>) {
    setError(null);
    try {
      await fn();
      onTypesChanged();
    } catch (e) {
      setError(String(e));
    }
  }

  async function add() {
    if (!name.trim()) return;
    await run(async () => {
      await actions.createCertType(name.trim(), desc.trim() || undefined);
      setName("");
      setDesc("");
    });
  }

  async function remove(type: CertType) {
    if (!(await askConfirm({ title: t("hub.admin.certs.types.delete_confirm", { name: type.name }), confirmLabel: t("hub.admin.certs.types.delete"), danger: true }))) return;
    await run(() => actions.deleteCertType(type.id));
  }

  const now = Date.now() / 1000;
  const active = new Map<string, number>();
  for (const c of issuances) {
    if (c.payload?.label || c.standing !== "good" || c.expires_at <= now) continue;
    const key = c.payload?.cert_type ?? "";
    active.set(key, (active.get(key) ?? 0) + 1);
  }
  const num = (v: string) => Math.max(1, Math.min(3650, Math.round(Number(v) || 1)));

  return (
    <section>
      <h1>{t("settings.menu.hub.certificates")}</h1>
      <p className="st-lead">{t("hub.admin.people.certs.lead")}</p>
      {error && <p className="error-text" role="alert">{hubErrorText(error)}</p>}

      {rule && (
        <div className="vs-group">
          <h2 className="vs-group-title">{t("hub.admin.people.certs.auto")}</h2>
          <SettingsCard>
            <SettingsListRow title={t("hub.admin.people.certs.auto_on")} description={t("hub.admin.people.certs.auto_on_desc")}>
              <Switch label={t("hub.admin.people.certs.auto_on")} checked={rule.cert_auto_issue} onChange={(v) => setRule({ ...rule, cert_auto_issue: v })} />
            </SettingsListRow>
            <SettingsListRow title={t("hub.admin.people.certs.after")}>
              <label className="pp-unit-field">
                <input
                  type="number"
                  aria-label={t("hub.admin.people.certs.after")}
                  min={1}
                  max={3650}
                  value={rule.cert_min_age_days}
                  onChange={(e) => setRule({ ...rule, cert_min_age_days: num(e.target.value) })}
                />
                <span>{t("hub.admin.people.certs.days_unit", { count: rule.cert_min_age_days })}</span>
              </label>
            </SettingsListRow>
            <SettingsListRow title={t("hub.admin.people.certs.validity")} description={t("hub.admin.people.certs.validity_desc")}>
              <label className="pp-unit-field">
                <input
                  type="number"
                  aria-label={t("hub.admin.people.certs.validity")}
                  min={1}
                  max={3650}
                  value={rule.cert_validity_days}
                  onChange={(e) => setRule({ ...rule, cert_validity_days: num(e.target.value) })}
                />
                <span>{t("hub.admin.people.certs.days_unit", { count: rule.cert_validity_days })}</span>
              </label>
            </SettingsListRow>
          </SettingsCard>
        </div>
      )}

      {settings?.cert_others !== undefined && (
        <div className="vs-group">
          <h2 className="vs-group-title">{t("hub.admin.people.certs.types")}</h2>
          <SettingsCard>
            <SettingsListRow
              title={t("hub.admin.people.certs.member")}
              description={`${t(rule?.cert_auto_issue ? "hub.admin.people.certs.automatic" : "hub.admin.people.certs.by_hand")} · ${t("hub.admin.people.certs.active", { count: active.get("") ?? 0 })}`}
            />
            {types.map((ty) => (
              <SettingsListRow
                key={ty.id}
                title={ty.name}
                description={[t("hub.admin.people.certs.by_hand"), t("hub.admin.people.certs.active", { count: active.get(ty.id) ?? 0 }), ...(ty.description ? [ty.description] : [])].join(" · ")}
              >
                <button type="button" className="btn-small danger" onClick={() => void remove(ty)}>{t("hub.admin.certs.types.delete")}</button>
              </SettingsListRow>
            ))}
            <div className="st-field-row">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") void add(); }}
                placeholder={t("hub.admin.people.certs.new_name")}
                aria-label={t("hub.admin.people.certs.new_name")}
              />
              <button type="button" className="btn-small" onClick={() => void add()} disabled={!name.trim()}>{t("hub.admin.people.add")}</button>
            </div>
            {name.trim() && (
              <div className="st-field-row">
                <input
                  type="text"
                  value={desc}
                  onChange={(e) => setDesc(e.target.value)}
                  placeholder={t("hub.admin.certs.types.desc_placeholder")}
                  aria-label={t("hub.admin.certs.types.desc_placeholder")}
                />
              </div>
            )}
          </SettingsCard>
        </div>
      )}
      <p className="pp-foot">
        <Trans
          i18nKey="hub.admin.people.certs.foot"
          values={{ page: t("settings.menu.hub.members"), actions: t("hub.admin.people.members.actions") }}
          components={{ page: <button type="button" className="st-link" onClick={onOpenMembers} /> }}
        />
      </p>
    </section>
  );
}
