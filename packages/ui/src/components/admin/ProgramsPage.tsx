import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatDate } from "@wavvon/core";
import { askConfirm } from "../ConfirmDialog";
import { ErrorRetry } from "../ErrorRetry";
import { SettingsListRow } from "../settings/SettingsListRow";
import { SettingsCard } from "../settings/voice/SettingsCard";
import type { InviteInfo } from "../../types";
import { hubInitials } from "./AlliancePage";

/** One permission a program declared, and whether its roles already give it. */
export interface AppNeedStatus {
  permission: string;
  channel_id?: string;
  channel_name?: string;
  held: boolean;
}

export interface AppNeed {
  permission: string;
  channel_id?: string;
}

/** One program as `GET /admin/apps` describes it (capability `apps.needs`). */
export interface AdminApp {
  pubkey: string;
  name: string;
  avatar_url?: string;
  description?: string;
  commands: { name: string; description: string }[];
  /** The role the first grant made for it; absent until then. */
  role?: { id: string; name: string };
  roles: { id: string; name: string }[];
  added_by?: { pubkey: string; display_name?: string };
  added_at: number;
  needs: AppNeedStatus[];
}

export interface ProgramsActions {
  listApps: () => Promise<AdminApp[]>;
  grantNeed: (pubkey: string, need: AppNeed) => Promise<AdminApp>;
  grantAllNeeds: (pubkey: string) => Promise<AdminApp>;
}

interface Props {
  /** `roles.manage` on a hub with `apps.needs`: the programs and their needs. */
  actions?: ProgramsActions;
  /** `invites.manage` on a hub with `invites.bound`: an invite bound to one key. */
  createBoundInvite?: (pubkey: string) => Promise<InviteInfo | void>;
  /** The hub has `apps.boundinvite`: a program seated by its bound invite
   *  skips the application and the approval. */
  boundSeatsApproved: boolean;
  /** Absent without the permission to kick, which hides "Espelli". */
  onKick?: (pubkey: string) => Promise<boolean | void>;
  /** Opens Ruoli, at the program's own role when it has one. */
  onOpenRoles?: (roleId: string | null) => void;
  onOpenIntegrations?: () => void;
}

/** A need as the page lists it: reading and writing one channel are one line. */
interface NeedLine {
  key: string;
  label: string;
  held: boolean;
  grant: AppNeed[];
}

const KEY_RE = /^[0-9a-f]{64}$/i;

