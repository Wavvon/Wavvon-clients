import { hubCall } from "../http";
import type {
  EventSubscription,
  OutgoingWebhookCreatedResult,
  OutgoingWebhookDelivery,
  OutgoingWebhookSummary,
} from "../../types";

export async function adminListOutgoingWebhooks(): Promise<OutgoingWebhookSummary[]> {
  return hubCall((rest) => rest.GET("/admin/outgoing-webhooks"));
}

export async function adminCreateOutgoingWebhook(
  url: string,
  displayName: string | null,
): Promise<OutgoingWebhookCreatedResult> {
  return hubCall((rest) =>
    rest.POST("/admin/outgoing-webhooks", { body: { url, display_name: displayName } }),
  );
}

export async function adminUpdateOutgoingWebhook(
  id: string,
  patch: { url?: string; display_name?: string; active?: boolean },
): Promise<void> {
  await hubCall((rest) =>
    rest.PATCH("/admin/outgoing-webhooks/{id}", { params: { path: { id } }, body: patch }),
  );
}

export async function adminDeleteOutgoingWebhook(id: string): Promise<void> {
  await hubCall((rest) => rest.DELETE("/admin/outgoing-webhooks/{id}", { params: { path: { id } } }));
}

export async function adminSetOutgoingWebhookSubscriptions(
  id: string,
  subscriptions: EventSubscription[],
): Promise<{ count: number }> {
  return hubCall((rest) =>
    rest.PUT("/admin/outgoing-webhooks/{id}/subscriptions", {
      params: { path: { id } },
      body: { subscriptions },
    }),
  );
}

export async function adminGetOutgoingWebhookSubscriptions(
  id: string,
): Promise<EventSubscription[]> {
  return hubCall((rest) =>
    rest.GET("/admin/outgoing-webhooks/{id}/subscriptions", { params: { path: { id } } }),
  );
}

export async function adminRotateOutgoingWebhookSecret(id: string): Promise<{ secret: string }> {
  return hubCall((rest) =>
    rest.POST("/admin/outgoing-webhooks/{id}/rotate-secret", { params: { path: { id } } }),
  );
}

export async function adminEnableOutgoingWebhook(id: string): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/admin/outgoing-webhooks/{id}/enable", { params: { path: { id } } }),
  );
}

export interface ListDeliveriesParams {
  limit?: number;
  /** The id of the last delivery of the previous page. */
  cursor?: string;
  eventType?: string;
  success?: boolean;
}

export async function adminListOutgoingWebhookDeliveries(
  id: string,
  params: ListDeliveriesParams = {},
): Promise<OutgoingWebhookDelivery[]> {
  return hubCall((rest) =>
    rest.GET("/admin/outgoing-webhooks/{id}/deliveries", {
      params: {
        path: { id },
        query: {
          limit: params.limit ?? undefined,
          cursor: params.cursor || undefined,
          event_type: params.eventType || undefined,
          success: params.success ?? undefined,
        },
      },
    }),
  );
}
