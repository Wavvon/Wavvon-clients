/** A `voice_kicked` push names the channel the hub just dropped us from. It
 *  only matters while we are still in that channel: after a switch, a late
 *  push for the old room must not tear down the new one. */
export function isKickedFromCurrentVoice(raw: unknown, currentChannelId: string | null): boolean {
  const channelId = (raw as { channel_id?: unknown } | null)?.channel_id;
  return typeof channelId === "string" && channelId === currentChannelId;
}
