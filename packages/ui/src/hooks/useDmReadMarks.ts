import { useCallback, useEffect, useRef } from "react";

interface ReadMarks {
  /** Everything up to here counts as read: when this device first kept marks. */
  since: number;
  /** Per conversation, the time of the newest message read there from someone
   *  else, in seconds. Not our own: the time is set by the sender's hub, and
   *  two hubs' clocks do not compare. */
  read: Record<string, number>;
}

interface MessageLike {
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

  /** For a message that just came: whether it is a late copy of one read. */
  const isRead = useCallback((id: string, at: number) => at <= (load(storageKey).read[id] ?? 0), [storageKey]);

  /** The conversation was opened, or is on screen with `messages`. */
  const markRead = useCallback((id: string, messages: MessageLike[] = []) => {
    const marks = load(storageKey);
    const at = Math.max(0, ...messages.filter((m) => m.sender !== me).map((m) => m.created_at));
    if (at > (marks.read[id] ?? 0)) save(storageKey, { ...marks, read: { ...marks.read, [id]: at } });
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
    const seen = (id: string, at: number) => isRead(id, at) || at <= load(storageKey).since;
    for (const c of conversations) {
      const at = c.last_activity_at ?? c.created_at;
      if (asked.current[c.id] === at || seen(c.id, at)) continue;
      asked.current[c.id] = at;
      deps.current.newestMessage(c.id).then((m) => {
        if (!m || m.sender === me || seen(c.id, m.created_at) || deps.current.isLooking(c.id)) return;
        setUnreadDms((prev) => ({ ...prev, [c.id]: true }));
      }).catch(() => { delete asked.current[c.id]; });
    }
  }, [conversations, me, storageKey, isRead, setUnreadDms]);

  return { isRead, markRead };
}
