import { hubFetch } from "../http";
import type { UserProfile } from "@shared/types";
import { absoluteCrest, withProgramNames } from "@wavvon/ui";
import { activeSession } from "../session";
import { listApps } from "./apps";

export async function getUserProfile(pubkey: string): Promise<UserProfile> {
  const res = await hubFetch(`/users/${pubkey}/profile`);
  const profile = absoluteCrest((await res.json()) as UserProfile, activeSession().hub_url);
  if (!profile.badges) return profile;
  return { ...profile, badges: await withProgramNames(profile.badges, listApps) };
}
