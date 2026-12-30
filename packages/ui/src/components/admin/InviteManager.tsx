import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { buildInviteLink, formatPubkey } from "@wavvon/core";
import type { InviteInfo, RoleInfo } from "../../types";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { SettingsListRow } from "../settings/SettingsListRow";
import { useDraftSection } from "../settings/SettingsDraft";
import { roleGrantsAdmin, grantableRoles, defaultInviteRoleOptions } from "../../utils/inviteRoles";
import { errorText, hubErrorText } from "../../utils/hubErrorText";

// Mirrors hub/src/routes/invites.rs::ADMIN_GRANT_DEFAULT_EXPIRY_SECS — for
// client-side annotation only, the server remains authoritative and clamps
// independently of anything sent here.
const ADMIN_GRANT_DEFAULT_EXPIRY_SECS = 24 * 3600;

const USES = ["", "1", "5", "10", "25", "100"];
const EXPIRIES: [string, number | null][] = [["1h", 3600], ["1d", 86400], ["7d", 7 * 86400], ["30d", 30 * 86400], ["never", null]];

const PERMISSION_KEY = {
  "invites.create": "hub.admin.roles.perm.invites.create",
  "invites.revoke": "hub.admin.roles.perm.invites.revoke",
  "roles.manage": "hub.admin.roles.perm.roles.manage",
} as const;

export interface InviteManagerActions {
  listRoles: () => Promise<RoleInfo[]>;
  /** Default-invite-role prefill/save is a hub-settings round trip; both
   *  apps already expose a general hub-settings get/save pair. */
  getHubSettings: () => Promise<{ default_invite_role_id: string | null }>;
  saveHubSettings: (settings: { default_invite_role_id: string | null }) => Promise<void>;
}

interface Props {
  invites: InviteInfo[];
  activeHubUrl: string;
  /** What the viewer may do, from `invitePermissions`. */
  may: { create: boolean; revoke: boolean; grantRole: boolean };
  /** Highest priority among the viewer's own roles; only lower-priority roles can be granted. */
  myMaxPriority: number;
  /** Gates the default role: it is a hub setting. */
  isAdmin: boolean;
  /** `invites.bound`: this hub can mint an invite that admits one named key.
   *  A hub that ignores `bound_pubkey` mints an ordinary bearer code while the
   *  admin believes they named somebody, so the field stays off there. */
  supportsBoundInvites?: boolean;
  /** `invites.customcode`: the creator may choose the code. */
  supportsCustomInviteCode?: boolean;
  /** Resolves when created; rejects with the hub's reason (a taken code). */
  onCreateInvite: (
    maxUses: number | null,
    expiresInSeconds: number | null,
    grantRoleId: string | null,
    boundPubkey: string | null,
    code?: string | null,
  ) => void | Promise<void>;
  onRevokeInvite: (code: string) => void;
  /** Which of the hub's own surfaces use a link: code to "directory" and "widget". */
  usedBy?: Map<string, string[]>;
  actions: InviteManagerActions;
}

const plural = (n: number) => ({ count: n });

/** H-Inviti: the role everyone gets, a new link, and the valid ones. The
 *  fixed setting comes first so a long list never pushes it out of reach. */
