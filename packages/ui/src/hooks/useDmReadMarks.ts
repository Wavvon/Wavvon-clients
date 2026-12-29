import { useCallback, useEffect, useRef } from "react";

interface ReadMarks {
  /** Everything up to here counts as read: when this device first kept marks. */
  since: number;
  /** Per conversation, the time of the newest message read there from someone
   *  else, in seconds. Not our own: the time is set by the sender's hub, and
   *  two hubs' clocks do not compare. */
  read: Record<string, number>;
  /** Per conversation, the newest messages shown there, our own included: a
   *  message may reach a home hub after one sent later was read, and its time
   *  cannot tell. */
  seen?: Record<string, string[]>;
  /** Conversations with something unread: what is older than the newest
   *  message read is not found again by its time at the next launch. */
  unread?: Record<string, true>;
  /** Our undelivered messages already shown. */
  failed?: string[];
}

const SEEN_KEPT = 200;

/** How long after a conversation last moved an older message may still come,
 *  in seconds: a hub gives up a delivery after a day and a half. */
const LATE_FOR = 3 * 24 * 3600;

interface MessageLike {
  id: string;
  sender: string;
  created_at: number;
  /** No home hub of the other person took it. */
  delivery_failed?: boolean;
  /** The notice an app sends by itself about messages it could not open. */
  unopened?: string[];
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
  /** The newest messages of a conversation, oldest first. */
  newestMessages: (conversationId: string) => Promise<MessageLike[]>;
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
export function useDmReadMarks({ storageKey, me, conversations, newestMessages, isLooking, setUnreadDms }: DmReadMarksDeps) {
  useEffect(() => { load(storageKey); }, [storageKey]);

  // Read in another tab, which shares the marks: read here too.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== storageKey) return;
      const { unread = {} } = load(storageKey);
      setUnreadDms((prev) => {
        const left = Object.entries(prev).filter(([id]) => unread[id]);
        return left.length === Object.keys(prev).length ? prev : Object.fromEntries(left);
      });
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [storageKey, setUnreadDms]);

  const deps = useRef({ newestMessages, isLooking });
  deps.current = { newestMessages, isLooking };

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

  /** A message of ours was not delivered: the conversation stays marked until
   *  it is opened, since the notice itself is easy to miss. */
  const undelivered = useCallback((id: string) => {
    if (!deps.current.isLooking(id)) markUnread(id);
  }, [markUnread]);

  /** The conversation was opened, or is on screen with `messages`. */
  const markRead = useCallback((id: string, messages: MessageLike[] = []) => {
    const marks = load(storageKey);
    const theirs = messages.filter((m) => m.sender !== me);
    const at = Math.max(marks.read[id] ?? 0, ...theirs.map((m) => m.created_at));
    const { [id]: _was, ...unread } = marks.unread ?? {};
    const before = marks.seen?.[id] ?? [];
    const fresh = messages.map((m) => m.id).filter((m) => !before.includes(m));
    const failed = messages.filter((m) => m.delivery_failed && !marks.failed?.includes(m.id)).map((m) => m.id);
    save(storageKey, {
      ...marks,
      unread,
      ...(failed.length ? { failed: [...(marks.failed ?? []), ...failed].slice(-SEEN_KEPT) } : {}),
      ...(messages.length ? { read: { ...marks.read, [id]: at }, seen: { ...marks.seen, [id]: [...before, ...fresh].slice(-SEEN_KEPT) } } : {}),
    });
    setUnreadDms((prev) => {
      if (!prev[id]) return prev;
      const { [id]: _, ...rest } = prev;
      return rest;
    });
  }, [storageKey, me, setUnreadDms]);

  // The list says when something last happened, not who wrote it, nor that an
  // older message has come since: a conversation that moved past its mark, or
  // moved lately, is asked for its newest messages. Once, until it moves again
  // or `askAgain`.
  const asked = useRef<Record<string, number>>({});
  useEffect(() => { asked.current = {}; }, [storageKey]);
  useEffect(() => {
    if (!me) return;
    const marks = load(storageKey);
    const late = Date.now() / 1000 - LATE_FOR;
    for (const c of conversations) {
      if (marks.unread?.[c.id] && !deps.current.isLooking(c.id)) markUnread(c.id);
      const at = c.last_activity_at ?? c.created_at;
      const readTo = marks.read[c.id] ?? 0;
      if (asked.current[c.id] === at || at <= marks.since || (at <= readTo && !(marks.seen?.[c.id] && at > late))) continue;
      asked.current[c.id] = at;
      deps.current.newestMessages(c.id).then((all) => {
        // A notice of ours is no answer: the app sent it, and nobody read anything.
        const messages = all.filter((m) => m.sender !== me || !m.unopened);
        if (deps.current.isLooking(c.id)) return;
        const now = load(storageKey);
        const seen = now.seen?.[c.id];
        const failed = messages.some((m) => m.sender === me && m.delivery_failed && m.created_at > late && !now.failed?.includes(m.id));
        // What we wrote on another device after reading there covers what is before it.
        const answered = messages.map((m) => m.sender === me && !seen?.includes(m.id)).lastIndexOf(true);
        const waiting = (seen ? messages.slice(answered + 1).filter((m) => !seen.includes(m.id)) : messages.slice(-1).filter((m) => m.created_at > readTo))
          .some((m) => m.sender !== me && m.created_at > marks.since);
        if (waiting || failed) markUnread(c.id);
        else if (answered >= 0) markRead(c.id);
      }).catch(() => { delete asked.current[c.id]; });
    }
  }, [conversations, me, storageKey, markUnread, markRead]);

  /** Reads the newest messages again with the next list, though nothing moved
   *  in it: after a lost connection for all of them, or for one we answered
   *  from another device, since its time is in whole seconds. */
  const askAgain = useCallback((id?: string) => {
    if (id) delete asked.current[id];
    else asked.current = {};
  }, []);

  return { received, undelivered, markRead, askAgain };
}
