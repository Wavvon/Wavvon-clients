import type { components } from "@wavvon/sdk";
import { hubCall } from "../http";

type TalkPowerResponse = components["schemas"]["TalkPower"];

// Minimum role talk_power required to speak in a voice channel (ADMIN to set).
export async function getTalkPower(channelId: string): Promise<number> {
  const body = (await hubCall((rest) =>
    rest.GET("/channels/{channel_id}/talk-power", { params: { path: { channel_id: channelId } } }),
  )) as TalkPowerResponse;
  return body.min_talk_power;
}

export async function setTalkPower(channelId: string, minTalkPower: number): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/channels/{channel_id}/talk-power", {
      params: { path: { channel_id: channelId } },
      body: { min_talk_power: minTalkPower },
    }),
  );
}
