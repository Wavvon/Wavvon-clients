import type { paths } from "@wavvon/sdk";
import type { Channel } from "@shared/types";
import { hubCall, hubCallWithToken } from "../http";
import { getSession } from "../session";

export type CreateChannelBody = paths["/channels"]["post"]["requestBody"]["content"]["application/json"];
export type UpdateChannelBody = paths["/channels/{channel_id}"]["patch"]["requestBody"]["content"]["application/json"];

export async function listChannels(): Promise<Channel[]> {
  return (await hubCall((rest) => rest.GET("/channels"))) as unknown as Channel[];
}

/** The channels a hub the member is in shows them, open or not. */
export async function listChannelsOn(hubId: string): Promise<Channel[]> {
  const s = getSession(hubId);
  if (!s) throw new Error("Hub not connected");
  return (await hubCallWithToken(s.hub_url, s.token, (rest) => rest.GET("/channels"))) as unknown as Channel[];
}

export async function createChannel(body: CreateChannelBody): Promise<Channel> {
  return (await hubCall((rest) => rest.POST("/channels", { body }))) as unknown as Channel;
}

export async function updateChannel(channelId: string, body: UpdateChannelBody): Promise<void> {
  await hubCall((rest) =>
    rest.PATCH("/channels/{channel_id}", { params: { path: { channel_id: channelId } }, body }),
  );
}

export async function deleteChannel(channelId: string): Promise<void> {
  await hubCall((rest) =>
    rest.DELETE("/channels/{channel_id}", { params: { path: { channel_id: channelId } } }),
  );
}
