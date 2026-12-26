import { toUnixSec } from "@wavvon/core";
import type { Poll } from "../types";

const POLL_CARD = /^(?:\[[^\]\n]*\] )?\*\*Poll:\*\* ([\s\S]*)$/;

/** The question a poll card names, or null for any other message. A card an
 *  allied hub's member made is headed by their name, as a relayed message is:
 *  "[alice via hub-b] **Poll:** …". */
export function pollCardQuestion(content: string | null | undefined): string | null {
  return content?.match(POLL_CARD)?.[1] ?? null;
}

/** The hub posts the card in the request that makes the poll. */
const CARD_WITHIN_SECS = 1;

/** The poll a message is the card of. The card does not name it, so among
 *  polls with the same question it is the one made when the card was posted;
 *  none when that one was deleted. */
export function pollOfCard(polls: Poll[], m: { content?: string | null; created_at: number }): Poll | undefined {
  const question = pollCardQuestion(m.content);
  if (question === null) return undefined;
  const apart = (p: Poll) => toUnixSec(m.created_at) - toUnixSec(p.created_at);
  return polls.filter((p) => p.question === question && apart(p) >= 0 && apart(p) <= CARD_WITHIN_SECS).sort((a, b) => apart(a) - apart(b))[0];
}
