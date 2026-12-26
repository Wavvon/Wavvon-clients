import i18n from "@wavvon/i18n";
import { formatDateTime } from "@wavvon/core";
import { pollCardQuestion } from "./pollCard";

const CARD_TIME = /^((?:\[[^\]\n]*\] )?\*\*[^\n]+\*\* — )(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d) UTC/;
const CARD_REMINDER = /^((?:\[[^\]\n]*\] )?\*\*[^\n]+\*\* — )starts in (\d+) minutes$/;

/** The cards the hub posts for a poll or an event are written once for every
 *  reader, in English and in UTC: this is the text in the reader's language
 *  and time zone. Any other message is returned as it is. */
export function cardText(content: string): string {
  if (pollCardQuestion(content) !== null) {
    return content.replace("**Poll:**", () => `**${i18n.t("polls.card.label")}**`);
  }
  const reminder = CARD_REMINDER.exec(content);
  if (reminder) return reminder[1] + i18n.t("events.card.starts_in", { count: Number(reminder[2]) });
  return content.replace(CARD_TIME, (_, head: string, ...n: string[]) => {
    const [y, mo, d, h, mi] = n.map(Number);
    const at = Date.UTC(y!, mo! - 1, d, h, mi) / 1000;
    return head + formatDateTime(at, { dateStyle: "medium", timeStyle: "short" });
  });
}
