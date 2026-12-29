/** The first of `hubs` where the reader may read `channelId`. A link to a
 *  message names the hub it was copied on; in an allied channel another hub of
 *  the reader's may show the same one. */
export async function hubOfChannel<H>(
  hubs: H[],
  channelId: string,
  permissionsOn: (hub: H, channelId: string) => Promise<{ permissions: string[]; is_owner?: boolean }>,
): Promise<H | undefined> {
  const reads = await Promise.all(hubs.map((h) =>
    permissionsOn(h, channelId).then((p) => !!p.is_owner || p.permissions.includes("messages.read"), () => false)));
  return hubs[reads.indexOf(true)];
}
