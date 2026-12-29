import type { NotifyMode } from "../types";
import { notifyDelivery } from "./notifyDelivery";

/** Window event a forum change on the open hub raises, with the channel id as
 *  its detail; an open post list reloads on it (#884). */
export const FORUM_CHANGED = "wavvon:forum-changed";

export interface ForumNews { type?: string; author_pubkey?: string }

/** Whether a forum event lights the channel's unread mark: a new post or reply
 *  by someone else, in a forum that is not on screen. */
export function forumUnread(
  news: ForumNews | undefined,
  at: { mode: NotifyMode; me: string | null; inActiveChannel: boolean; dnd: boolean },
): boolean {
  if (news?.type !== "post_created" && news?.type !== "reply_created") return false;
  return notifyDelivery({
    mode: at.mode, own: news.author_pubkey === at.me, addressed: false,
    inActiveChannel: at.inActiveChannel, dnd: at.dnd, focused: true,
  }).unread;
}
