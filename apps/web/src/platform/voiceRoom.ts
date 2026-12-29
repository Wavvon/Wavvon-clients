import { joinVoice, type Voice } from "@wavvon/sdk";
import type { Visit } from "./allianceVisit";
import { clientForToken } from "./hubClients";
import { asHubApiError } from "./http";
import { activeSession } from "./session";
import { asVoiceFailure } from "./voiceErrors";

export interface JoinedRoom {
  room: Voice;
  hubUrl: string;
  /** What carries its signalling: the hub's id, or a visit's link. */
  linkId: string;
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
    return { room, hubUrl: session.hub_url, linkId: session.hub_id };
  } catch (e) {
    throw asVoiceFailure(e, session.hub_url, startedAt);
  }
}

/** Joins an allied hub's room over a visit to it: its key lookups, floor and
 *  pins all go to the hub that owns it. */
export async function joinVisitRoom(visit: Visit, channelId: string, onChannel: ChannelSink): Promise<JoinedRoom> {
  const startedAt = performance.now();
  try {
    const room = await asHubApiError(visit.hubUrl, () => joinVoice(visit.client, channelId, visit.client.devices(), {
      stream: visit.stream, sendFrom: "worker", onChannel,
    }));
    return { room, hubUrl: visit.hubUrl, linkId: visit.linkId };
  } catch (e) {
    throw asVoiceFailure(e, visit.hubUrl, startedAt);
  }
}
