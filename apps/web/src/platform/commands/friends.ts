import { dmCall } from "../dmHub";
import type { Friend } from "../../types";

// Friends are personal-axis state, so they live on the home hub, routed like
// DMs (dmHub.ts): the first home hub with a session, else the active hub.
// Before, every call went to the active hub, so the list a user saw depended
// on which community was on screen (clients#279). Same-hub requests use a
// pending → accepted flow. Endpoints: GET/POST /friends, GET /friends/pending,
// POST /friends/{from}/accept, DELETE /friends/{target}.

export async function listFriends(): Promise<Friend[]> {
  return (await dmCall((rest) => rest.GET("/friends"))) as Friend[];
}

export async function listPendingFriendRequests(): Promise<Friend[]> {
  return (await dmCall((rest) => rest.GET("/friends/pending"))) as Friend[];
}

export async function sendFriendRequest(targetPublicKey: string, hubUrl?: string): Promise<void> {
  await dmCall((rest) => rest.POST("/friends", { body: { target_public_key: targetPublicKey, hub_url: hubUrl } }));
}

export async function acceptFriendRequest(fromPublicKey: string): Promise<void> {
  await dmCall((rest) => rest.POST("/friends/{pubkey}/accept", { params: { path: { pubkey: fromPublicKey } } }));
}

export async function removeFriend(targetPublicKey: string): Promise<void> {
  await dmCall((rest) => rest.DELETE("/friends/{pubkey}", { params: { path: { pubkey: targetPublicKey } } }));
}
