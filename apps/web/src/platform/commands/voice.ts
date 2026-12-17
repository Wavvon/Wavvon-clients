import { hubCall, hubFetch } from "../http";
import type { VoiceParticipant } from "../../types";

export async function fetchVoiceRoster(): Promise<Record<string, VoiceParticipant[]>> {
  const res = await hubFetch("/voice/participants");
  return res.json() as Promise<Record<string, VoiceParticipant[]>>;
}

/** Removes someone from the voice room only (`voice.kick`); they may rejoin at once. */
export async function kickFromVoice(channelId: string, publicKey: string): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/channels/{channel_id}/voice-kick/{pubkey}", { params: { path: { channel_id: channelId, pubkey: publicKey } } }),
  );
}
