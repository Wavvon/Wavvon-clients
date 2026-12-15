import { hubFetch, hubFetchWithToken } from "../http";
import { activeSession, allSessions, getSession } from "../session";
import type { Message } from "@shared/types";
import type { HubNotification } from "@wavvon/ui";

export async function getMessages(
  channel_id: string,
  before?: string,
  limit = 50,
): Promise<Message[]> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (before) params.set("cursor", before);
  const res = await hubFetch(`/channels/${channel_id}/messages?${params}`);
  const msgs = await res.json() as Message[];
  return [...msgs].reverse();
}

export async function sendMessage(
  channel_id: string,
  content: string,
  attachment_ids?: string[],
  reply_to?: string,
  sticker_id?: string,
): Promise<Message | null> {
  const res = await hubFetch(`/channels/${channel_id}/messages`, {
    method: "POST",
    body: JSON.stringify({ content, attachment_ids, reply_to, sticker_id }),
  });
  // 201 carries the stored message, so the caller can render it without
  // waiting for the socket to echo it back. A 200 is the slash-command
  // path, whose ephemeral reply is delivered over the socket instead.
  return res.status === 201 ? (await res.json()) as Message : null;
}

export async function editMessage(
  channel_id: string,
  message_id: string,
  content: string,
): Promise<void> {
  await hubFetch(`/channels/${channel_id}/messages/${message_id}`, {
    method: "PATCH",
    body: JSON.stringify({ content }),
  });
}

export async function deleteMessage(
  channel_id: string,
  message_id: string,
): Promise<void> {
  await hubFetch(`/channels/${channel_id}/messages/${message_id}`, {
    method: "DELETE",
  });
}

export async function addReaction(
  channel_id: string,
  message_id: string,
  emoji: string,
): Promise<void> {
  await hubFetch(
    `/channels/${channel_id}/messages/${message_id}/reactions`,
    { method: "POST", body: JSON.stringify({ emoji }) },
  );
}

export async function removeReaction(
  channel_id: string,
  message_id: string,
  emoji: string,
): Promise<void> {
  await hubFetch(
    `/channels/${channel_id}/messages/${message_id}/reactions/${encodeURIComponent(emoji)}`,
    { method: "DELETE" },
  );
}

export async function searchMessages(
  channel_id: string,
  query: string,
  limit = 20,
): Promise<Message[]> {
  const params = new URLSearchParams({ q: query, limit: String(limit) });
  const res = await hubFetch(`/channels/${channel_id}/messages?${params}`);
  return res.json() as Promise<Message[]>;
}

// Live-event subscription is a WebSocket frame, not an HTTP endpoint: the
// hub auto-subscribes each connection to channels readable at connect time,
// so channels created later deliver no chat events until subscribed.
export async function subscribeChannel(channel_id: string): Promise<void> {
  activeSession().ws?.subscribeChannel(channel_id);
}

export async function unsubscribeChannel(channel_id: string): Promise<void> {
  activeSession().ws?.unsubscribeChannel(channel_id);
}

export interface UnreadCount {
  channel_id: string;
  unread_count: number;
  /** Present on hubs with `notifications.inbox`. */
  mention_count?: number;
  /** False for a channel the member hid (`channels.browse`). */
  shown?: boolean;
}

export async function getUnreadCounts(): Promise<UnreadCount[]> {
  const r = await hubFetch("/channels/unread");
  return r.json() as Promise<UnreadCount[]>;
}

/** The member's own choice for a channel (`channels.browse`); null goes back
 *  to what the hub shows on arrival. */
export async function setChannelVisibility(channelId: string, shown: boolean | null): Promise<void> {
  const path = `/channels/${encodeURIComponent(channelId)}/visibility`;
  if (shown === null) await hubFetch(path, { method: "DELETE" });
  else await hubFetch(path, { method: "PUT", body: JSON.stringify({ shown }) });
}

/** Fetch on a hub that need not be the active one. */
async function fetchOn(hubId: string, path: string, init?: RequestInit): Promise<Response> {
  const s = getSession(hubId);
  if (!s) throw new Error(`No session for hub ${hubId}`);
  return hubFetchWithToken(s.hub_url, s.token, path, init);
}

/** The same, from a hub that need not be the active one. */
export async function getUnreadCountsFor(hubId: string): Promise<UnreadCount[]> {
  const r = await fetchOn(hubId, "/channels/unread");
  return r.json() as Promise<UnreadCount[]>;
}

/** One hub's mentions and replies for Activity (`notifications.inbox`). */
export async function listNotificationsFor(hubId: string): Promise<HubNotification[]> {
  const r = await fetchOn(hubId, "/notifications?limit=100");
  return r.json() as Promise<HubNotification[]>;
}

/** Marks a channel read on a hub that need not be the active one. */
export async function markChannelReadOn(hubId: string, channelId: string): Promise<void> {
  await fetchOn(hubId, `/channels/${channelId}/read`, { method: "POST" });
}

/** Marks a channel read, or with `message_id` unread from that message.
 * Answers the marker the hub held before the call (unix ms, 0 = never read),
 * or null from a hub that predates returning it. */
export async function markChannelRead(channel_id: string, message_id?: string): Promise<number | null> {
  const r = await hubFetch(`/channels/${channel_id}/read`, {
    method: "POST",
    ...(message_id ? { body: JSON.stringify({ message_id }) } : {}),
  });
  if (r.status !== 200) return null;
  const body = (await r.json()) as { previous_last_read_at?: number };
  return body.previous_last_read_at ?? null;
}

export function sendTypingEvent(channel_id: string, typing: boolean): void {
  const s = activeSession();
  s.ws?.send({ type: "typing", channel_id, typing });
}

export function sendDmTypingEvent(conversation_id: string, typing: boolean): void {
  const s = activeSession();
  s.ws?.send({ type: "dm_typing", conversation_id, typing });
}

/** Set own presence status on every connected hub — presence is global,
 * not per-hub. "online" clears; "away"/"dnd"/"invisible" set it ("invisible"
 * shows offline to others). `custom` is the free-text status shown under
 * the name while online. Each hub
 * persists presence across reconnects; sendSetStatusTo covers hubs that
 * (re)connect later. */
type PresenceWire = "online" | "away" | "dnd" | "invisible";
export function sendSetStatus(status: PresenceWire, custom?: string | null): void {
  for (const s of allSessions()) {
    s.ws?.send({ type: "set_status", status, custom: custom ?? null });
  }
}

/** Re-apply the device's presence to a single hub on (re)connect. */
export function sendSetStatusTo(hubId: string, status: PresenceWire, custom?: string | null): void {
  getSession(hubId)?.ws?.send({ type: "set_status", status, custom: custom ?? null });
}

export async function getAllianceChannelMessages(
  allianceId: string,
  channelId: string,
  before?: string,
): Promise<Message[]> {
  const params = new URLSearchParams({ limit: "50" });
  if (before) params.set("cursor", before);
  const r = await hubFetch(`/alliances/${allianceId}/channels/${channelId}/messages?${params}`);
  const msgs = await r.json() as Message[];
  return [...msgs].reverse();
}

export async function sendAllianceChannelMessage(
  allianceId: string,
  channelId: string,
  content: string,
): Promise<void> {
  await hubFetch(`/alliances/${allianceId}/channels/${channelId}/messages`, {
    method: "POST",
    body: JSON.stringify({ content }),
  });
}
