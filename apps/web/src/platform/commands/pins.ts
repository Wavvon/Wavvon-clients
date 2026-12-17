import { hubCall } from "../http";
import { activeHubCapabilities } from "../session";
import { fetchAllPages, LIST_CURSOR_CAP, LIST_MAX_PAGES, LIST_PAGE_SIZE, pageQuery } from "./paged";
import type { PinnedMessage } from "@shared/types";

export async function pinMessage(channelId: string, messageId: string): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/channels/{channel_id}/pins/{message_id}", {
      params: { path: { channel_id: channelId, message_id: messageId } },
    }),
  );
}

export async function unpinMessage(channelId: string, messageId: string): Promise<void> {
  await hubCall((rest) =>
    rest.DELETE("/channels/{channel_id}/pins/{message_id}", {
      params: { path: { channel_id: channelId, message_id: messageId } },
    }),
  );
}

export async function getPins(channelId: string): Promise<PinnedMessage[]> {
  return fetchAllPages<PinnedMessage>({
    capabilities: activeHubCapabilities(),
    capability: LIST_CURSOR_CAP,
    pageSize: LIST_PAGE_SIZE,
    maxPages: LIST_MAX_PAGES,
    cursorOf: (p) => p.message_id,
    fetchPage: async (params) =>
      (await hubCall((rest) =>
        rest.GET("/channels/{channel_id}/pins", {
          params: { path: { channel_id: channelId }, query: pageQuery(params) },
        }),
      )) as unknown as PinnedMessage[],
    label: "getPins",
  });
}
