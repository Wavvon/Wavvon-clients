import { hubCall } from "../http";
import type { MeInfo, UserProfile } from "@shared/types";
import type { paths } from "@wavvon/sdk";

export type MePatch = NonNullable<paths["/me"]["patch"]["requestBody"]>["content"]["application/json"];
import { absoluteCrest, withProgramNames } from "@wavvon/ui";
import { activeSession } from "../session";
import { listApps } from "./apps";

export async function getUserProfile(pubkey: string, channelId?: string): Promise<UserProfile> {
  const read = await hubCall((rest) =>
    rest.GET("/users/{pubkey}/profile", { params: { path: { pubkey }, query: { channel_id: channelId } } }),
  );
  const profile = absoluteCrest({ ...read, pubkey: read.public_key } as UserProfile, activeSession().hub_url);
  if (!profile.badges) return profile;
  return { ...profile, badges: await withProgramNames(profile.badges, listApps) };
}

/** What the active hub knows about this session's own member (`GET /me`). */
export function getMe(): Promise<MeInfo> {
  return hubCall((rest) => rest.GET("/me"));
}

/** A partial update of this member on the active hub (`PATCH /me`): absent
 *  fields stay, an empty string clears one. */
export async function patchMe(body: MePatch): Promise<void> {
  await hubCall((rest) => rest.PATCH("/me", { body }));
}
