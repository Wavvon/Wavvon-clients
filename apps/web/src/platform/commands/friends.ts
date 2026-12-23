import { dmCall, dmSession } from "../dmHub";
import { activeSession, hubSupports } from "../session";
import type { Friend } from "../../types";

// Friends are personal-axis state, so they live on the home hub, routed like
// DMs (dmHub.ts): the first home hub with a session, else the active hub.
// Before, every call went to the active hub, so the list a user saw depended
// on which community was on screen (clients#279). A request is pending
// until accepted; a hub with `friends.federated` carries it to the other
// person's home hubs, which it finds from `hub_url` (Wavvon-server#733). Endpoints: GET/POST /friends,
// GET /friends/pending, POST /friends/{from}/accept, DELETE /friends/{target}.

export async function listFriends(): Promise<Friend[]> {
  return (await dmCall((rest) => rest.GET("/friends"))) as Friend[];
}

export async function listPendingFriendRequests(): Promise<Friend[]> {
  return (await dmCall((rest) => rest.GET("/friends/pending"))) as Friend[];
}

/** `hubUrl` is where the person is, when the user typed it; otherwise the
 *  hub on screen, where they were met, but only to a home hub that federates
 *  requests: an older one records a request with a `hub_url` as accepted on
 *  this side alone. */
export async function sendFriendRequest(targetPublicKey: string, hubUrl?: string, displayName?: string): Promise<void> {
  const home = await dmSession();
  const metAt = hubSupports(home.hub_id, "friends.federated") ? activeHubUrl() : undefined;
  await dmCall((rest) =>
    rest.POST("/friends", { body: { target_public_key: targetPublicKey, hub_url: hubUrl ?? metAt, display_name: displayName } }));
}

function activeHubUrl(): string | undefined {
  try {
    return activeSession().hub_url;
  } catch {
    return undefined;
  }
}

export async function acceptFriendRequest(fromPublicKey: string): Promise<void> {
  await dmCall((rest) => rest.POST("/friends/{pubkey}/accept", { params: { path: { pubkey: fromPublicKey } } }));
}

export async function removeFriend(targetPublicKey: string): Promise<void> {
  await dmCall((rest) => rest.DELETE("/friends/{pubkey}", { params: { path: { pubkey: targetPublicKey } } }));
}
