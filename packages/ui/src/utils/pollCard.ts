const POLL_CARD = /^(?:\[[^\]\n]*\] )?\*\*Poll:\*\* ([\s\S]*)$/;

/** The question a poll card names, or null for any other message. A card an
 *  allied hub's member made is headed by their name, as a relayed message is:
 *  "[alice via hub-b] **Poll:** …". */
export function pollCardQuestion(content: string | null | undefined): string | null {
  return content?.match(POLL_CARD)?.[1] ?? null;
}
