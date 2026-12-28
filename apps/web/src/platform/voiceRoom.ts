import { UnsupportedByHubError, joinVoice, type Voice } from "@wavvon/sdk";
import { OwnerHubUnsupportedError, type MintedVoiceGrant } from "./commands/allianceVoice";
import { clientForToken } from "./hubClients";
import { asHubApiError } from "./http";
import { activeSession } from "./session";
import { asVoiceFailure } from "./voiceErrors";

export interface JoinedRoom {
  room: Voice;
  hubUrl: string;
}

/** Takes the voice channel while it is connecting; true once it is the taker's. */
export type ChannelSink = (channel: RTCDataChannel) => boolean;

let current: JoinedRoom | null = null;

export function setCurrentRoom(joined: JoinedRoom | null): void {
  current = joined;
}

/** The room the user is in, on whichever hub carries it. Whisper and the floor
 *  address it; nothing else should reach for it. */
export function currentRoom(): Voice | null {
  return current?.room ?? null;
}

/** Whether the room the user is in is carried by this hub. */
export function roomIsOn(hubUrl: string): boolean {
  return current?.hubUrl === hubUrl;
}

/** A call on the current room, with the failure a hub gives as `HubApiError`. */
export function roomCall<T>(run: (room: Voice) => Promise<T>): Promise<T> {
  if (!current) return Promise.reject(new Error("not in a voice room"));
  const { room, hubUrl } = current;
  return asHubApiError(hubUrl, () => run(room));
}

/** Joins on the app's own socket: the SDK listens to it from the moment it
 *  sends `voice_join`, so nothing the hub pushes after that is lost. */
export async function joinHubRoom(channelId: string, onChannel: ChannelSink): Promise<JoinedRoom> {
  const startedAt = performance.now();
  const session = activeSession();
  try {
    if (!session.ws) throw new Error("hub socket closed");
    const [client, stream] = await Promise.all([clientForToken(session.hub_url, session.token), session.ws.eventStream()]);
    // The device record travels inline in the join (multi-device-dms-plan.md §3).
    const room = await asHubApiError(session.hub_url, () => joinVoice(client, channelId, client.devices(), { stream, sendFrom: "worker", onChannel }));
    return { room, hubUrl: session.hub_url };
  } catch (e) {
    throw asVoiceFailure(e, session.hub_url, startedAt);
  }
}

/** Joins a channel another hub shares with an alliance. The room lives on the
 *  owning hub, on a voice-only socket of the SDK's own: its key lookups, floor
 *  and pins all go there. */
export async function joinAllianceRoom(allianceId: string, channelId: string, minted: MintedVoiceGrant, onChannel: ChannelSink): Promise<JoinedRoom> {
  const ownerHubUrl = minted.owner_hub_url;
  const startedAt = performance.now();
  try {
    const session = activeSession();
    const client = await clientForToken(session.hub_url, session.token);
    const room = await asHubApiError(ownerHubUrl, () => client.joinAllianceVoice(allianceId, channelId, {
      sendFrom: "worker",
      onChannel,
      grant: { grant: minted.grant, ownerHubUrl: minted.owner_hub_url, ownerHubPubkey: minted.owner_hub_pubkey },
    }));
    return { room, hubUrl: ownerHubUrl };
  } catch (e) {
    if (e instanceof UnsupportedByHubError && e.capability === "voice.alliance") throw new OwnerHubUnsupportedError(ownerHubUrl);
    throw asVoiceFailure(e, ownerHubUrl, startedAt);
  }
}
