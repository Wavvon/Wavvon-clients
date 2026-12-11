import { mentionsName } from "@wavvon/core";
import { mentionsAnyRole } from "./roleMentions";
import type { Message, NotifyMode } from "../types";

/** Whether a channel message is addressed to this user: a mention by name or
 *  by key, a mention of a mentionable role they hold (`myRoleNames`, on the
 *  message's own hub only), or a reply to one of their messages. The same set
 *  the hub's closed-app push treats as personal. */
export function addressedToMe(
  msg: Pick<Message, "sender" | "content" | "reply_to">,
  myName: string | null | undefined,
  myPubkey: string | null | undefined,
  myRoleNames: string[] = [],
): boolean {
  if (myPubkey && msg.sender === myPubkey) return false;
  if (myName && mentionsName(msg.content, myName)) return true;
  if (mentionsAnyRole(msg.content, myRoleNames)) return true;
  if (myPubkey && msg.content.includes(myPubkey)) return true;
  return !!myPubkey && msg.reply_to?.sender === myPubkey;
}

export interface IncomingMessage {
  /** The level in force for the message's channel: its own, else the hub's. */
  mode: NotifyMode;
  own: boolean;
  addressed: boolean;
  /** The user has this very channel open. */
  inActiveChannel: boolean;
  dnd: boolean;
  /** The app window has focus. */
  focused: boolean;
}

export interface Delivery {
  /** The soft "message" sound for the channel being read. */
  messageSound: boolean;
  /** The mention sound (still subject to its own setting). */
  mentionPing: boolean;
  systemNotification: boolean;
  /** Mark the channel unread; `unreadMention` raises the mention badge. */
  unread: boolean;
  unreadMention: boolean;
}

const DND_STEP: Record<NotifyMode, NotifyMode> = { all: "mentions", mentions: "silent", silent: "silent" };

/**
 * What one incoming channel message may do, by the level chosen for its hub
 * or channel (decisions-archive.md, "Notifications: client-side filtering"):
 * - `all`: every message marks the channel unread; one addressed to you
 *   notifies, any other only while the window is in the background;
 * - `mentions`: only what is addressed to you marks unread and notifies;
 * - `silent`: nothing marks unread or notifies.
 * A notification always comes with an unread mark, so never for the channel
 * being read. "Do not disturb" lowers every level one step.
 */
export function notifyDelivery(m: IncomingMessage): Delivery {
  const mode = m.dnd ? DND_STEP[m.mode] : m.mode;
  const counts = !m.own && (mode === "all" || (mode === "mentions" && m.addressed));
  const unread = counts && !m.inActiveChannel;
  const notify = unread && (m.addressed || (mode === "all" && !m.focused));
  return {
    messageSound: counts && m.inActiveChannel,
    mentionPing: notify && m.addressed,
    systemNotification: notify,
    unread,
    unreadMention: unread && m.addressed,
  };
}
