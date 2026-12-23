import type { Conversation, User } from "../types";

type Named = Pick<Conversation, "member_names">;
type Names = Record<string, string>;

/** The names to pass to dmPeerLabel: the ones learned on this device, and over
 *  them the ones the home hub returns with each conversation, which follow the
 *  person's changes. */
export function dmPeerNames(conversations: Named[], learned: Names): Names {
  return Object.assign({}, learned, ...conversations.map((c) => c.member_names));
}

/** What a DM shows for a peer: their name on this hub, else a name learned
 *  where the conversation was started (a person found on an allied hub is not
 *  a member here), else a key prefix. */
export function dmPeerLabel(key: string, users: User[], peerNames?: Record<string, string>): string {
  return users.find((u) => u.public_key === key)?.display_name || peerNames?.[key] || key.slice(0, 12);
}
