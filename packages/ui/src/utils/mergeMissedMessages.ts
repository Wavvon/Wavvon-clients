import type { Message } from "../types";

/** Adds what a reconnected socket missed to the open list: messages of `fresh`
 *  that `prev` lacks, placed by time. Everything already shown stays as it is. */
export function mergeMissedMessages(prev: Message[], fresh: Message[]): Message[] {
  const have = new Set(prev.map((m) => m.id));
  const missed = fresh.filter((m) => !have.has(m.id));
  if (missed.length === 0) return prev;
  return [...prev, ...missed].sort((a, b) => a.created_at - b.created_at);
}
