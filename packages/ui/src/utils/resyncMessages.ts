import type { Message } from "../types";
import { MESSAGE_PAGE_SIZE } from "../hooks/useOlderPages";

/** Window event asking whatever shows a channel to read it again: the hub
 *  could not say what was missed. Its detail is the channel id. */
export const CHANNEL_RESYNC = "wavvon:channel-resync";

/** The open list after events were missed: `fresh` is the channel's latest page
 *  and is right about everything it reaches, edits and deletions included.
 *  `asked` holds the ids shown when it was asked for: anything newer came over
 *  the socket meanwhile and stays. */
export function resyncMessages(prev: Message[], fresh: Message[], asked: ReadonlySet<string>): Message[] {
  const have = new Set(fresh.map((m) => m.id));
  const reachesStart = fresh.length < MESSAGE_PAGE_SIZE;
  const kept = prev.filter((m) => !have.has(m.id) && (!asked.has(m.id) || (!reachesStart && m.created_at < fresh[0].created_at)));
  return [...kept, ...fresh].sort((a, b) => a.created_at - b.created_at);
}
