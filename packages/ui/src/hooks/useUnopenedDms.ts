import { useCallback, useEffect, useRef } from "react";

/** A message this old is not worth telling its sender about, in seconds. */
const TOLD_WITHIN = 24 * 3600;

/** At most one notice per conversation in this time, in seconds: two sides
 *  that cannot open each other's messages would answer each other for ever. */
const EVERY = 3600;

const IDS_PER_NOTICE = 50;
const TOLD_KEPT = 200;

interface MessageLike {
  id: string;
  sender: string;
  created_at: number;
  /** Encrypted for this device, and it could not open it. */
  open_failed?: boolean;
}

interface Told {
  at: Record<string, number>;
  ids: string[];
}

export interface UnopenedDmsDeps<M extends MessageLike> {
  /** The localStorage key of what this account already told. */
  storageKey: string;
  me: string | null;
  /** Reads the conversation again with the sender's device list asked anew. */
  readAgain: (conversationId: string, sender: string) => Promise<M[]>;
  /** Sends the notice that names the messages. */
  tell: (conversationId: string, ids: string[]) => Promise<void>;
}

function load(key: string): Told {
  try {
    const held = JSON.parse(localStorage.getItem(key) ?? "null") as Told | null;
    if (held) return held;
  } catch {
    // unreadable: start over
  }
  return { at: {}, ids: [] };
}

/**
 * A message this device cannot open is read once more, and if that fails its
 * sender is told, so that they can send it again. `check` takes the messages
 * just read and returns those of the second reading when it opened something.
 */
export function useUnopenedDms<M extends MessageLike>({ storageKey, me, readAgain, tell }: UnopenedDmsDeps<M>) {
  const deps = useRef({ readAgain, tell });
  useEffect(() => { deps.current = { readAgain, tell }; });
  const busy = useRef(new Set<string>());

  return useCallback(async (conversationId: string, messages: M[]): Promise<M[] | null> => {
    const told = load(storageKey);
    const now = Math.floor(Date.now() / 1000);
    const failed = (list: M[]) =>
      list.filter((m) => m.open_failed && m.sender !== me && m.created_at > now - TOLD_WITHIN && !told.ids.includes(m.id));
    const first = failed(messages);
    if (!me || first.length === 0 || busy.current.has(conversationId)) return null;
    busy.current.add(conversationId);
    try {
      const again = await deps.current.readAgain(conversationId, first[0].sender);
      const ids = failed(again).slice(-IDS_PER_NOTICE).map((m) => m.id);
      if (ids.length > 0 && now - (told.at[conversationId] ?? 0) >= EVERY) {
        await deps.current.tell(conversationId, ids);
        const next: Told = { at: { ...told.at, [conversationId]: now }, ids: [...told.ids, ...ids].slice(-TOLD_KEPT) };
        localStorage.setItem(storageKey, JSON.stringify(next));
      }
      return ids.length < first.length ? again : null;
    } catch {
      return null; // offline: the next reading tries again
    } finally {
      busy.current.delete(conversationId);
    }
  }, [storageKey, me]);
}