export function InviteManager(props: Props) {
  const { t } = useTranslation();
  const { actions, may } = props;
  const missing = (permission: keyof typeof PERMISSION_KEY) => t("hub.admin.locked.permission", { permission: t(PERMISSION_KEY[permission]) });
  const [copied, setCopied] = useState<string | null>(null);
  const [uses, setUses] = useState("");
  const [usesOther, setUsesOther] = useState("");
  const [expiry, setExpiry] = useState("7d");
  const [expiryDays, setExpiryDays] = useState("");
  const [grantRoleId, setGrantRoleId] = useState("");
  const [boundPubkey, setBoundPubkey] = useState("");
  const [customCode, setCustomCode] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [roles, setRoles] = useState<RoleInfo[]>([]);
  const [defaultRoleId, setDefaultRoleId] = useState("");
  const [savedDefaultRoleId, setSavedDefaultRoleId] = useState("");
  const [defaultKnown, setDefaultKnown] = useState(false);

  useEffect(() => {
    let cancelled = false;
    actions.listRoles().then((r) => { if (!cancelled) setRoles(r); }).catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let cancelled = false;
    actions.getHubSettings()
      .then((s) => { if (!cancelled) { setDefaultKnown(true); setDefaultRoleId(s.default_invite_role_id ?? ""); setSavedDefaultRoleId(s.default_invite_role_id ?? ""); } })
      .catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useDraftSection(
    "invite-default-role",
    defaultRoleId !== savedDefaultRoleId,
    async () => {
      // "" clears the default; JSON null would read as "leave unchanged".
      await actions.saveHubSettings({ default_invite_role_id: defaultRoleId });
      setSavedDefaultRoleId(defaultRoleId);
    },
    () => setDefaultRoleId(savedDefaultRoleId),
  );

  const rolesById = new Map(roles.map((r) => [r.id, r]));
  const grantable = grantableRoles(roles, props.myMaxPriority);
  const defaultOptions = defaultInviteRoleOptions(roles);
  const defaultName = rolesById.get(savedDefaultRoleId)?.name ?? t(defaultKnown ? "hub.admin.join.invites.no_role" : "hub.admin.join.invites.hub_default");

  const selectedRole = grantRoleId ? rolesById.get(grantRoleId) : undefined;
  const bound = boundPubkey.trim();
  const adminCapped = selectedRole ? roleGrantsAdmin(selectedRole) : false;
  const forcesSingleUse = adminCapped || bound.length > 0;
  const code = customCode.trim().toLowerCase();
  const codeLooksWrong = code.length > 0 && !/^[a-z0-9_-]{3,32}$/.test(code);
  const boundLooksWrong = bound.length > 0 && !/^[0-9a-f]{64}$/i.test(bound);
  const positive = (v: string) => Number.isInteger(Number(v)) && Number(v) >= 1;
  const usesBad = !forcesSingleUse && uses === "other" && !positive(usesOther);
  const expiryBad = !adminCapped && expiry === "other" && !positive(expiryDays);

  function maxUses(): number | null {
    if (forcesSingleUse) return 1;
    if (uses === "other") return Number(usesOther);
    return uses ? Number(uses) : null;
  }
  function expiresIn(): number | null {
    if (adminCapped) return ADMIN_GRANT_DEFAULT_EXPIRY_SECS;
    if (expiry === "other") return Number(expiryDays) * 86400;
    return EXPIRIES.find(([k]) => k === expiry)?.[1] ?? null;
  }

  async function create() {
    setCreateError(null);
    try {
      await props.onCreateInvite(maxUses(), expiresIn(), grantRoleId || null, bound || null, code || null);
      setBoundPubkey("");
      setCustomCode("");
    } catch (e) {
      setCreateError(errorText(e));
    }
  }

  function expiryText(expiresAt: number | null): string {
    if (expiresAt === null) return t("hub.admin.join.invites.never");
    const left = expiresAt - Date.now() / 1000;
    if (left <= 0) return t("hub.admin.join.invites.expired");
    if (left >= 86400 - 1800) return t("hub.admin.join.invites.in_days", plural(Math.max(1, Math.round(left / 86400))));
    if (left >= 3600) return t("hub.admin.join.invites.in_hours", plural(Math.round(left / 3600)));
    return t("hub.admin.join.invites.in_minutes", plural(Math.max(1, Math.round(left / 60))));
  }
  const usedText = (inv: InviteInfo) => inv.max_uses === null
    ? t("hub.admin.join.invites.used_times", plural(inv.uses))
    : t("hub.admin.join.invites.used_of", { uses: inv.uses, max: inv.max_uses });

  const host = buildInviteLink(props.activeHubUrl, "").replace(/^https?:\/\//, "");

  return (
    <section>
      <h1>{t("settings.menu.hub.invites")}</h1>
      <p className="st-lead">{t("hub.admin.join.invites.lead")}</p>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.join.invites.everyone")}</h2>
        <SettingsCard>
          <SettingsListRow
            title={t("hub.admin.join.invites.default_role")}
            description={props.isAdmin ? t("hub.admin.join.invites.default_role_hint") : t("hub.admin.join.invites.default_role_admin_only")}
          >
            <select aria-label={t("hub.admin.join.invites.default_role")} disabled={!props.isAdmin} value={defaultRoleId} onChange={(e) => setDefaultRoleId(e.target.value)}>
              <option value="">{defaultKnown ? t("hub.admin.join.invites.no_role") : t("hub.admin.join.invites.hub_default")}</option>
              {defaultOptions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </SettingsListRow>
        </SettingsCard>
      </div>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.join.invites.new")}</h2>
        {!may.create && <p className="muted">{missing("invites.create")}</p>}
        <SettingsCard>
          <SettingsListRow
            title={t("hub.admin.join.invites.code")}
            description={props.supportsCustomInviteCode ? t("hub.admin.join.invites.code_hint") : t("hub.admin.join.invites.code_unsupported")}
            extra={codeLooksWrong && <span className="error-text">{t("invites.create.code_invalid")}</span>}
          >
            <label className="jn-codefield">
              <span className="jn-prefix">{host}</span>
              <input
                type="text"
                value={customCode}
                disabled={!may.create || !props.supportsCustomInviteCode}
                onChange={(e) => setCustomCode(e.target.value)}
                aria-label={t("hub.admin.join.invites.code")}
              />
            </label>
          </SettingsListRow>
          <SettingsListRow
            title={t("hub.admin.join.invites.uses")}
            description={forcesSingleUse ? t("hub.admin.join.invites.single_use") : undefined}
          >
            {uses === "other" && !forcesSingleUse && (
              <input type="number" className="hb-number" min={1} step={1} value={usesOther} onChange={(e) => setUsesOther(e.target.value)} aria-label={t("hub.admin.join.invites.uses")} />
            )}
            <select aria-label={t("hub.admin.join.invites.uses")} disabled={!may.create || forcesSingleUse} value={forcesSingleUse ? "1" : uses} onChange={(e) => setUses(e.target.value)}>
              <option value="">{t("hub.admin.join.invites.unlimited")}</option>
              {USES.filter(Boolean).map((u) => <option key={u} value={u}>{t("hub.admin.join.invites.times", plural(Number(u)))}</option>)}
              <option value="other">{t("hub.admin.join.invites.other")}</option>
            </select>
          </SettingsListRow>
          <SettingsListRow
            title={t("hub.admin.join.invites.expires")}
            description={adminCapped ? t("hub.admin.join.invites.admin_capped") : undefined}
          >
            {expiry === "other" && !adminCapped && (
              <input type="number" className="hb-number" min={1} step={1} value={expiryDays} onChange={(e) => setExpiryDays(e.target.value)} aria-label={t("hub.admin.join.invites.days")} />
            )}
            <select aria-label={t("hub.admin.join.invites.expires")} disabled={!may.create || adminCapped} value={adminCapped ? "1d" : expiry} onChange={(e) => setExpiry(e.target.value)}>
              <option value="1h">{t("hub.admin.join.invites.expiry_option.1h")}</option>
              <option value="1d">{t("hub.admin.join.invites.expiry_option.1d")}</option>
              <option value="7d">{t("hub.admin.join.invites.expiry_option.7d")}</option>
              <option value="30d">{t("hub.admin.join.invites.expiry_option.30d")}</option>
              <option value="never">{t("hub.admin.join.invites.never_option")}</option>
              <option value="other">{t("hub.admin.join.invites.other")}</option>
            </select>
          </SettingsListRow>
          <SettingsListRow title={t("hub.admin.join.invites.role")} description={may.create && !may.grantRole ? missing("roles.manage") : undefined}>
            <select aria-label={t("hub.admin.join.invites.role")} disabled={!may.create || !may.grantRole} value={grantRoleId} onChange={(e) => setGrantRoleId(e.target.value)}>
              <option value="">{defaultName}</option>
              {grantable.filter((r) => r.id !== savedDefaultRoleId).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </SettingsListRow>
          <SettingsListRow
            title={t("hub.admin.join.invites.bound")}
            description={props.supportsBoundInvites ? t("hub.admin.join.invites.bound_hint") : t("hub.admin.join.invites.bound_unsupported")}
            extra={boundLooksWrong && <span className="error-text">{t("invites.create.bound_invalid")}</span>}
          >
            <input
              type="text"
              className="jn-key"
              value={boundPubkey}
              disabled={!may.create || !props.supportsBoundInvites}
              placeholder={t("hub.admin.join.invites.bound_placeholder")}
              onChange={(e) => setBoundPubkey(e.target.value)}
              aria-label={t("hub.admin.join.invites.bound")}
            />
          </SettingsListRow>
          <div className="vs-row jn-end">
            {createError && <span className="error-text" role="alert">{hubErrorText(createError)}</span>}
            <button type="button" className="btn-primary btn-small" disabled={!may.create || codeLooksWrong || boundLooksWrong || usesBad || expiryBad} onClick={() => void create()}>
              {t("hub.admin.join.invites.create")}
            </button>
          </div>
        </SettingsCard>
      </div>

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.join.invites.valid")}</h2>
        {!may.revoke && <p className="muted">{t("hub.admin.join.invites.only_yours")}</p>}
        <SettingsCard>
          <div className="jn-links">
            {props.invites.length > 0 && (
              <div className="jn-links-head">
                <span>{t("hub.admin.join.invites.col_link")}</span>
                <span>{t("hub.admin.join.invites.col_used")}</span>
                <span>{t("hub.admin.join.invites.col_expires")}</span>
                <span />
              </div>
            )}
            {props.invites.length === 0 && <p className="md-empty">{t("hub.admin.join.invites.none")}</p>}
            {props.invites.map((inv) => {
              const link = buildInviteLink(props.activeHubUrl, inv.code);
              const role = inv.grant_role_id ? rolesById.get(inv.grant_role_id)?.name : undefined;
              return (
                <div key={inv.code} className="jn-link-row">
                  <span className="jn-link-name">
                    <code title={link}>…/join/{inv.code}</code>
                    {(props.usedBy?.get(inv.code) ?? []).map((u) => <span key={u} className="jn-chip">{t(`hub.admin.join.invites.used_by.${u}`)}</span>)}
                    {inv.bound_pubkey && <span className="jn-chip" title={inv.bound_pubkey}>{t("hub.admin.join.invites.bound_chip", { key: formatPubkey(inv.bound_pubkey) })}</span>}
                    {role && <span className="jn-chip">{role}</span>}
                  </span>
                  <span>{usedText(inv)}</span>
                  <span>{expiryText(inv.expires_at)}</span>
                  <span className="jn-link-actions">
                    <button
                      type="button"
                      className="btn-secondary btn-small"
                      onClick={() => { navigator.clipboard.writeText(link).catch(() => {}); setCopied(inv.code); setTimeout(() => setCopied(null), 2000); }}
                    >
                      {copied === inv.code ? t("invites.copied") : t("hub.admin.join.invites.copy")}
                    </button>
                    <button type="button" className="btn-small danger" disabled={!may.revoke} title={may.revoke ? undefined : missing("invites.revoke")} onClick={() => props.onRevokeInvite(inv.code)}>{t("invites.revoke")}</button>
                  </span>
                </div>
              );
            })}
          </div>
        </SettingsCard>
      </div>

    </section>
  );
}
