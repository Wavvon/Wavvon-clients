import type { VoiceParticipant } from "../types";

type Rooms = Record<string, VoiceParticipant[]>;

/** The rooms with the member in the one they are in. The hub leaves out who is
 *  invisible, and to themselves they are there. */
export function withOwnRow(rooms: Rooms, channelId: string | null, me: { public_key: string; display_name?: string | null } | null): Rooms {
  if (!channelId || !me) return rooms;
  const list = rooms[channelId] ?? [];
  if (list.some((p) => p.public_key === me.public_key)) return rooms;
  return { ...rooms, [channelId]: [...list, { public_key: me.public_key, display_name: me.display_name ?? null }] };
}
