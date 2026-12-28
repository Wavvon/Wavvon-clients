import type { Message } from "../types";

type Reactions = NonNullable<Message["reactions"]>;

/** `reactions` after the member adds or takes back `emoji`: the hub's update
 *  counts everyone's and does not say which are theirs. */
export function toggleReaction(reactions: Reactions | undefined, emoji: string): Reactions {
  const list = reactions ?? [];
  const held = list.find((r) => r.emoji === emoji);
  if (!held) return [...list, { emoji, count: 1, me: true }];
  const count = held.count + (held.me ? -1 : 1);
  return list.flatMap((r) => (r !== held ? [r] : count > 0 ? [{ ...r, count, me: !held.me }] : []));
}
