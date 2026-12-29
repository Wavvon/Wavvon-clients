import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatRelative } from "@wavvon/core";
import type { Channel } from "@wavvon/core";
import type {
  EventSubscription,
  OutgoingWebhookCreatedResult,
  OutgoingWebhookDelivery,
  OutgoingWebhookSummary,
} from "../../types";
import { EventSubscriptionEditor, eventSubscriptionsAreValid, isWebhookEventType } from "../events/EventSubscriptionEditor";
import { useConfirm } from "../ConfirmDialog";
import { ChevronIcon } from "../Icons";
import { useDraftSection } from "../settings/SettingsDraft";
import { SettingsListRow } from "../settings/SettingsListRow";
import { SmallMenu } from "../settings/SmallMenu";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { disclosureText, joinList, type MessageDisclosure } from "../../utils/messageDisclosure";
import { errorText, hubErrorText } from "../../utils/hubErrorText";

/** Every hub call this section makes, injected — the same shape the other
 *  admin sections use, so the component itself has no transport. */
export interface OutgoingWebhookActions {
  list: () => Promise<OutgoingWebhookSummary[]>;
  create: (url: string, displayName: string | null) => Promise<OutgoingWebhookCreatedResult>;
  update: (
    id: string,
    patch: { url?: string; display_name?: string; active?: boolean },
  ) => Promise<void>;
  remove: (id: string) => Promise<void>;
  getSubscriptions: (id: string) => Promise<EventSubscription[]>;
  setSubscriptions: (id: string, subscriptions: EventSubscription[]) => Promise<{ count: number }>;
  rotateSecret: (id: string) => Promise<{ secret: string }>;
  enable: (id: string) => Promise<void>;
  listDeliveries: (
    id: string,
    params: { limit?: number; cursor?: string; eventType?: string; success?: boolean },
  ) => Promise<OutgoingWebhookDelivery[]>;
  /** What the hub card discloses now; null when the hub does not advertise `webhooks.disclosure`. */
  disclosures: () => Promise<MessageDisclosure[] | null>;
}

interface Props {
  channels: Channel[];
  actions: OutgoingWebhookActions;
}

interface DeliveryLog {
  rows: OutgoingWebhookDelivery[];
  eventType: string;
  success: string;
  loading: boolean;
}

/** The disclosure names a host without its port. */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function errorMessage(e: unknown): string {
  return errorText(e);
}

function SecretReveal({ title, warning, secret, onDismiss }: { title: string; warning: string; secret: string; onDismiss: () => void }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  return (
    <div className="secret-reveal">
      <p className="secret-warning">{title}</p>
      <p className="muted">{warning}</p>
      <code className="secret-value">{secret}</code>
      <div className="secret-actions">
        <button
          type="button"
          className="btn-small"
          onClick={() => {
            navigator.clipboard?.writeText(secret).catch(() => {});
            setCopied(true);
          }}
        >
          {copied ? t("hub.admin.owh.secret.copied") : t("hub.admin.owh.secret.copy")}
        </button>
      </div>
      <label className="checkbox-label">
        <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
        {t("hub.admin.owh.secret.confirm")}
      </label>
      <div className="secret-actions">
        <button type="button" className="btn-small" disabled={!confirmed} onClick={onDismiss}>
          {t("hub.admin.owh.secret.dismiss")}
        </button>
      </div>
    </div>
  );
}

/** H-Integrazioni, "Webhook in uscita". Adding, removing, pausing and a new
 *  secret happen at once; the events a webhook receives are a draft. */
