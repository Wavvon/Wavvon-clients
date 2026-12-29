import type { NotifyMode } from "../types";

export type UnreadMap = Record<string, Record<string, boolean>>;

// The map transitions behind useUnreadCounts, pulled out so they can be tested
// without a renderer (packages/ui has no jsdom, by convention).
//
// Every one of these returns `prev` unchanged when nothing actually changes,
// and that identity is load-bearing twice over: React skips the re-render, and
// the desktop persistence effect — which fires on a new object — skips a write
// to disk. A version that always built a fresh object would still be correct
// on screen and would quietly save on every incoming message.

export function bumpChannelUnread(prev: UnreadMap, hubId: string, channelId: string): UnreadMap {
  const hubMap = prev[hubId] ?? {};
  if (hubMap[channelId]) return prev;
  return { ...prev, [hubId]: { ...hubMap, [channelId]: true } };
}

export function clearChannelUnread(prev: UnreadMap, hubId: string, channelId: string): UnreadMap {
  const hubMap = prev[hubId];
  if (!hubMap?.[channelId]) return prev;
  const { [channelId]: _removed, ...rest } = hubMap;
  return { ...prev, [hubId]: rest };
}

export function clearHubChannelUnread(prev: UnreadMap, hubId: string): UnreadMap {
  const hubMap = prev[hubId];
  if (!hubMap || Object.keys(hubMap).length === 0) return prev;
  return { ...prev, [hubId]: {} };
}

/// Replace one hub's unread set from the server's per-channel counts. A count
/// of zero is a read channel, not an absent one, so it must not become a key.
export function seedHubUnread(
  prev: UnreadMap,
  hubId: string,
  counts: { channel_id: string; unread_count: number }[],
): UnreadMap {
  const map: Record<string, boolean> = {};
  for (const c of counts) {
    if (c.unread_count > 0) map[c.channel_id] = true;
  }
  return { ...prev, [hubId]: map };
}

/** Mentions and replies addressed to the member, per hub and channel. Absent
 *  means none: a zero is never stored, so a hub's sum is its keys' sum. */
export type MentionMap = Record<string, Record<string, number>>;

export function bumpChannelMention(prev: MentionMap, hubId: string, channelId: string): MentionMap {
  const hubMap = prev[hubId] ?? {};
  return { ...prev, [hubId]: { ...hubMap, [channelId]: (hubMap[channelId] ?? 0) + 1 } };
}

export function clearChannelMention(prev: MentionMap, hubId: string, channelId: string): MentionMap {
  const hubMap = prev[hubId];
  if (!hubMap?.[channelId]) return prev;
  const { [channelId]: _removed, ...rest } = hubMap;
  return { ...prev, [hubId]: rest };
}

export function clearHubMention(prev: MentionMap, hubId: string): MentionMap {
  const hubMap = prev[hubId];
  if (!hubMap || Object.keys(hubMap).length === 0) return prev;
  return { ...prev, [hubId]: {} };
}

/** Replace one hub's mention counts from `mention_count`, but only when the hub
 *  sends it (`notifications.inbox`): an older hub's answer says nothing about
 *  mentions, so the counts gathered live from its socket are kept. */
export function seedHubMentions(
  prev: MentionMap,
  hubId: string,
  counts: { channel_id: string; mention_count?: number }[],
): MentionMap {
  if (!counts.some((c) => typeof c.mention_count === "number")) return prev;
  const map: Record<string, number> = {};
  for (const c of counts) {
    if ((c.mention_count ?? 0) > 0) map[c.channel_id] = c.mention_count!;
  }
  return { ...prev, [hubId]: map };
}

export function mentionCountsByHub(map: MentionMap): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [hub, m] of Object.entries(map)) {
    out[hub] = Object.values(m).reduce((n, v) => n + v, 0);
  }
  return out;
}

/** Channels a member hid (channel-browse.md), per hub, as the hub reports
 *  them. A hidden channel keeps its unread mark for Browse channels but adds
 *  nothing to the hub's count. */
export type HiddenMap = Record<string, Record<string, true>>;

/** Replace one hub's hidden set from `GET /channels/unread`, but only when the
 *  hub says (`channels.browse`): an older hub hides nothing. */
export function seedHubHidden(
  prev: HiddenMap,
  hubId: string,
  counts: { channel_id: string; shown?: boolean }[],
): HiddenMap {
  if (!counts.some((c) => typeof c.shown === "boolean")) return prev;
  const map: Record<string, true> = {};
  for (const c of counts) {
    if (c.shown === false) map[c.channel_id] = true;
  }
  return { ...prev, [hubId]: map };
}

export function setChannelHidden(
  prev: HiddenMap,
  hubId: string,
  channelId: string,
  hidden: boolean,
): HiddenMap {
  const hubMap = prev[hubId] ?? {};
  if (!!hubMap[channelId] === hidden) return prev;
  if (hidden) return { ...prev, [hubId]: { ...hubMap, [channelId]: true } };
  const { [channelId]: _removed, ...rest } = hubMap;
  return { ...prev, [hubId]: rest };
}

export function unreadCountsByHub(map: UnreadMap, hidden: HiddenMap = {}): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [hub, m] of Object.entries(map)) {
    const off = hidden[hub] ?? {};
    out[hub] = Object.keys(m).filter((id) => !off[id]).length;
  }
  return out;
}

/** Unread channels over every hub; one that two allied hubs share is one. */
export function totalUnread(map: UnreadMap, hidden: HiddenMap = {}): number {
  const ids = Object.entries(map).flatMap(([hub, m]) => Object.keys(m).filter((id) => !hidden[hub]?.[id]));
  return new Set(ids).size;
}

export function unreadDocumentTitle(total: number): string {
  return total > 0 ? `(${total > 99 ? "99+" : total}) Wavvon` : "Wavvon";
}

/** Where the new-messages divider goes: the first message after the reader's
 *  marker that someone else wrote. A marker of 0 (never read) or null (a hub
 *  too old to say) draws none — a whole history is not "new". */
export function firstUnreadId(
  messages: { id: string; sender: string; created_at: number }[],
  marker: number | null,
  me: string | null,
): string | null {
  if (!marker) return null;
  return messages.find((m) => m.created_at > marker && m.sender !== me)?.id ?? null;
}

/** A hub's counts as the notify levels let them show, like the live marks:
 *  a silent channel owes nothing, a mentions-only one just its mentions. */
export function countsToShow<T extends { channel_id: string; unread_count: number; mention_count?: number }>(
  counts: T[],
  modeOf: (channelId: string) => NotifyMode,
): T[] {
  return counts.map((c) => {
    const mode = modeOf(c.channel_id);
    if (mode === "all") return c;
    const mentions = mode === "mentions" ? (c.mention_count ?? 0) : 0;
    return { ...c, unread_count: mentions, mention_count: mentions };
  });
}
