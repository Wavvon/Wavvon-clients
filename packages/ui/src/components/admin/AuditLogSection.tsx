import { useEffect, useState, type ReactNode } from "react";
import { Trans, useTranslation } from "react-i18next";
import { formatDate, formatPubkey } from "@wavvon/core";
import type { AuditLogEntry, AuditLogPage } from "../../types";
import { ErrorRetry } from "../ErrorRetry";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { useNames, type NameSource } from "./useNames";
import { hubErrorText } from "../../utils/hubErrorText";

export interface AuditLogQuery {
  cursor?: number;
  limit: number;
  eventType?: string;
  actor?: string;
  /** Only what administrators and moderators did (`moderation.pages`). */
  staffOnly?: boolean;
}

export interface AuditLogSectionActions {
  getAuditLog: (opts: AuditLogQuery) => Promise<AuditLogPage>;
}

interface Props {
  actions: AuditLogSectionActions;
  /** The people offered in the "who" filter. */
  members: { public_key: string; display_name: string | null }[];
  channels: { id: string; name: string; is_category?: boolean; channel_type?: string }[];
  names: NameSource;
  /** The hub has `moderation.pages`, so it can filter to staff actions. */
  canFilterStaff: boolean;
}

const PAGE = 20;

/** What administrators and moderators do, as the hub's `staff_only` filter
 *  defines it (Wavvon-server `STAFF_EVENT_TYPES`). */
const STAFF_EVENT_TYPES = [
  "member.banned",
  "member.unbanned",
  "member.kicked",
  "voice.kicked",
  "message.deleted_by_moderator",
  "message.deleted_by_visitor",
  "forum.post_deleted_by_visitor",
  "forum.reply_deleted_by_visitor",
  "role.assigned",
  "role.unassigned",
  "role.appearance_updated",
  "role_category.created",
  "role_category.updated",
  "role_category.deleted",
  "channel.created",
  "channel.deleted",
  "channel.permission_overwrite.set",
  "channel.permission_overwrite.cleared",
  "invite.created",
  "hub.updated",
  "hub.lockdown",
];

/** A hub without `moderation.pages` cannot filter to staff; these are the
 *  other events it writes. */
const OTHER_EVENT_TYPES = [
  "member.joined",
  "member.left",
  "voice.joined",
  "voice.left",
  "message.created",
  "soundboard.clip_uploaded",
  "soundboard.clip_deleted",
  "soundboard.clip_updated",
];

/** Which page of the hub settings a `hub.updated` field belongs to. */
const FIELD_AREA: Record<string, string> = {
  name: "card", description: "card", icon: "card", landing_image: "card", landing_colors: "card", spoken_languages: "card",
  timezone: "behaviour", birthdays_enabled: "behaviour", name_color_mode: "behaviour", afk_channel_id: "behaviour",
  afk_timeout_secs: "behaviour", max_channel_depth: "behaviour",
  require_approval: "entry", min_security_level: "entry", lobby_enabled: "entry", lobby_message: "entry", challenge_difficulty: "entry",
  max_attachment_bytes: "attachments", max_upload_bytes: "attachments", max_preview_image_bytes: "attachments",
};
const AREA_ORDER = ["card", "behaviour", "entry", "attachments", "other"];

/** What a `hub.updated` row names: the first page, in menu order, that one of
 *  the changed fields belongs to. */
export function hubUpdatedArea(fields: string[]): string {
  const areas = fields.map((f) => FIELD_AREA[f] ?? "other");
  return AREA_ORDER.find((a) => areas.includes(a)) ?? "other";
}

/**
 * Turn either answer of `GET /admin/audit-log` into one page shape. A hub with
 * `audit.newest` answers a plain array, newest first, and a full page means
 * there may be more; an older one answers `{entries, next_cursor}` oldest
 * first and ignores the filters, which `newestFirst: false` tells the page.
 */
export function normalizeAuditPage(body: unknown, limit: number): AuditLogPage {
  if (Array.isArray(body)) {
    const entries = body as AuditLogEntry[];
    return {
      entries,
      next_cursor: entries.length === limit ? entries[entries.length - 1].seq : null,
      newestFirst: true,
    };
  }
  const env = body as { entries: AuditLogEntry[]; next_cursor: number | null };
  return { entries: env.entries, next_cursor: env.next_cursor, newestFirst: false };
}

