/** What a hub, folder or channel owes the member: the red count of mentions
 *  and replies addressed to them, else a dot when something is merely unread. */
export function UnreadMark({ mentions, unread }: { mentions: number; unread: boolean }) {
  if (mentions > 0) {
    return <span className="hub-unread-pill mention" aria-hidden="true">{mentions > 99 ? "99+" : mentions}</span>;
  }
  return unread ? <span className="hub-unread-dot" aria-hidden="true" /> : null;
}
