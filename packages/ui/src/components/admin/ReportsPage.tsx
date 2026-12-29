import { useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { formatDate, formatPubkey } from "@wavvon/core";
import { askConfirm } from "../ConfirmDialog";
import { Avatar } from "../Avatar";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { SettingsListRow } from "../settings/SettingsListRow";
import type { BanlistFlag, Report, ReportAction, User } from "../../types";
import { useNames, type NameSource } from "./useNames";
import { errorText, hubErrorText } from "../../utils/hubErrorText";

export interface ContentReportsActions {
  /** `GET /admin/reports?status=` — pending is what a moderator opens this for. */
  listReports: (status: string) => Promise<Report[]>;
  reviewReport: (reportId: string, action: ReportAction) => Promise<void>;
}

export interface BanlistFlagsActions {
  listFlags: (status: "pending", cursor?: string) => Promise<BanlistFlag[]>;
  dismissFlag: (id: string) => Promise<void>;
}

/** The reports on one message: what the page shows as one row. */
export interface ReportedMessage {
  messageId: string;
  channelId: string;
  author?: string;
  content: string | null;
  reasons: string[];
  reports: Report[];
}

/** Reports arrive one per reporter; the page acts on the message. */
export function groupReports(reports: Report[]): ReportedMessage[] {
  const out = new Map<string, ReportedMessage>();
  for (const r of reports) {
    let g = out.get(r.message_id);
    if (!g) {
      g = { messageId: r.message_id, channelId: r.channel_id, author: r.message_author_pubkey, content: r.message_content, reasons: [], reports: [] };
      out.set(r.message_id, g);
    }
    g.reports.push(r);
    const reason = r.reason.trim();
    if (reason && !g.reasons.includes(reason)) g.reasons.push(reason);
  }
  // The most reported first; the hub answers newest first, and sort is stable.
  return [...out.values()].sort((a, b) => b.reports.length - a.reports.length);
}

function excerpt(s: string, max = 24): string {
  return s.length > max ? `${s.slice(0, max).trimEnd()} …` : s;
}

interface Props {
  reports: ContentReportsActions;
  /** Present on a hub advertising `moderation.banlistflags`. */
  flags?: BanlistFlagsActions;
  channels: { id: string; name: string }[];
  profiles: Map<string, User>;
  names: NameSource;
  /** The followed list's name when the hub does not say it. */
  hubName?: (pubkey: string) => string | undefined;
  /** Absent when the viewer may not ban: the Banna buttons go. */
  ban?: (pubkey: string) => Promise<boolean | void>;
  /** The report's own ban needs a permanent ban on a hub with `moderation.pages`. */
  canBanFromReport: boolean;
  onLoaded?: (messages: number) => void;
  /** Absent when the viewer cannot open that page. */
  onOpenBans?: () => void;
  onOpenIntegrations?: () => void;
}

/** H-Segnalazioni: messages members reported, one row per message, and the
 *  members a followed ban list only flags. Every action here is immediate. */
export function ReportsPage({ reports, flags, channels, profiles, names, hubName, ban, canBanFromReport, onLoaded, onOpenBans, onOpenIntegrations }: Props) {
  const { t } = useTranslation();
  const [messages, setMessages] = useState<ReportedMessage[] | null>(null);
  const [flagged, setFlagged] = useState<BanlistFlag[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadReports() {
    try {
      const grouped = groupReports(await reports.listReports("pending"));
      setMessages(grouped);
      onLoaded?.(grouped.length);
    } catch (e) {
      setError(errorText(e));
    }
  }

  useEffect(() => {
    void loadReports();
    flags?.listFlags("pending").then(setFlagged, (e) => setError(errorText(e)));
    // Actions are stable objects from the app's wiring; re-running on them
    // would reload the queue on every parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function run(id: string, fn: () => Promise<void>) {
    setBusy(id);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  async function review(m: ReportedMessage, action: ReportAction) {
    if (action !== "dismiss") {
      const ok = await askConfirm({
        title: t(`hub.admin.reports.confirm.${action}.title`),
        body: t(`hub.admin.reports.confirm.${action}.body`),
        confirmLabel: t(action === "ban_user" ? "hub.admin.mod.reports.ban" : "hub.admin.reports.delete_message"),
        danger: true,
      });
      if (!ok) return;
    }
    await run(m.messageId, async () => {
      const [first, ...rest] = m.reports;
      await reports.reviewReport(first.id, action);
      // The other reports on the message were answered by the same act.
      await Promise.all(rest.map((r) => reports.reviewReport(r.id, "dismiss").catch(() => {})));
    });
    await loadReports();
  }

  async function banFlagged(f: BanlistFlag) {
    if (!ban) return;
    await run(f.id, async () => {
      if ((await ban(f.subject_pubkey)) === false) return;
      await flags!.dismissFlag(f.id);
      setFlagged((fs) => fs?.filter((x) => x.id !== f.id) ?? null);
    });
  }

  async function dismissFlag(f: BanlistFlag) {
    await run(f.id, async () => {
      await flags!.dismissFlag(f.id);
      setFlagged((fs) => fs?.filter((x) => x.id !== f.id) ?? null);
    });
  }

  const nameOf = useNames([...(messages ?? []).map((m) => m.author), ...(messages ?? []).flatMap((m) => m.reports.map((r) => r.reporter_pubkey)), ...(flagged ?? []).map((f) => f.subject_pubkey)], names);
  const when = (at: number) => formatDate(at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const channelName = (id: string) => channels.find((c) => c.id === id)?.name ?? t("hub.admin.audit.deleted_channel");

  return (
    <section>
      <h1>{t("settings.menu.hub.reports")}</h1>
      <p className="st-lead">{t("hub.admin.mod.reports.lead")}</p>
      {error && <p className="error-text" role="alert">{hubErrorText(error)}</p>}

      <div className="vs-group">
        <h2 className="vs-group-title">{t("hub.admin.mod.reports.messages", { count: messages?.length ?? 0 })}</h2>
        <SettingsCard>
          {messages === null && !error && <p className="muted md-empty">{t("hub.admin.reports.loading")}</p>}
          {messages?.length === 0 && <p className="muted md-empty">{t("hub.admin.reports.empty")}</p>}
          {messages?.map((m) => (
            <SettingsListRow
              key={m.messageId}
              title={m.author ? t("hub.admin.mod.reports.where_who", { channel: channelName(m.channelId), name: nameOf(m.author) }) : `#${channelName(m.channelId)}`}
              description={`${t("hub.admin.mod.reports.what", {
                excerpt: m.content ? `«${excerpt(m.content)}»` : t("hub.admin.mod.reports.gone"),
                count: m.reports.length,
                reasons: m.reasons.join(", ") || t("hub.admin.mod.reports.no_reason"),
              })} · ${t("hub.admin.mod.reports.latest", { date: when(Math.max(...m.reports.map((r) => r.reported_at))) })}`}
              extra={open === m.messageId && (
                <ul className="md-entries md-reporters" aria-label={t("hub.admin.mod.reports.reporters")}>
                  {m.reports.map((r) => (
                    <li key={r.id}>
                      <span title={r.reporter_pubkey}>{nameOf(r.reporter_pubkey)}</span>
                      <span className="muted">{r.reason.trim() || t("hub.admin.mod.reports.no_reason")}</span>
                      <span className="muted">{when(r.reported_at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            >
              <button type="button" className="btn-small" aria-expanded={open === m.messageId} onClick={() => setOpen(open === m.messageId ? null : m.messageId)}>{t("hub.admin.mod.reports.who")}</button>
              <button type="button" className="btn-small" disabled={busy === m.messageId} onClick={() => void review(m, "dismiss")}>{t("hub.admin.mod.ignore")}</button>
              <button type="button" className="btn-small" disabled={busy === m.messageId || !m.content} onClick={() => void review(m, "delete_message")}>{t("hub.admin.reports.delete_message")}</button>
              {canBanFromReport && (
                <button type="button" className="btn-small danger" disabled={busy === m.messageId} onClick={() => void review(m, "ban_user")}>{t("hub.admin.mod.reports.ban")}</button>
              )}
            </SettingsListRow>
          ))}
        </SettingsCard>
      </div>

      {flags && (
        <div className="vs-group">
          <div className="pp-group-head">
            <h2 className="vs-group-title">{t("hub.admin.mod.reports.listed", { count: flagged?.length ?? 0 })}</h2>
            {onOpenBans && <button type="button" className="st-link" onClick={onOpenBans}>{t("hub.admin.mod.reports.lists_link")}</button>}
          </div>
          <SettingsCard>
            {flagged === null && !error && <p className="muted md-empty">{t("hub.admin.reports.loading")}</p>}
            {flagged?.length === 0 && <p className="muted md-empty">{t("hub.admin.banlist_flags.empty")}</p>}
            {flagged?.map((f) => {
              const source = f.source_name || hubName?.(f.source_hub_pubkey) || formatPubkey(f.source_hub_pubkey);
              const profile = profiles.get(f.subject_pubkey);
              return (
                <SettingsListRow
                  key={f.id}
                  lead={<Avatar src={profile?.avatar} name={nameOf(f.subject_pubkey)} pubkey={f.subject_pubkey} size={30} />}
                  title={<span title={f.subject_pubkey}>{nameOf(f.subject_pubkey)}</span>}
                  description={f.reason?.trim()
                    ? t("hub.admin.mod.reports.in_list_reason", { list: source, reason: f.reason.trim() })
                    : t("hub.admin.mod.reports.in_list", { list: source })}
                >
                  <button type="button" className="btn-small" disabled={busy === f.id} onClick={() => void dismissFlag(f)}>{t("hub.admin.mod.ignore")}</button>
                  {ban && (
                    <button type="button" className="btn-small danger" disabled={busy === f.id} onClick={() => void banFlagged(f)}>{t("hub.admin.mod.reports.ban")}</button>
                  )}
                </SettingsListRow>
              );
            })}
          </SettingsCard>
        </div>
      )}

      <p className="pp-foot">
        <Trans
          i18nKey="hub.admin.mod.reports.automod"
          values={{ page: t("settings.menu.hub.integrations") }}
          components={{ page: onOpenIntegrations ? <button type="button" className="st-link" onClick={onOpenIntegrations} /> : <span /> }}
        />
      </p>
    </section>
  );
}
