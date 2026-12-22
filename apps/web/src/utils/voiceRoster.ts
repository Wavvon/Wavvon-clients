import type { VoiceParticipant } from "@shared/types";

/**
 * A `voice_roster_update` lists who is in the room with their keys only: the
 * name, the hub that vouched for a visitor and the mute state come with the
 * join. Keep them from the list already held for each participant still there.
 */
export function mergeRoster(held: readonly VoiceParticipant[] | undefined, update: readonly VoiceParticipant[]): VoiceParticipant[] {
  const byKey = new Map((held ?? []).map((p) => [p.public_key, p]));
  return update.map((p) => {
    const old = byKey.get(p.public_key);
    if (!old) return p;
    const kept: VoiceParticipant = { ...old };
    for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== null) (kept as unknown as Record<string, unknown>)[k] = v;
    return kept;
  });
}