export function OutgoingWebhooksSection({ channels, actions }: Props) {
  const { t, i18n } = useTranslation();
  const { confirm, dialog } = useConfirm();
  const [webhooks, setWebhooks] = useState<OutgoingWebhookSummary[] | null>(null);
  const [url, setUrl] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);
  const [rotated, setRotated] = useState<{ id: string; secret: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [disclosures, setDisclosures] = useState<MessageDisclosure[] | null>(null);
  const [sendsMessages, setSendsMessages] = useState<Record<string, boolean>>({});
  const [eventsOpen, setEventsOpen] = useState<string | null>(null);
  const [logOpen, setLogOpen] = useState<string | null>(null);
  const [savedSubs, setSavedSubs] = useState<Record<string, EventSubscription[]>>({});
  const [draftSubs, setDraftSubs] = useState<Record<string, EventSubscription[]>>({});
  const [logs, setLogs] = useState<Record<string, DeliveryLog>>({});

  const textChannels = channels.filter((c) => !c.is_category);

  async function loadWebhooks() {
    try {
      const list = await actions.list();
      setWebhooks(list);
      const known = await Promise.all(list.map((wh) => actions.getSubscriptions(wh.id).then(
        (subs) => [wh.id, subs.some((x) => x.event.startsWith("message.") && x.event !== "message.mention")] as const,
        () => null,
      )));
      setSendsMessages(Object.fromEntries(known.filter((k) => k !== null)));
      setDisclosures(await actions.disclosures().catch(() => null));
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  useEffect(() => { void loadWebhooks(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const changedSubs = Object.entries(draftSubs).filter(([id, subs]) => savedSubs[id] && JSON.stringify(subs) !== JSON.stringify(savedSubs[id]));
  useDraftSection(
    "outgoing-webhook-events",
    changedSubs.length,
    async () => {
      for (const [id, subs] of changedSubs) {
        if (!eventSubscriptionsAreValid(subs)) throw new Error(t("hub.admin.links.integrations.events_need_channel"));
        await actions.setSubscriptions(id, subs);
        setSavedSubs((s) => ({ ...s, [id]: subs }));
      }
      setDraftSubs({});
      await loadWebhooks();
    },
    () => setDraftSubs({}),
  );

  async function run(fn: () => Promise<void>) {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function handleCreate() {
    if (!url.trim()) return;
    setCreating(true);
    setCreatedSecret(null);
    await run(async () => {
      const result = await actions.create(url.trim(), displayName.trim() || null);
      setCreatedSecret(result.secret);
      setUrl("");
      setDisplayName("");
      await loadWebhooks();
    });
    setCreating(false);
  }

  async function handleDelete(id: string) {
    if (!(await confirm({ title: t("hub.admin.owh.delete_confirm"), confirmLabel: t("hub.admin.owh.delete"), danger: true }))) return;
    await run(async () => {
      await actions.remove(id);
      await loadWebhooks();
    });
  }

  async function toggleEvents(id: string) {
    const next = eventsOpen === id ? null : id;
    setEventsOpen(next);
    if (next && !savedSubs[id]) {
      await run(async () => {
        const subs = await actions.getSubscriptions(id);
        setSavedSubs((s) => ({ ...s, [id]: subs }));
      });
    }
  }

  async function loadLog(id: string, eventType: string, success: string, cursor?: string) {
    setLogs((l) => ({ ...l, [id]: { rows: l[id]?.rows ?? [], eventType, success, loading: true } }));
    try {
      const rows = await actions.listDeliveries(id, {
        limit: 50,
        cursor,
        eventType: eventType || undefined,
        success: success === "" ? undefined : success === "true",
      });
      setLogs((l) => ({ ...l, [id]: { rows: cursor ? [...(l[id]?.rows ?? []), ...rows] : rows, eventType, success, loading: false } }));
    } catch (e) {
      setError(errorMessage(e));
      setLogs((l) => ({ ...l, [id]: { ...(l[id] ?? { rows: [], eventType, success }), loading: false } }));
    }
  }

  function toggleLog(id: string) {
    const next = logOpen === id ? null : id;
    setLogOpen(next);
    if (next && !logs[id]) void loadLog(id, "", "");
  }

  function description(wh: OutgoingWebhookSummary): string {
    const host = hostOf(wh.url);
    const disclosed = sendsMessages[wh.id] === false ? undefined : disclosures?.find((d) => d.host === host && (d.channels.length > 0 || d.allChannels));
    const events = disclosed
      ? t("hub.admin.links.integrations.events_including", {
          count: wh.subscription_count,
          channels: disclosed.allChannels ? t("hub_card.disclosure.all_channels") : joinList(disclosed.channels.map((c) => `#${c}`), i18n.language),
        })
      : t("hub.admin.links.integrations.events", { count: wh.subscription_count });
    const parts = [events];
    if (!wh.active) {
      parts.push(t(wh.failure_count > 0 ? "hub.admin.links.integrations.stopped" : "hub.admin.links.integrations.paused"));
    }
    if (wh.last_delivery_at) parts.push(t("hub.admin.links.integrations.last_ok", { when: formatRelative(wh.last_delivery_at) }));
    return parts.join(" · ");
  }

  return (
    <div className="vs-group">
      {dialog}
      <h2 className="vs-group-title">{t("hub.admin.links.integrations.outgoing")}</h2>
      <SettingsCard>
        {webhooks?.map((wh) => {
          const subs = draftSubs[wh.id] ?? savedSubs[wh.id];
          const log = logs[wh.id];
          return (
            <SettingsListRow
              key={wh.id}
              title={wh.display_name ? <>{wh.url} <span className="lk-row-aside">{wh.display_name}</span></> : wh.url}
              description={description(wh)}
              extra={(eventsOpen === wh.id || logOpen === wh.id || rotated?.id === wh.id) ? (
                <>
                  {rotated?.id === wh.id && (
                    <SecretReveal
                      title={t("hub.admin.owh.secret.rotated")}
                      warning={t("hub.admin.owh.secret.warn_rotated")}
                      secret={rotated.secret}
                      onDismiss={() => setRotated(null)}
                    />
                  )}
                  {eventsOpen === wh.id && (
                    subs
                      ? <EventSubscriptionEditor channels={textChannels} value={subs} onChange={(next) => setDraftSubs((d) => ({ ...d, [wh.id]: next }))} />
                      : <p className="muted">{t("hub.admin.owh.subs.loading")}</p>
                  )}
                  {logOpen === wh.id && (
                    <div className="lk-log">
                      <div className="lk-code-row">
                        <select
                          aria-label={t("hub.admin.owh.log.all_events")}
                          value={log?.eventType ?? ""}
                          onChange={(e) => void loadLog(wh.id, e.target.value, log?.success ?? "")}
                        >
                          <option value="">{t("hub.admin.owh.log.all_events")}</option>
                          {Array.from(new Set((log?.rows ?? []).map((d) => d.event_type))).map((ev) => (
                            <option key={ev} value={ev}>{ev}</option>
                          ))}
                        </select>
                        <select
                          aria-label={t("hub.admin.owh.log.all_statuses")}
                          value={log?.success ?? ""}
                          onChange={(e) => void loadLog(wh.id, log?.eventType ?? "", e.target.value)}
                        >
                          <option value="">{t("hub.admin.owh.log.all_statuses")}</option>
                          <option value="true">{t("hub.admin.owh.log.success")}</option>
                          <option value="false">{t("hub.admin.owh.log.failure")}</option>
                        </select>
                      </div>
                      {!log || log.rows.length === 0 ? (
                        <p className="muted">{log?.loading ? t("hub.admin.owh.log.loading") : t("hub.admin.owh.log.empty")}</p>
                      ) : (
                        <table className="members-table">
                          <thead>
                            <tr>
                              <th>{t("hub.admin.owh.log.col.time")}</th>
                              <th>{t("hub.admin.owh.log.col.event")}</th>
                              <th>{t("hub.admin.owh.log.col.attempt")}</th>
                              <th>{t("hub.admin.owh.col.status")}</th>
                              <th>{t("hub.admin.owh.log.col.result")}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {log.rows.map((d) => (
                              <tr key={d.id}>
                                <td>{formatRelative(d.attempted_at)}</td>
                                <td><code>{d.event_type}</code></td>
                                <td>{d.attempt_number}</td>
                                <td>{d.status_code ?? <span className="muted">—</span>}</td>
                                <td>
                                  {d.success ? (
                                    <span className="status-badge status-badge-success">{t("hub.admin.owh.log.success")}</span>
                                  ) : (
                                    <span className="status-badge status-badge-danger" title={d.error_msg ?? undefined}>{t("hub.admin.owh.log.failed")}</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                      {log && log.rows.length > 0 && (
                        <button
                          type="button"
                          className="btn-small"
                          disabled={log.loading}
                          onClick={() => void loadLog(wh.id, log.eventType, log.success, log.rows[log.rows.length - 1]?.id)}
                        >
                          {log.loading ? t("hub.admin.owh.log.loading") : t("hub.admin.owh.log.load_more")}
                        </button>
                      )}
                    </div>
                  )}
                </>
              ) : undefined}
            >
              <button type="button" className="btn-small" aria-expanded={eventsOpen === wh.id} onClick={() => void toggleEvents(wh.id)}>
                {t("hub.admin.links.integrations.events_button")} <ChevronIcon size={10} />
              </button>
              <button type="button" className="btn-small" aria-expanded={logOpen === wh.id} onClick={() => toggleLog(wh.id)}>
                {t("hub.admin.links.integrations.deliveries")}
              </button>
              <SmallMenu
                label={t("hub.admin.links.integrations.more")}
                items={[
                  wh.active
                    ? { label: t("hub.admin.owh.disable"), onSelect: () => void run(async () => { await actions.update(wh.id, { active: false }); await loadWebhooks(); }) }
                    : { label: t("hub.admin.owh.reenable"), onSelect: () => void run(async () => { await actions.enable(wh.id); await loadWebhooks(); }) },
                  { label: t("hub.admin.links.integrations.new_secret"), onSelect: () => void run(async () => setRotated({ id: wh.id, secret: (await actions.rotateSecret(wh.id)).secret })) },
                  { label: t("hub.admin.owh.delete"), danger: true, separated: true, onSelect: () => void handleDelete(wh.id) },
                ]}
              />
            </SettingsListRow>
          );
        })}
        <div className="st-field-row">
          <input type="text" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={t("hub.admin.links.integrations.url")} aria-label={t("hub.admin.links.integrations.url")} />
          <input type="text" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder={t("hub.admin.links.integrations.name")} aria-label={t("hub.admin.links.integrations.name")} />
          <button type="button" className="btn-small" onClick={() => void handleCreate()} disabled={creating || !url.trim()}>
            {t("hub.admin.links.integrations.add")}
          </button>
        </div>
        {createdSecret && (
          <div className="vs-row-extra">
            <SecretReveal
              title={t("hub.admin.owh.secret.created")}
              warning={t("hub.admin.owh.secret.warn_created")}
              secret={createdSecret}
              onDismiss={() => setCreatedSecret(null)}
            />
          </div>
        )}
      </SettingsCard>
      {error && <p className="vs-error" role="alert">{hubErrorText(error)}</p>}
      {disclosures && (
        <p className="lk-note">
          {disclosures.length === 0
            ? t("hub.admin.owh.disclosure_note")
            : t("hub.admin.owh.disclosure_note_quoted", {
                lines: joinList(
                  disclosures.map((d) => t("hub.admin.owh.disclosure_quote", { line: disclosureText(d, t, i18n.language) })),
                  i18n.language,
                ),
              })}
        </p>
      )}
    </div>
  );
}
