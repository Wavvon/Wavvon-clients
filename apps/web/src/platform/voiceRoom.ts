import { UnsupportedByHubError, joinVoice, type DhSigner, type Voice } from "@wavvon/sdk";
import { loadIdentity } from "../identity/store";
import { OwnerHubUnsupportedError, type MintedVoiceGrant } from "./commands/allianceVoice";
import { dhSignerFor } from "./commands/dhKeys";
import { dmStore } from "./dmStore";
import { clientForToken } from "./hubClients";
import { asHubApiError } from "./http";
import { seatOf } from "./seat";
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

/** A call on the current room, with the failure a hub gives as `HubApiError`. */
export function roomCall<T>(run: (room: Voice) => Promise<T>): Promise<T> {
  if (!current) return Promise.reject(new Error("not in a voice room"));
  const { room, hubUrl } = current;
  return asHubApiError(hubUrl, () => run(room));
}

// The hub seats us as one key and the record has to be signed by it. A device
// that cannot sign for its seat still joins when the hub already holds the
// record (the SDK compares before it signs), and is refused here, clearly,
// when it does not: a room we could talk into and hear nothing from is worse.
async function dhSigner(): Promise<DhSigner | undefined> {
  const session = activeSession();
  const identity = await loadIdentity();
  if (!identity) throw new Error("No identity");
  const seat = await seatOf(session);
  const signer = dhSignerFor(identity, seat);
  if (signer !== null) return signer;
  return {
    publicKey: seat,
    sign() {
      throw new Error("this device cannot sign the DH key for the identity the hub knows it as");
    },
  };
}

/** Joins on the app's own socket: the SDK listens to it from the moment it
 *  sends `voice_join`, so nothing the hub pushes after that is lost. */
export async function joinHubRoom(channelId: string, onChannel: ChannelSink): Promise<JoinedRoom> {
  const startedAt = performance.now();
  const session = activeSession();
  try {
    if (!session.ws) throw new Error("hub socket closed");
    const [client, stream, publishAs] = await Promise.all([
      clientForToken(session.hub_url, session.token),
      session.ws.eventStream(),
      dhSigner(),
    ]);
    const room = await asHubApiError(session.hub_url, () => joinVoice(client, channelId, dmStore(), { stream, publishAs, sendFrom: "worker", onChannel }));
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
    const [client, publishAs] = await Promise.all([clientForToken(session.hub_url, session.token), dhSigner()]);
    const room = await asHubApiError(ownerHubUrl, () => client.joinAllianceVoice(allianceId, channelId, {
      publishAs,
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