export function needLines(needs: AppNeedStatus[], t: (k: string, o?: Record<string, unknown>) => string, has: (k: string) => boolean): NeedLine[] {
  const label = (perm: string) =>
    has(`hub.admin.links.programs.need.${perm}`) ? t(`hub.admin.links.programs.need.${perm}`) : t(`hub.admin.roles.perm.${perm}`, { defaultValue: perm });
  const lines: NeedLine[] = [];
  const used = new Set<number>();
  needs.forEach((n, i) => {
    if (used.has(i)) return;
    const asNeed = (x: AppNeedStatus): AppNeed => (x.channel_id ? { permission: x.permission, channel_id: x.channel_id } : { permission: x.permission });
    if (n.channel_id && (n.permission === "messages.read" || n.permission === "messages.send")) {
      const other = n.permission === "messages.read" ? "messages.send" : "messages.read";
      const j = needs.findIndex((m, k) => k > i && !used.has(k) && m.permission === other && m.channel_id === n.channel_id);
      if (j >= 0) {
        used.add(j);
        const pair = [n, needs[j]];
        lines.push({
          key: `rw:${n.channel_id}`,
          label: t("hub.admin.links.programs.need_in", { what: t("hub.admin.links.programs.need.read_send"), channel: n.channel_name ?? n.channel_id }),
          held: pair.every((x) => x.held),
          grant: pair.filter((x) => !x.held).map(asNeed),
        });
        return;
      }
    }
    lines.push({
      key: `${n.permission}:${n.channel_id ?? ""}`,
      label: n.channel_id
        ? t("hub.admin.links.programs.need_in", {
            what: has(`hub.admin.links.programs.need_short.${n.permission}`) ? t(`hub.admin.links.programs.need_short.${n.permission}`) : label(n.permission),
            channel: n.channel_name ?? n.channel_id,
          })
        : label(n.permission),
      held: n.held,
      grant: n.held ? [] : [asNeed(n)],
    });
  });
  return lines;
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** H-Programmi: the hub's programs with what each needs, and adding one
 *  through an invite bound to its key. Granting, kicking and making the
 *  invite happen at once. */
export function ProgramsPage({ actions, createBoundInvite, boundSeatsApproved, onKick, onOpenRoles, onOpenIntegrations }: Props) {
  const { t, i18n } = useTranslation();
  const [apps, setApps] = useState<AdminApp[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [key, setKey] = useState("");
  const [invite, setInvite] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function load() {
    if (!actions) return;
    setLoadError(null);
    try {
      setApps(await actions.listApps());
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }

  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function act(id: string, fn: () => Promise<void>) {
    setBusy(id);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  const replace = (next: AdminApp) => setApps((list) => list?.map((a) => (a.pubkey === next.pubkey ? next : a)) ?? list);

  async function grant(app: AdminApp, needs: AppNeed[]) {
    await act(app.pubkey, async () => {
      let next = app;
      for (const n of needs) next = await actions!.grantNeed(app.pubkey, n);
      replace(next);
    });
  }

  async function kick(app: AdminApp) {
    if (!onKick) return;
    if (!(await askConfirm({ title: t("message.ctx.kick_confirm", { name: app.name }), confirmLabel: t("hub.admin.links.programs.kick"), danger: true }))) return;
    await act(app.pubkey, async () => {
      if ((await onKick(app.pubkey)) === false) return;
      await load();
    });
  }

  async function makeInvite() {
    if (!createBoundInvite) return;
    const pk = key.trim().toLowerCase();
    if (!KEY_RE.test(pk)) {
      setError(t("hub.admin.links.programs.bad_key"));
      return;
    }
    await act("invite", async () => {
      const inv = await createBoundInvite(pk);
      if (inv) {
        setInvite(inv.code);
        setCopied(false);
        setKey("");
      }
    });
  }

  const day = (at: number) => formatDate(at, { day: "numeric", month: "long" });

  return (
    <section>
      <h1>{t("settings.menu.hub.programs")}</h1>
      <p className="st-lead">{t("hub.admin.links.programs.lead")}</p>

      {actions && (
        <div className="vs-group">
          <h2 className="vs-group-title">{t("hub.admin.links.programs.in_hub", { count: apps?.length ?? 0 })}</h2>
          <SettingsCard>
            {apps === null && (loadError ? <ErrorRetry message={loadError} onRetry={load} /> : <p className="muted md-empty">{t("alliances.loading")}</p>)}
            {apps?.length === 0 && <p className="muted md-empty">{t("hub.admin.links.programs.none")}</p>}
            {apps?.map((app) => {
              const lines = needLines(app.needs, t, (k) => i18n.exists(k));
              const missing = lines.filter((l) => !l.held);
              const roleName = app.role?.name ?? app.name;
              const added = app.added_by
                ? t("hub.admin.links.programs.added_by", { name: app.added_by.display_name || app.added_by.pubkey.slice(0, 8), date: day(app.added_at) })
                : t("hub.admin.links.programs.added", { date: day(app.added_at) });
              const isBusy = busy === app.pubkey;
              return (
                <SettingsListRow
                  key={app.pubkey}
                  className="lk-program"
                  lead={app.avatar_url
                    ? <img className="st-tile lk-program-icon" src={app.avatar_url} alt="" />
                    : <span className="st-tile lk-program-icon" aria-hidden="true">{hubInitials(app.name)}</span>}
                  title={app.name}
                  description={(
                    <>
                      {app.description && <span>{app.description}</span>}
                      {app.commands.length > 0 && (
                        <span className="lk-commands">
                          {app.commands.map((c) => <code key={c.name} title={c.description}>/{c.name}</code>)}
                        </span>
                      )}
                      <span className="lk-program-meta">
                        {app.role && <>{t("hub.admin.links.programs.role")} <strong>{app.role.name}</strong> · </>}
                        {added}
                      </span>
                    </>
                  )}
                  extra={lines.length > 0 ? (
                    <div className="lk-needs">
                      <div className="lk-needs-head">
                        <span>{t("hub.admin.links.programs.needs")}</span>
                        {missing.length > 0 && (
                          <span className="lk-needs-missing">
                            {t("hub.admin.links.programs.missing", { count: missing.length })}
                            {" · "}
                            <button type="button" className="st-link lk-grant-all" disabled={isBusy} onClick={() => void act(app.pubkey, async () => replace(await actions.grantAllNeeds(app.pubkey)))}>
                              {t("hub.admin.links.programs.grant_all")}
                            </button>
                          </span>
                        )}
                      </div>
                      <ul className="lk-needs-list">
                        {lines.map((l) => (
                          <li key={l.key} className={l.held ? "held" : undefined}>
                            <span className="lk-need-mark" aria-hidden="true">{l.held ? "✓" : ""}</span>
                            <span className="lk-need-label">{l.label}</span>
                            {l.held
                              ? <span className="lk-need-held">{t("hub.admin.links.programs.has_it")}</span>
                              : <button type="button" className="btn-small" disabled={isBusy} onClick={() => void grant(app, l.grant)}>{t("hub.admin.links.programs.grant")}</button>}
                          </li>
                        ))}
                      </ul>
                      <p className="lk-needs-note">{t("hub.admin.links.programs.grant_note", { role: roleName })}</p>
                    </div>
                  ) : undefined}
                >
                  {onOpenRoles && (
                    <button type="button" className="btn-small" onClick={() => onOpenRoles(app.role?.id ?? null)}>
                      {t("hub.admin.links.programs.roles")}
                    </button>
                  )}
                  {onKick && (
                    <button type="button" className="btn-small danger" disabled={isBusy} onClick={() => void kick(app)}>
                      {t("hub.admin.links.programs.kick")}
                    </button>
                  )}
                </SettingsListRow>
              );
            })}
          </SettingsCard>
        </div>
      )}

      {createBoundInvite && (
        <div className="vs-group">
          <h2 className="vs-group-title">{t("hub.admin.links.programs.add")}</h2>
          <SettingsCard>
            <SettingsListRow
              title={t("hub.admin.links.programs.step_key")}
              description={t("hub.admin.links.programs.step_key_desc")}
            >
              <input
                type="text"
                className="lk-field"
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder={t("hub.admin.links.programs.key_placeholder")}
                aria-label={t("hub.admin.links.programs.key_placeholder")}
                spellCheck={false}
              />
            </SettingsListRow>
            <SettingsListRow
              title={t("hub.admin.links.programs.step_invite")}
              description={t(boundSeatsApproved ? "hub.admin.links.programs.step_invite_desc" : "hub.admin.links.programs.step_invite_desc_older")}
              extra={invite ? (
                <div className="lk-code-row">
                  <code className="pubkey-display lk-code">{invite}</code>
                  <button type="button" className="btn-small" onClick={() => { navigator.clipboard?.writeText(invite).catch(() => {}); setCopied(true); }}>
                    {copied ? t("hub.admin.links.copied") : t("alliances.invite.code.copy")}
                  </button>
                </div>
              ) : undefined}
            >
              <button type="button" className="btn-small primary" disabled={busy === "invite" || !key.trim()} onClick={() => void makeInvite()}>
                {t("hub.admin.links.programs.create_invite")}
              </button>
            </SettingsListRow>
          </SettingsCard>
        </div>
      )}
      {error && <p className="vs-error" role="alert">{error}</p>}
      {onOpenIntegrations && (
        <p className="lk-note">
          {t("hub.admin.links.programs.webhook_note")}{" "}
          <button type="button" className="st-link" onClick={onOpenIntegrations}>{t("hub.admin.links.programs.integrations_link")}</button>
        </p>
      )}
    </section>
  );
}
