import { useEffect, useMemo, useRef, useState } from "react";
import type { Channel } from "@wavvon/core";
import type { AllianceSharedChannel, User } from "../types";
import { CHANNEL_ACCESS_CHANGED, CHANNEL_MEMBERS_CHANGED, membersAsUsers, type ChannelMember } from "../utils/channelMembers";

export interface SharedChannelDeps {
  /** The open channel. */
  channel: Channel | null;
  allianceChannels: Record<string, AllianceSharedChannel[]>;
  users: User[];
  /** The hub has `alliance.channels`. */
  supported: boolean;
  getMembers: (channelId: string) => Promise<ChannelMember[]>;
  getPermissions: (channelId: string) => Promise<{ permissions: string[]; is_owner?: boolean; member_of_owner?: boolean }>;
}

export interface SharedChannelState {
  /** Everyone who can read the open channel, over every hub of the alliance;
   *  null when it is not shared, or not read yet. */
  members: User[] | null;
  /** What the reader may do in an allied channel, as its owner says; null in
   *  the hub's own channels, where the hub's roles decide. */
  permissions: ReadonlySet<string> | null;
  /** What the reader may do in the open channel, whoever owns it, with its own
   *  overrides applied; null while unknown and for the hub's owner. */
  effective: ReadonlySet<string> | null;
  /** The reader is a member of the hub that owns the channel, which takes what
   *  they write only from themselves. */
  memberOfOwner: boolean;
  /** The alliance the open channel is shared in, whoever owns it. */
  allianceId: string | null;
}

/** What a channel shared in an alliance needs beyond the open hub's roster and
 *  roles. Read when it opens and again when the hub says it changed. */
export function useSharedChannel(deps: SharedChannelDeps): SharedChannelState {
  const { channel, allianceChannels, users, supported } = deps;
  const id = channel?.id ?? null;
  const allied = !!channel?.allied;
  const reachable = !channel?.allied || (channel.allied.accessible && !channel.allied.unreachable);
  // Shared while it was open: its own hub says so with the first change of the list.
  const [told, setTold] = useState<string | null>(null);
  const shared = useMemo(
    () => allied || (!!id && told === id) || Object.values(allianceChannels).some((l) => l.some((c) => c.channel_id === id)),
    [allianceChannels, id, allied, told],
  );
  const closed = !!channel?.allied && !channel.allied.accessible;
  const [members, setMembers] = useState<{ id: string; list: ChannelMember[] } | null>(null);
  const [permissions, setPermissions] = useState<{ id: string; set: ReadonlySet<string>; owner: boolean; atOwner: boolean } | null>(null);
  const depsRef = useRef(deps);
  depsRef.current = deps;

  useEffect(() => {
    if (!id || !reachable) return;
    let live = true;
    // Answers can cross: only the last question asked is written.
    let seq = 0;
    const read = () => {
      const mine = ++seq;
      const current = () => live && mine === seq;
      if (shared && supported) {
        depsRef.current.getMembers(id)
          .then((list) => { if (current()) setMembers({ id, list }); })
          .catch((e) => console.warn("[alliances] could not list the people of a channel:", e));
      }
      depsRef.current.getPermissions(id)
        .then((p) => { if (current()) setPermissions({ id, set: new Set(p.permissions), owner: !!p.is_owner, atOwner: !!p.member_of_owner }); })
        .catch((e) => console.warn("could not read the permissions in a channel:", e));
    };
    read();
    const onChanged = (e: Event) => { if ((e as CustomEvent<string>).detail === id) { setTold(id); read(); } };
    window.addEventListener(CHANNEL_MEMBERS_CHANGED, onChanged);
    window.addEventListener(CHANNEL_ACCESS_CHANGED, read);
    return () => {
      live = false;
      window.removeEventListener(CHANNEL_MEMBERS_CHANGED, onChanged);
      window.removeEventListener(CHANNEL_ACCESS_CHANGED, read);
    };
  }, [id, shared, supported, reachable, allied]);

  // Closed to the reader, its people are not theirs to see.
  const list = shared && !closed && members?.id === id ? members!.list : null;
  // The owner is who knows the others are online: while it does not answer,
  // only this hub's own members are.
  const down = !!channel?.allied?.unreachable;
  const asUsers = useMemo(() => {
    if (!list) return null;
    const people = membersAsUsers(list, users);
    if (!down) return people;
    const here = new Map(users.map((u) => [u.public_key, u]));
    return people.map((p) => {
      const own = here.get(p.public_key);
      return { ...p, online: !!own?.online, status: own?.status ?? null, status_custom: own?.status_custom ?? null };
    });
  }, [list, users, down]);
  const held = permissions?.id === id ? permissions : null;
  return {
    members: asUsers,
    permissions: allied ? held?.set ?? NONE : null,
    effective: held && !held.owner ? held.set : null,
    memberOfOwner: !!held?.atOwner,
    allianceId: channel?.allied?.alliance_id
      ?? Object.keys(allianceChannels).find((a) => allianceChannels[a].some((c) => c.channel_id === id)) ?? null,
  };
}

const NONE: ReadonlySet<string> = new Set();
