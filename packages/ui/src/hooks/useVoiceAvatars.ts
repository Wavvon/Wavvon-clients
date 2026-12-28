import { useEffect, useMemo, useRef, useState } from "react";
import type { User, VoiceParticipant } from "../types";
import { CHANNEL_MEMBERS_CHANGED, type ChannelMember } from "../utils/channelMembers";

/** Pictures by public key for whoever is in a voice room, visitors from allied
 *  hubs included: the hub's own roster does not hold those, the room's member
 *  list does. `getMembers` is absent on a hub that has no such list. */
export function useVoiceAvatars(
  voicePartByChannel: Record<string, VoiceParticipant[]>,
  users: User[],
  getMembers?: (channelId: string) => Promise<ChannelMember[]>,
): Map<string, string | null> {
  const [visitors, setVisitors] = useState<Record<string, string | null>>({});
  const getRef = useRef(getMembers);
  getRef.current = getMembers;
  const known = useMemo(() => new Set(users.map((u) => u.public_key)), [users]);
  // Rooms with someone the roster does not know, and who: a newcomer asks again.
  const strangers = known.size === 0 ? "" : Object.entries(voicePartByChannel)
    .map(([id, list]) => [id, ...list.map((p) => p.public_key).filter((pk) => !known.has(pk)).sort()])
    .filter((r) => r.length > 1)
    .map((r) => r.join(","))
    .sort()
    .join(";");

  useEffect(() => {
    if (!strangers || !getRef.current) return;
    let live = true;
    const rooms = strangers.split(";").map((r) => r.split(",")[0]);
    const read = (id: string) => {
      getRef.current?.(id)
        .then((list) => { if (live) setVisitors((prev) => ({ ...prev, ...Object.fromEntries(list.map((m) => [m.public_key, m.avatar])) })); })
        .catch((e) => console.warn("[alliances] could not list the people of a room:", e));
    };
    rooms.forEach(read);
    const onChanged = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (rooms.includes(id)) read(id);
    };
    window.addEventListener(CHANNEL_MEMBERS_CHANGED, onChanged);
    return () => { live = false; window.removeEventListener(CHANNEL_MEMBERS_CHANGED, onChanged); };
  }, [strangers]);

  return useMemo(() => new Map([...Object.entries(visitors), ...users.map((u) => [u.public_key, u.avatar] as const)]), [visitors, users]);
}
