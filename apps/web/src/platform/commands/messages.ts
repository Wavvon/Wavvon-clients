import type { components } from "@wavvon/sdk";
import { hubCall, hubCallWithToken } from "../http";
import { activeSession, allSessions, getSession } from "../session";
import type { Message } from "@shared/types";
import type { GlobalSearchResult, HubNotification } from "@wavvon/ui";

export async function getMessages(
  channel_id: string,
  before?: string,
  limit = 50,
): Promise<Message[]> {
  const msgs = (await hubCall((rest) =>
    rest.GET("/channels/{channel_id}/messages", {
      params: { path: { channel_id }, query: { limit, cursor: before || undefined } },
    }),
  )) as unknown as Message[];
  return [...msgs].reverse();
}

/** Replies of one thread, oldest first. */
export async function getThreadReplies(channel_id: string, message_id: string): Promise<Message[]> {
  return (await hubCall((rest) =>
    rest.GET("/channels/{channel_id}/messages", {
      params: { path: { channel_id }, query: { thread_root: message_id } },
    }),
  )) as unknown as Message[];
}

/** The hub-wide search behind the search bar. */
export async function searchHub(query: string): Promise<GlobalSearchResult[]> {
  return (await hubCall((rest) =>
    rest.GET("/search", { params: { query: { q: query } } }),
  )) as unknown as GlobalSearchResult[];
}

export async function sendMessage(
  id: string,
  channel_id: string,
  content: string,
  attachment_ids?: string[],
  reply_to?: string,
  sticker_id?: string,
): Promise<Message | null> {
  let status = 0;
  const msg = await hubCall(async (rest) => {
    const r = await rest.POST("/channels/{channel_id}/messages", {
      params: { path: { channel_id } },
      body: { id, content, attachment_ids, reply_to, sticker_id },
    });
    status = r.response.status;
    return r;
  });
  // 201 carries the stored message, so the caller can render it without
  // waiting for the socket to echo it back. A 200 is the slash-command
  // path, whose ephemeral reply is delivered over the socket instead.
  return status === 201 ? (msg as unknown as Message) : null;
}

export async function editMessage(
  channel_id: string,
  message_id: string,
  content: string,
): Promise<void> {
  await hubCall((rest) =>
    rest.PATCH("/channels/{channel_id}/messages/{message_id}", {
      params: { path: { channel_id, message_id } },
      body: { content },
    }),
  );
}

export async function deleteMessage(
  channel_id: string,
  message_id: string,
): Promise<void> {
  await hubCall((rest) =>
    rest.DELETE("/channels/{channel_id}/messages/{message_id}", {
      params: { path: { channel_id, message_id } },
    }),
  );
}

export async function addReaction(
  channel_id: string,
  message_id: string,
  emoji: string,
): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/channels/{channel_id}/messages/{message_id}/reactions", {
      params: { path: { channel_id, message_id } },
      body: { emoji },
    }),
  );
}

export async function removeReaction(
  channel_id: string,
  message_id: string,
  emoji: string,
): Promise<void> {
  await hubCall((rest) =>
    rest.DELETE("/channels/{channel_id}/messages/{message_id}/reactions/{emoji}", {
      params: { path: { channel_id, message_id, emoji } },
    }),
  );
}

export async function searchMessages(
  channel_id: string,
  query: string,
  limit = 20,
): Promise<Message[]> {
  return (await hubCall((rest) =>
    rest.GET("/channels/{channel_id}/messages", {
      params: { path: { channel_id }, query: { q: query, limit } },
    }),
  )) as unknown as Message[];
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

export type UnreadCount = components["schemas"]["UnreadCount"];

export async function getUnreadCounts(): Promise<UnreadCount[]> {
  return (await hubCall((rest) => rest.GET("/channels/unread"))) as UnreadCount[];
}

/** The member's own choice for a channel (`channels.browse`); null goes back
 *  to what the hub shows on arrival. */
export async function setChannelVisibility(channelId: string, shown: boolean | null): Promise<void> {
  const params = { path: { channel_id: channelId } };
  if (shown === null) await hubCall((rest) => rest.DELETE("/channels/{channel_id}/visibility", { params }));
  else await hubCall((rest) => rest.PUT("/channels/{channel_id}/visibility", { params, body: { shown } }));
}

/** A call on a hub that need not be the active one. */
async function callOn<T>(
  hubId: string,
  run: Parameters<typeof hubCallWithToken<T>>[2],
): Promise<T> {
  const s = getSession(hubId);
  if (!s) throw new Error(`No session for hub ${hubId}`);
  return hubCallWithToken(s.hub_url, s.token, run);
}

/** The same, from a hub that need not be the active one. */
export async function getUnreadCountsFor(hubId: string): Promise<UnreadCount[]> {
  return (await callOn(hubId, (rest) => rest.GET("/channels/unread"))) as UnreadCount[];
}

/** One hub's mentions and replies for Activity (`notifications.inbox`). */
export async function listNotificationsFor(hubId: string): Promise<HubNotification[]> {
  return (await callOn(hubId, (rest) =>
    rest.GET("/notifications", { params: { query: { limit: 100 } } }),
  )) as unknown as HubNotification[];
}

/** Marks a channel read on a hub that need not be the active one. */
export async function markChannelReadOn(hubId: string, channelId: string): Promise<void> {
  await callOn(hubId, (rest) =>
    rest.POST("/channels/{channel_id}/read", { params: { path: { channel_id: channelId } } }),
  );
}

/** Marks a channel read, or with `message_id` unread from that message.
 * Answers the marker the hub held before the call (unix ms, 0 = never read),
 * or null from a hub that predates returning it. */
export async function markChannelRead(channel_id: string, message_id?: string): Promise<number | null> {
  let status = 0;
  const body = await hubCall(async (rest) => {
    const r = await rest.POST("/channels/{channel_id}/read", {
      params: { path: { channel_id } },
      ...(message_id ? { body: { message_id } } : {}),
    });
    status = r.response.status;
    return r;
  });
  if (status !== 200) return null;
  return (body as { previous_last_read_at?: number } | undefined)?.previous_last_read_at ?? null;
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
  const msgs = (await hubCall((rest) =>
    rest.GET("/alliances/{alliance_id}/channels/{channel_id}/messages", {
      params: {
        path: { alliance_id: allianceId, channel_id: channelId },
        query: { limit: 50, cursor: before || undefined },
      },
    }),
  )) as unknown as Message[];
  return [...msgs].reverse();
}

export async function sendAllianceChannelMessage(
  id: string,
  allianceId: string,
  channelId: string,
  content: string,
  attachmentIds?: string[],
  stickerId?: string,
): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/alliances/{alliance_id}/channels/{channel_id}/messages", {
      params: { path: { alliance_id: allianceId, channel_id: channelId } },
      body: {
        id,
        content,
        ...(attachmentIds?.length ? { attachment_ids: attachmentIds } : {}),
        ...(stickerId ? { sticker_id: stickerId } : {}),
      },
    }),
  );
}

/** Has the hub that owns a shared channel hold a sticker (`alliance.stickers`). */
export async function ensureAllianceSticker(
  allianceId: string,
  channelId: string,
  sticker: { sha256: string; origin_hub_url: string; name: string },
): Promise<{ id: string }> {
  return (await hubCall((rest) =>
    rest.POST("/alliances/{alliance_id}/channels/{channel_id}/stickers", {
      params: { path: { alliance_id: allianceId, channel_id: channelId } },
      body: { sha256: sticker.sha256, origin_hub_url: sticker.origin_hub_url, name: sticker.name },
    }),
  )) as { id: string };
}
