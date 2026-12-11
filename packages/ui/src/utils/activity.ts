// The Activity panel's model: notifications from every hub plus this
// session's whispers, newest first. Pure, so it is tested without a renderer.

export type ActivityKind = "mention" | "reply" | "role" | "everyone" | "whisper";

/** One row of `GET /notifications` (capability `notifications.inbox`). */
export interface HubNotification {
  id: string;
  kind: string;
  channel_id: string;
  channel_name: string;
  message_id: string;
  sender: string;
  sender_name?: string | null;
  excerpt: string;
  reply_excerpt?: string | null;
  role_name?: string | null;
  created_at: number;
  read: boolean;
}

export interface ActivityItem {
  key: string;
  hubId: string;
  hubName: string;
  hubIcon?: string | null;
  /** The folder the hub is filed in, shown before its name. */
  folderName?: string;
  channelId?: string;
  channelName?: string;
  messageId?: string;
  sender: string;
  senderName: string;
  kind: ActivityKind;
  roleName?: string | null;
  excerpt?: string;
  replyExcerpt?: string | null;
  /** Unix milliseconds. */
  at: number;
  read: boolean;
  /** A whisper still going on. */
  live?: boolean;
}

export interface ActivityFailure {
  hubId: string;
  hubName: string;
  hubIcon?: string | null;
}

export type ActivityFilter = "all" | "mentions" | "replies";

const KINDS: ActivityKind[] = ["mention", "reply", "role", "everyone"];

export function fromHubNotification(
  n: HubNotification,
  hub: { hubId: string; hubName: string; hubIcon?: string | null; folderName?: string },
): ActivityItem {
  // An unknown kind from a newer hub is still something addressed to you.
  const kind = (KINDS as string[]).includes(n.kind) ? (n.kind as ActivityKind) : "mention";
  return {
    key: `${hub.hubId}:${n.id}`,
    ...hub,
    channelId: n.channel_id,
    channelName: n.channel_name,
    messageId: n.message_id,
    sender: n.sender,
    senderName: n.sender_name || n.sender.slice(0, 8),
    kind,
    roleName: n.role_name ?? null,
    excerpt: n.excerpt,
    replyExcerpt: n.reply_excerpt ?? null,
    at: n.created_at,
    read: n.read,
  };
}

/** Whispers have no read state and belong to no filter but "all": they are
 *  shown whether or not "unread only" is ticked. */
export function filterActivity(items: ActivityItem[], filter: ActivityFilter, unreadOnly: boolean): ActivityItem[] {
  return items
    .filter((i) => {
      if (i.kind === "whisper") return filter === "all";
      if (filter === "mentions" && i.kind === "reply") return false;
      if (filter === "replies" && i.kind !== "reply") return false;
      return !unreadOnly || !i.read;
    })
    .sort((a, b) => b.at - a.at);
}

/** Every hub's list into one: a hub's fresh answer replaces its old rows. */
export function mergeHubActivity(prev: ActivityItem[], hubId: string, rows: ActivityItem[]): ActivityItem[] {
  return [...prev.filter((i) => i.hubId !== hubId || i.kind === "whisper"), ...rows];
}

/** After "mark all read": every notification read, whispers untouched. */
export function markAllActivityRead(items: ActivityItem[]): ActivityItem[] {
  return items.map((i) => (i.kind === "whisper" || i.read ? i : { ...i, read: true }));
}

/** The channels to mark read, per hub, so the hubs agree with the panel. */
export function unreadChannelsByHub(items: ActivityItem[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const i of items) {
    if (i.kind === "whisper" || i.read || !i.channelId) continue;
    const list = (out[i.hubId] ??= []);
    if (!list.includes(i.channelId)) list.push(i.channelId);
  }
  return out;
}

/** This session's inbound whispers as Activity rows, made by the client from
 *  voice events: the hub keeps no record of them. */
export function whisperActivity(
  log: { pubkey: string; startedAt: number; live: boolean }[],
  hub: { hubId: string; hubName: string; hubIcon?: string | null } | null,
  nameOf: (pubkey: string) => string,
): ActivityItem[] {
  if (!hub) return [];
  return log.map((e) => ({
    key: `whisper:${e.pubkey}:${e.startedAt}`,
    ...hub,
    sender: e.pubkey,
    senderName: nameOf(e.pubkey),
    kind: "whisper" as const,
    at: e.startedAt,
    read: true,
    live: e.live,
  }));
}

/** What arrived while the client was closed: unread notifications newer than
 *  the last run, across every hub that answered. */
export interface AwaySummary {
  mentions: number;
  replies: number;
  hubs: number;
}

/** Counts the unread rows created after `since` (ms). Role and `@everyone`
 *  mentions count as mentions. Null when nothing arrived. */
export function awaySummary(rowsByHub: HubNotification[][], since: number): AwaySummary | null {
  let mentions = 0;
  let replies = 0;
  let hubs = 0;
  for (const rows of rowsByHub) {
    const fresh = rows.filter((r) => !r.read && r.created_at > since);
    if (fresh.length === 0) continue;
    hubs += 1;
    for (const r of fresh) {
      if (r.kind === "reply") replies += 1;
      else mentions += 1;
    }
  }
  return hubs === 0 ? null : { mentions, replies, hubs };
}

/** When this client started (ms): a message older than this arrived while it
 *  was closed. */
export const SESSION_STARTED_AT = Date.now();
