import { hubFetch } from "../http";
import type { UserProfile } from "@shared/types";
import { absoluteCrest } from "@wavvon/ui";
import { activeSession } from "../session";

export async function getUserProfile(pubkey: string): Promise<UserProfile> {
  const res = await hubFetch(`/users/${pubkey}/profile`);
  return absoluteCrest((await res.json()) as UserProfile, activeSession().hub_url);
}
