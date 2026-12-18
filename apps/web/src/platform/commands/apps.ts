import type { components } from "@wavvon/sdk";
import { noteAppJoin } from "@wavvon/core";
import { hubCall } from "../http";
import { activeSession } from "../session";
import type { WebhookInfo, WebhookCreatedResult, AdminApp, AppNeed } from "@wavvon/ui";
import type { GameLaunchCard } from "@wavvon/core";

export async function adminListWebhooks(): Promise<WebhookInfo[]> {
  return hubCall((rest) => rest.GET("/admin/webhooks"));
}

export async function adminCreateWebhook(
  channelId: string,
  displayName: string,
  avatarUrl: string | null,
): Promise<WebhookCreatedResult> {
  return hubCall((rest) =>
    rest.POST("/admin/webhooks", {
      body: { channel_id: channelId, display_name: displayName, avatar_url: avatarUrl },
    }),
  );
}

export async function adminRegenerateWebhook(webhookId: string): Promise<WebhookCreatedResult> {
  return hubCall((rest) => rest.PATCH("/admin/webhooks/{id}", { params: { path: { id: webhookId } } }));
}

export async function adminDeleteWebhook(webhookId: string): Promise<void> {
  await hubCall((rest) => rest.DELETE("/admin/webhooks/{id}", { params: { path: { id: webhookId } } }));
}

/** Every program with what it needs (`apps.needs`, roles.manage). */
export async function adminListApps(): Promise<AdminApp[]> {
  return hubCall((rest) => rest.GET("/admin/apps"));
}

export async function adminGrantAppNeed(pubkey: string, need: AppNeed): Promise<AdminApp> {
  return hubCall((rest) =>
    rest.POST("/admin/apps/{pubkey}/needs/grant", { params: { path: { pubkey } }, body: need }),
  );
}

export async function adminGrantAllAppNeeds(pubkey: string): Promise<AdminApp> {
  return hubCall((rest) =>
    rest.POST("/admin/apps/{pubkey}/needs/grant-all", { params: { path: { pubkey } } }),
  );
}

export type AppCommandSummary = components["schemas"]["AppCommandSummary"];

export type AppListEntry = components["schemas"]["AppListEntry"];

/** GET /apps — the apps registered on this hub. Any member may read it; what
 *  it returns is what each app says about itself. */
export async function listApps(): Promise<AppListEntry[]> {
  return hubCall((rest) => rest.GET("/apps"));
}

/** The slash commands offered while typing, flattened across every app. */
export async function listAppCommands(): Promise<
  Array<{ command: string; description: string; app_name: string }>
> {
  const apps = await listApps();
  return apps.flatMap((a) =>
    a.commands.map((c) => ({ command: c.name, description: c.description, app_name: a.name })),
  );
}

/** Joins an app's mini-app / game-modal session. */
export function sendAppJoin(appId: string, channelId: string): void {
  const { ws } = activeSession();
  if (ws) {
    noteAppJoin(appId, channelId);
    ws.send({ type: "app_join", app_id: appId, channel_id: channelId });
  }
}
