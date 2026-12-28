import type * as Sdk from "@wavvon/sdk";
import type { User } from "../types";

export type ChannelMember = Sdk.components["schemas"]["ChannelMember"];

/** Window event raised when who can read a channel, or how they appear in it,
 *  changed; its detail is the channel id. */
export const CHANNEL_MEMBERS_CHANGED = "wavvon:channel-members-changed";

/** Window event raised when what the reader may do in the open hub's channels
 *  may have changed. */
export const CHANNEL_ACCESS_CHANGED = "wavvon:channel-access-changed";

/** People who can read a shared channel, as the member list draws them. What
 *  this hub knows of its own members (birthday, crest) is kept. */
export function membersAsUsers(members: ChannelMember[], users: User[]): User[] {
  const known = new Map(users.map((u) => [u.public_key, u]));
  return members.map((m) => ({
    ...known.get(m.public_key),
    public_key: m.public_key,
    display_name: m.display_name,
    avatar: m.avatar,
    name_color: m.name_color ?? null,
    crest: known.get(m.public_key)?.crest ?? m.crest,
    online: m.online,
    status: m.status ?? null,
    status_custom: m.status_custom ?? null,
    group_role: m.group_role,
    group_role_priority: m.group_role_priority,
    hub_public_key: m.hub_public_key,
    hub_name: m.hub_name,
    hub_url: m.hub_url,
  }));
}

/** Where an ally's member is reached for a DM or a friend request: their own
 *  hub, since ours holds nothing of them. Undefined for a member of ours. */
export function visitorHubUrl(member: User | undefined, activeHubId: string | null): string | undefined {
  return member?.hub_public_key && member.hub_public_key !== activeHubId ? member.hub_url : undefined;
}

/** Everyone a name can be resolved from: the hub's members, then the people of
 *  the open channel who come from another hub. In a shared channel a name has
 *  the color the alliance gives it. */
export function withChannelMembers(users: User[], members: User[] | null | undefined): User[] {
  if (!members?.length) return users;
  const here = new Map(members.map((m) => [m.public_key, m]));
  const known = new Set(users.map((u) => u.public_key));
  return [
    ...users.map((u) => {
      const m = here.get(u.public_key);
      return m && m.name_color !== u.name_color ? { ...u, name_color: m.name_color } : u;
    }),
    ...members.filter((m) => !known.has(m.public_key)),
  ];
}
