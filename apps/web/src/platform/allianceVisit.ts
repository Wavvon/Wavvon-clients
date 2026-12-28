import { UnsupportedByHubError, type ClientMessage, type EventStream, type RawClientMessage, type WavvonClient } from "@wavvon/sdk";
import type { MintedVoiceGrant } from "./commands/allianceVoice";
import { mintAllianceVoiceGrant, OwnerHubUnsupportedError } from "./commands/allianceVoice";
import { clientForToken } from "./hubClients";
import { asHubApiError } from "./http";
import { activeSession, getSession, hubSupports } from "./session";

// A voice room of an allied hub, its shares and its cameras are reached on a
// session of their own with that hub. It holds one such session per person and
// room, so whoever needs the room here shares one visit.

/** What a socket to a hub offers whoever signals over it: the app's own socket
 *  to a joined hub, or a visit's. */
export interface HubLink {
  send(msg: object): void;
  isOpen(): boolean;
}

export interface Visit {
  /** Stands where a hub id does: what its socket says is tagged with it. */
  linkId: string;
  hubUrl: string;
  client: WavvonClient;
  stream: EventStream;
  link: HubLink;
}

export interface VisitLease {
  visit: Visit;
  release: () => void;
}

export interface VisitSink {
  onEvent: (raw: Record<string, unknown>) => void;
  onState: (linkId: string, open: boolean) => void;
}

const PREFIX = "visit:";
/** Long enough for a last frame (leaving, closing a share) to go out, and for
 *  a room left and joined again to keep its socket. */
const LINGER_MS = 1000;

const visits = new Map<string, { opening: Promise<Visit>; holders: number }>();
const open = new Map<string, Visit>();
let sink: VisitSink = { onEvent: () => {}, onState: () => {} };

export function setVisitSink(next: VisitSink): void {
  sink = next;
}

export function hubLink(linkId: string): HubLink | null {
  if (linkId.startsWith(PREFIX)) return open.get(linkId)?.link ?? null;
  return getSession(linkId)?.ws ?? null;
}

/** A visit needs a hub as new as ours: both speak `alliance.channels`. */
export function linkSupports(linkId: string, capability: string): boolean {
  return linkId.startsWith(PREFIX) || hubSupports(linkId, capability);
}

/** The visit to an allied room, opened if nobody here holds one. `agree` is
 *  asked with the hub's address before anything reaches it; null when refused. */
export async function openVisit(
  allianceId: string,
  channelId: string,
  agree: () => Promise<boolean>,
): Promise<VisitLease | null> {
  const linkId = PREFIX + channelId;
  if (!visits.has(linkId) && !(await agree())) return null;
  let held = visits.get(linkId);
  if (!held) {
    const made = { opening: start(allianceId, channelId, linkId), holders: 0 };
    visits.set(linkId, made);
    made.opening.catch(() => { if (visits.get(linkId) === made) visits.delete(linkId); });
    held = made;
  }
  const mine = held;
  mine.holders++;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    mine.holders--;
    setTimeout(() => {
      if (mine.holders > 0 || visits.get(linkId) !== mine) return;
      visits.delete(linkId);
      void mine.opening.then((v) => { open.delete(linkId); v.stream.close(); }, () => {});
    }, LINGER_MS);
  };
  try {
    return { visit: await mine.opening, release };
  } catch (e) {
    release();
    throw e;
  }
}

async function start(allianceId: string, channelId: string, linkId: string): Promise<Visit> {
  const session = activeSession();
  const minted: MintedVoiceGrant = await mintAllianceVoiceGrant(allianceId, channelId);
  const home = await clientForToken(session.hub_url, session.token);
  let client: WavvonClient;
  try {
    client = await asHubApiError(minted.owner_hub_url, () => home.visitAllianceRoom(allianceId, channelId, {
      grant: minted.grant,
      ownerHubUrl: minted.owner_hub_url,
      ownerHubPubkey: minted.owner_hub_pubkey,
    }));
    // Signs in now, so a refusal is told as one and not as a dead socket.
    await asHubApiError(minted.owner_hub_url, () => client.login());
  } catch (e) {
    if (e instanceof UnsupportedByHubError && e.capability === "voice.alliance") throw new OwnerHubUnsupportedError(minted.owner_hub_url);
    throw e;
  }
  const stream = client.connect();
  const link: HubLink = {
    send: (msg) => { if (stream.state === "open") stream.sendRaw(msg as RawClientMessage | ClientMessage); },
    isOpen: () => stream.state === "open",
  };
  const visit: Visit = { linkId, hubUrl: minted.owner_hub_url, client, stream, link };
  open.set(linkId, visit);
  stream.on("*", (ev) => sink.onEvent({ ...(ev as object), _hub_id: linkId }));
  stream.onStateChange((state) => {
    if (open.get(linkId) !== visit) return;
    // Ended for good: the next one who needs the room starts over.
    if (state === "closed") { open.delete(linkId); visits.delete(linkId); }
    sink.onState(linkId, state === "open");
  });
  return visit;
}

/** Account switch: nothing of the account left keeps a socket open. */
export function closeVisits(): void {
  for (const v of open.values()) v.stream.close();
  open.clear();
  visits.clear();
}
