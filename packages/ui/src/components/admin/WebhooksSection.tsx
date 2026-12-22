import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatDate, type Channel } from "@wavvon/core";
import type { WebhookInfo, WebhookCreatedResult } from "../../types";
import { useConfirm } from "../ConfirmDialog";
import { SettingsListRow } from "../settings/SettingsListRow";
import { SettingsCard } from "../settings/voice/SettingsCard";
import { resolveHubUrl } from "../../utils/resolveHubUrl";
import { hubErrorText } from "../../utils/hubErrorText";

export interface WebhooksSectionActions {
  loadWebhooks: () => Promise<WebhookInfo[]>;
  createWebhook: (channelId: string, displayName: string, avatarUrl: string | null) => Promise<WebhookCreatedResult>;
  regenerateWebhook: (id: string) => Promise<WebhookCreatedResult>;
  deleteWebhook: (id: string) => Promise<void>;
}

interface Props {
  channels: Channel[];
  actions: WebhooksSectionActions;
  hubUrl: string;
}

function UrlReveal({ warning, url, onDismiss }: { warning: string; url: string; onDismiss: () => void }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  return (
    <div className="secret-reveal">
      <p className="secret-warning">{warning}</p>
      <code className="secret-value">{url}</code>
      <div className="secret-actions">
        <button type="button" className="btn-small" onClick={() => { navigator.clipboard?.writeText(url).catch(() => {}); setCopied(true); }}>
          {copied ? t("webhooks.copied") : t("webhooks.copy_url")}
        </button>
        <button type="button" className="btn-small" onClick={onDismiss}>{t("webhooks.dismiss")}</button>
      </div>
    </div>
  );
}

/** H-Integrazioni, "Webhook in entrata". Everything here happens at once. */
export function WebhooksSection({ channels, actions, hubUrl }: Props) {
  const { t } = useTranslation();
  const { confirm, dialog } = useConfirm();
  const [webhooks, setWebhooks] = useState<WebhookInfo[]>([]);
  const [channelId, setChannelId] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const [regenerated, setRegenerated] = useState<{ id: string; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const textChannels = channels.filter((c) => !c.is_category);

  async function loadWebhooks() {
    try {
      setWebhooks(await actions.loadWebhooks());
    } catch (e) {
      setError(String(e));
    }
  }

  useEffect(() => { void loadWebhooks(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleCreate() {
    if (!channelId || !displayName.trim()) return;
    setCreating(true);
    setError(null);
    setCreated(null);
    try {
      const result = await actions.createWebhook(channelId, displayName.trim(), avatarUrl.trim() || null);
      setCreated(resolveHubUrl(result.webhook_url, hubUrl));
      setChannelId("");
      setDisplayName("");
      setAvatarUrl("");
      await loadWebhooks();
    } catch (e) {
      setError(String(e));
    } finally {
      setCreating(false);
    }
  }

  async function handleRegenerate(id: string) {
    setError(null);
    try {
      const result = await actions.regenerateWebhook(id);
      setRegenerated({ id, url: resolveHubUrl(result.webhook_url, hubUrl) });
      await loadWebhooks();
    } catch (e) {
      setError(String(e));
    }
  }

  async function handleDelete(id: string) {
    if (!(await confirm({ title: t("webhooks.delete_confirm"), confirmLabel: t("webhooks.delete"), danger: true }))) return;
    try {
      await actions.deleteWebhook(id);
      await loadWebhooks();
    } catch (e) {
      setError(String(e));
    }
  }

  const channelName = (wh: WebhookInfo) => wh.channel_name ?? channels.find((c) => c.id === wh.channel_id)?.name ?? wh.channel_id.slice(0, 8);

  return (
    <div className="vs-group">
      {dialog}
      <h2 className="vs-group-title">{t("webhooks.section")}</h2>
      <SettingsCard>
        {webhooks.map((wh) => (
          <SettingsListRow
            key={wh.id}
            title={t("hub.admin.links.integrations.incoming_title", { name: wh.display_name, channel: channelName(wh) })}
            description={t("hub.admin.links.integrations.created", { date: formatDate(wh.created_at, { day: "numeric", month: "short" }) })}
            extra={regenerated?.id === wh.id
              ? <UrlReveal warning={t("webhooks.regen_warning")} url={regenerated.url} onDismiss={() => setRegenerated(null)} />
              : undefined}
          >
            <button type="button" className="btn-small" onClick={() => void handleRegenerate(wh.id)}>
              {t("hub.admin.links.integrations.new_secret")}
            </button>
            <button type="button" className="btn-small danger" onClick={() => void handleDelete(wh.id)}>
              {t("webhooks.delete")}
            </button>
          </SettingsListRow>
        ))}
        <div className="st-field-row">
          <select value={channelId} onChange={(e) => setChannelId(e.target.value)} aria-label={t("webhooks.channel.label")} className="lk-select">
            <option value="">{t("webhooks.channel.label")}</option>
            {textChannels.map((ch) => (
              <option key={ch.id} value={ch.id}>#{ch.name}</option>
            ))}
          </select>
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder={t("hub.admin.links.integrations.name")}
            aria-label={t("hub.admin.links.integrations.name")}
          />
          <input
            type="text"
            value={avatarUrl}
            onChange={(e) => setAvatarUrl(e.target.value)}
            placeholder={t("hub.admin.links.integrations.avatar")}
            aria-label={t("hub.admin.links.integrations.avatar")}
          />
          <button type="button" className="btn-small" onClick={() => void handleCreate()} disabled={creating || !channelId || !displayName.trim()}>
            {t("hub.admin.links.integrations.create")}
          </button>
        </div>
        {created && (
          <div className="vs-row-extra">
            <UrlReveal warning={t("webhooks.secret_warning")} url={created} onDismiss={() => setCreated(null)} />
          </div>
        )}
      </SettingsCard>
      {error && <p className="vs-error" role="alert">{hubErrorText(error)}</p>}
    </div>
  );
}
