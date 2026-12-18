import type { Channel } from "@wavvon/core";
import type { EventSubscription } from "../../types";
import { useTranslation } from "react-i18next";

/** Exactly the types the hub accepts (Wavvon-server `STAFF_EVENT_TYPES` plus
 *  `MEMBER_EVENT_TYPES`); it refuses a subscription save naming any other. */
export const WEBHOOK_EVENT_TYPES = [
  "member.joined",
  "member.left",
  "member.kicked",
  "member.banned",
  "member.unbanned",
  "voice.joined",
  "voice.left",
  "voice.kicked",
  "message.created",
  "message.mention",
  "message.deleted_by_moderator",
  "message.deleted_by_visitor",
  "forum.post_deleted_by_visitor",
  "forum.reply_deleted_by_visitor",
  "channel.created",
  "channel.deleted",
  "channel.permission_overwrite.set",
  "channel.permission_overwrite.cleared",
  "role.assigned",
  "role.unassigned",
  "role.appearance_updated",
  "role_category.created",
  "role_category.updated",
  "role_category.deleted",
  "invite.created",
  "hub.updated",
  "hub.lockdown",
  "raid.suspected",
  "soundboard.clip_uploaded",
  "soundboard.clip_updated",
  "soundboard.clip_deleted",
] as const;

export function isWebhookEventType(event: string): boolean {
  return (WEBHOOK_EVENT_TYPES as readonly string[]).includes(event);
}

// message.* events (except message.mention, which is already targeted)
// require an explicit channel list — same privacy gate the hub enforces at
// subscription-save time (docs/docs/outgoing-webhooks.md §2, bots.md §8).
function requiresChannels(event: string): boolean {
  return event.startsWith("message.") && event !== "message.mention";
}

export interface EventSubscriptionEditorProps {
  channels: Channel[];
  value: EventSubscription[];
  onChange: (subscriptions: EventSubscription[]) => void;
}

export function eventSubscriptionsAreValid(subscriptions: EventSubscription[]): boolean {
  return subscriptions.every((s) => !requiresChannels(s.event) || (s.channels && s.channels.length > 0));
}

export function EventSubscriptionEditor({ channels, value, onChange }: EventSubscriptionEditorProps) {
  const { t, i18n } = useTranslation();
  const textChannels = channels.filter((c) => !c.is_category);
  const byEvent = new Map(value.map((s) => [s.event, s]));

  function toggleEvent(event: string, checked: boolean) {
    if (checked) {
      onChange([...value, { event, channels: requiresChannels(event) ? [] : undefined }]);
    } else {
      onChange(value.filter((s) => s.event !== event));
    }
  }

  function toggleChannel(event: string, channelId: string) {
    const current = byEvent.get(event);
    if (!current) return;
    const set = new Set(current.channels ?? []);
    if (set.has(channelId)) set.delete(channelId); else set.add(channelId);
    onChange(value.map((s) => (s.event === event ? { ...s, channels: Array.from(set) } : s)));
  }

  return (
    <div className="event-subscription-editor">
      {WEBHOOK_EVENT_TYPES.map((event) => {
        const sub = byEvent.get(event);
        const enabled = sub !== undefined;
        const needsChannels = requiresChannels(event);
        const invalid = enabled && needsChannels && (!sub.channels || sub.channels.length === 0);
        return (
          <div key={event} className="event-subscription-row">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => toggleEvent(event, e.target.checked)}
              />
              <code>{event}</code>
              {i18n.exists(`events.subscription.desc.${event}`) && (
                <span className="muted">{t(`events.subscription.desc.${event}`)}</span>
              )}
            </label>
            {enabled && needsChannels && (
              <div className="event-subscription-channels">
                {textChannels.length === 0 ? (
                  <span className="muted">{t("events.subscription.no_channels")}</span>
                ) : (
                  textChannels.map((ch) => (
                    <label key={ch.id} className="checkbox-label">
                      <input
                        type="checkbox"
                        checked={(sub.channels ?? []).includes(ch.id)}
                        onChange={() => toggleChannel(event, ch.id)}
                      />
                      #{ch.name}
                    </label>
                  ))
                )}
                {invalid && (
                  <p className="muted" style={{ color: "var(--danger)" }}>
                    {t("events.subscription.pick_one")}
                  </p>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
