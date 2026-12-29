import type { components } from "@wavvon/sdk";
import { hubCall } from "../http";

export type ChannelBan = components["schemas"]["ChannelBan"];

// Per-channel bans (requires BAN_MEMBERS). The only channel-ban API — a
// duplicate family under /moderation/channels/{id}/bans was folded in on the
// hub (2026-08-08); this path used to drop `reason` on write.
export async function listChannelBans(channelId: string): Promise<ChannelBan[]> {
  return hubCall((rest) => rest.GET("/channels/{channel_id}/bans", { params: { path: { channel_id: channelId } } }));
}

export async function banFromChannel(
  channelId: string,
  pubkey: string,
  reason?: string | null,
): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/channels/{channel_id}/bans", {
      params: { path: { channel_id: channelId } },
      body: { pubkey, reason: reason ?? null },
    }),
  );
}

export async function unbanFromChannel(channelId: string, pubkey: string): Promise<void> {
  await hubCall((rest) =>
    rest.DELETE("/channels/{channel_id}/bans/{pubkey}", { params: { path: { channel_id: channelId, pubkey } } }),
  );
}
