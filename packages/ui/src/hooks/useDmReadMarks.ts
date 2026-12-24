import { useCallback, useEffect, useRef } from "react";

interface ReadMarks {
  /** Everything up to here counts as read: when this device first kept marks. */
  since: number;
  /** Per conversation, the time of the newest message read there from someone
   *  else, in seconds. Not our own: the time is set by the sender's hub, and
   *  two hubs' clocks do not compare. */
  read: Record<string, number>;
  /** Per conversation, the newest messages read there: a message may reach a
   *  home hub after one sent later was read, and its time cannot tell. */
  seen?: Record<string, string[]>;
  /** Conversations with something unread: what is older than the newest
   *  message read is not found again by its time at the next launch. */
  unread?: Record<string, true>;
}

const SEEN_KEPT = 100;

interface MessageLike {
  id: string;
  sender: string;
  created_at: number;
}

interface ConversationLike {
  id: string;
  created_at: number;
  last_activity_at?: number | null;
}

export interface DmReadMarksDeps {
  /** The localStorage key of this account's marks. */
  storageKey: string;
  me: string | null;
  conversations: ConversationLike[];
  /** The newest message of a conversation, null when it has none. */
  newestMessage: (conversationId: string) => Promise<MessageLike | null>;
  /** The conversation is on screen. */
  isLooking: (conversationId: string) => boolean;
  setUnreadDms: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
}

/** Read from storage every time, so tabs of one browser share the marks. */
function load(key: string): ReadMarks {
  try {
    const held = JSON.parse(localStorage.getItem(key) ?? "null") as ReadMarks | null;
    if (held) return held;
  } catch {
    // unreadable: start over from now
  }
  const fresh = { since: Math.floor(Date.now() / 1000), read: {} };
  save(key, fresh);
  return fresh;
}

function save(key: string, marks: ReadMarks): void {
  try {
    localStorage.setItem(key, JSON.stringify(marks));
  } catch {
    // storage full: unread DMs start over at the next launch
  }
}

/**
 * Up to where each DM conversation was read on this device. A message that
 * came while the app was closed shows as unread, and a copy that a home hub
 * gets late, of a message already read, does not.
 */
export function useDmReadMarks({ storageKey, me, conversations, newestMessage, isLooking, setUnreadDms }: DmReadMarksDeps) {
  useEffect(() => { load(storageKey); }, [storageKey]);

  const deps = useRef({ newestMessage, isLooking });
  deps.current = { newestMessage, isLooking };

  const markUnread = useCallback((id: string) => {
    const marks = load(storageKey);
    if (!marks.unread?.[id]) save(storageKey, { ...marks, unread: { ...marks.unread, [id]: true } });
    setUnreadDms((prev) => (prev[id] ? prev : { ...prev, [id]: true }));
  }, [storageKey, setUnreadDms]);

  /** A message from someone else just came: unread, unless it is on screen or
   *  a late copy of one read. Only a hub before 0.13 sends no `messageId`,
   *  and there the time decides. */
  const received = useCallback((id: string, at: number, messageId?: string) => {
    if (deps.current.isLooking(id)) return;
    const marks = load(storageKey);
    const seen = messageId ? marks.seen?.[id] : undefined;
    if (seen ? seen.includes(messageId!) : at <= (marks.read[id] ?? 0)) return;
    markUnread(id);
  }, [storageKey, markUnread]);

  /** The conversation was opened, or is on screen with `messages`. */
  const markRead = useCallback((id: string, messages: MessageLike[] = []) => {
    const marks = load(storageKey);
    const theirs = messages.filter((m) => m.sender !== me);
    const at = Math.max(marks.read[id] ?? 0, ...theirs.map((m) => m.created_at));
    const { [id]: _was, ...unread } = marks.unread ?? {};
    const before = marks.seen?.[id] ?? [];
    const fresh = theirs.map((m) => m.id).filter((m) => !before.includes(m));
    save(storageKey, {
      ...marks,
      unread,
      ...(theirs.length ? { read: { ...marks.read, [id]: at }, seen: { ...marks.seen, [id]: [...before, ...fresh].slice(-SEEN_KEPT) } } : {}),
    });
    setUnreadDms((prev) => {
      if (!prev[id]) return prev;
      const { [id]: _, ...rest } = prev;
      return rest;
    });
  }, [storageKey, me, setUnreadDms]);

  // The list says when something last happened, not who wrote it: only a
  // conversation that moved past its mark is asked for its newest message.
  const asked = useRef<Record<string, number>>({});
  useEffect(() => { asked.current = {}; }, [storageKey]);
  useEffect(() => {
    if (!me) return;
    const marks = load(storageKey);
    const seen = (id: string, at: number) => at <= Math.max(marks.read[id] ?? 0, marks.since);
    for (const c of conversations) {
      if (marks.unread?.[c.id] && !deps.current.isLooking(c.id)) markUnread(c.id);
      const at = c.last_activity_at ?? c.created_at;
      if (asked.current[c.id] === at || seen(c.id, at)) continue;
      asked.current[c.id] = at;
      deps.current.newestMessage(c.id).then((m) => {
        if (!m || m.sender === me || m.created_at <= marks.since) return;
        received(c.id, m.created_at, m.id);
      }).catch(() => { delete asked.current[c.id]; });
    }
  }, [conversations, me, storageKey, received, markUnread]);

  return { received, markRead };
}