/** H-Registro: one row per act, what was done, who did it and when. */
export function AuditLogSection({ actions, members, channels, names, canFilterStaff }: Props) {
  const { t, i18n } = useTranslation();
  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  const [filterable, setFilterable] = useState(true);
  const [staffOnly, setStaffOnly] = useState(canFilterStaff);
  const [eventType, setEventType] = useState("");
  const [actor, setActor] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load(next?: number) {
    setLoading(true);
    setError(null);
    try {
      const page = await actions.getAuditLog({
        cursor: next,
        limit: PAGE,
        eventType: eventType || undefined,
        actor: actor || undefined,
        staffOnly: staffOnly || undefined,
      });
      setEntries((prev) => (next == null ? page.entries : [...prev, ...page.entries]));
      setCursor(page.next_cursor);
      setFilterable(page.newestFirst);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventType, actor, staffOnly]);

  const nameOf = useNames(entries.flatMap((e) => [e.actor_pubkey, e.target_pubkey]), names);
  const types = staffOnly ? STAFF_EVENT_TYPES : [...STAFF_EVENT_TYPES, ...OTHER_EVENT_TYPES];
  const typeLabel = (type: string) => {
    const key = `hub.admin.mod.log.type.${type}`;
    return i18n.exists(key) ? t(key) : type;
  };

  function what(e: AuditLogEntry): ReactNode {
    const payload = (e.payload ?? {}) as { name?: string; role_name?: string; code?: string; fields?: string[]; enabled?: boolean };
    const known = channels.find((c) => c.id === e.channel_id);
    const name = payload.name ?? known?.name;
    // Only a text channel or a forum is written with a #, the way the sidebar draws it:
    // a category, a voice room or a channel no longer here is just its name.
    const hashed = known && !known.is_category && (known.channel_type ?? "text") !== "voice" && known.channel_type !== "spawner";
    const channel = name ? (hashed ? `#${name}` : name) : t("hub.admin.audit.deleted_channel");
    const bold = { b: <strong /> };
    if (e.event_type === "hub.updated") {
      const fields = payload.fields ?? [];
      return (
        <>
          {t(`hub.admin.mod.log.hub_updated.${hubUpdatedArea(fields)}`)}
          {fields.length > 1 && <span className="muted"> {t("hub.admin.mod.log.and_more", { count: fields.length - 1 })}</span>}
        </>
      );
    }
    if (e.event_type === "hub.lockdown") return t(payload.enabled === false ? "hub.admin.mod.log.lockdown_off" : "hub.admin.mod.log.lockdown_on");
    const values = {
      target: e.target_pubkey ? nameOf(e.target_pubkey) : "",
      channel,
      role: payload.role_name ?? "",
      code: payload.code ?? "",
      event: e.event_type,
    };
    const key = `hub.admin.mod.log.event.${e.event_type}`;
    return i18n.exists(key)
      ? <Trans i18nKey={key} values={values} components={bold} />
      : t("hub.admin.mod.log.unknown", values);
  }

  const when = (at: number) => formatDate(at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <section>
      <h1>{t("settings.menu.hub.audit")}</h1>
      <p className="st-lead">{t("hub.admin.mod.log.lead")}</p>
      <div className="md-filters">
        <select
          aria-label={t("hub.admin.mod.log.scope")}
          value={staffOnly ? "staff" : "all"}
          disabled={!canFilterStaff || !filterable}
          title={!filterable ? t("hub.admin.mod.log.filters_unavailable") : canFilterStaff ? undefined : t("hub.admin.mod.log.scope_unavailable")}
          onChange={(e) => {
            const next = e.target.value === "staff";
            if (next && !STAFF_EVENT_TYPES.includes(eventType)) setEventType("");
            setStaffOnly(next);
          }}
        >
          <option value="all">{t("hub.admin.mod.log.scope_all")}</option>
          <option value="staff">{t("hub.admin.mod.log.scope_staff")}</option>
        </select>
        <select aria-label={t("hub.admin.audit.filter_event")} value={eventType} disabled={!filterable} title={filterable ? undefined : t("hub.admin.mod.log.filters_unavailable")} onChange={(e) => setEventType(e.target.value)}>
          <option value="">{t("hub.admin.mod.log.all_actions")}</option>
          {types.map((type) => (
            <option key={type} value={type}>{typeLabel(type)}</option>
          ))}
        </select>
        <select aria-label={t("hub.admin.audit.filter_actor")} value={actor} disabled={!filterable} title={filterable ? undefined : t("hub.admin.mod.log.filters_unavailable")} onChange={(e) => setActor(e.target.value)}>
          <option value="">{t("hub.admin.mod.log.all_people")}</option>
          {members.map((m) => (
            <option key={m.public_key} value={m.public_key}>{m.display_name || formatPubkey(m.public_key)}</option>
          ))}
        </select>
      </div>
      {error && entries.length > 0 && <p className="error-text">{hubErrorText(error)}</p>}

      {entries.length === 0 && !loading && error ? (
        <ErrorRetry message={error} onRetry={() => load()} />
      ) : (
        <div className="vs-group md-log">
          <SettingsCard>
            {entries.length === 0 ? (
              <p className="muted md-empty">{loading ? t("hub.admin.audit.loading") : t("hub.admin.audit.empty")}</p>
            ) : (
              <div role="table" aria-label={t("settings.menu.hub.audit")}>
                <div className="md-table-head md-cols-log" role="row">
                  <span role="columnheader">{t("hub.admin.mod.col.action")}</span>
                  <span role="columnheader">{t("hub.admin.mod.col.who")}</span>
                  <span role="columnheader">{t("hub.admin.mod.col.when")}</span>
                </div>
                {entries.map((e) => (
                  <div key={e.seq} className="md-table-row md-cols-log" role="row">
                    <span role="cell">{what(e)}</span>
                    <span role="cell" title={e.actor_pubkey ?? undefined}>{e.actor_pubkey ? nameOf(e.actor_pubkey) : t("hub.admin.audit.the_hub")}</span>
                    <span role="cell">{when(e.at)}</span>
                  </div>
                ))}
              </div>
            )}
          </SettingsCard>
        </div>
      )}

      {entries.length > 0 && loading && <p className="muted md-more">{t("hub.admin.audit.loading")}</p>}
      {cursor != null && !loading && (
        <button type="button" className="md-more" onClick={() => load(cursor)}>
          {t(filterable ? "hub.admin.mod.log.older" : "hub.admin.audit.load_more")}
        </button>
      )}
    </section>
  );
}
