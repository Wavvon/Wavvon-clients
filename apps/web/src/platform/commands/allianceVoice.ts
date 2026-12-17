import type { components } from "@wavvon/sdk";
import { hubCall } from "../http";

// Voice in an alliance channel (alliances.md, "Voice in alliance channels").
//
// The owning hub's relay *is* the room, and a visitor dials it directly: our
// hub signs a grant saying "this pubkey is my member and that channel is
// shared with us", the owning hub re-checks everything against its own view
// and hands back a voice-only session. The SDK does all of that
// (`joinAllianceVoice`, see platform/voiceRoom.ts); this module only mints a
// grant ahead of it, to name the hub being dialed to the user first.

/** Opaque to us: only the two hubs read the payload. */
export type AllianceVoiceGrant = unknown;

export type MintedVoiceGrant = components["schemas"]["MintedVoiceGrant"];

/** The owning hub does not do alliance voice, so there is no room to dial. */
export class OwnerHubUnsupportedError extends Error {
  constructor(public hubUrl: string) {
    super("owner_hub_no_alliance_voice");
  }
}

export async function mintAllianceVoiceGrant(
  allianceId: string,
  channelId: string,
): Promise<MintedVoiceGrant> {
  return (await hubCall((rest) =>
    rest.POST("/alliances/{alliance_id}/voice-grant", {
      params: { path: { alliance_id: allianceId } },
      body: { channel_id: channelId },
    }),
  )) as MintedVoiceGrant;
}
