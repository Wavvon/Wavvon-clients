import { hubCall } from "../http";
import type { AllianceEmoji, HubEmoji } from "@wavvon/ui";

export async function listHubEmojis(): Promise<HubEmoji[]> {
  return (await hubCall((rest) => rest.GET("/emojis"))) as HubEmoji[];
}

export async function listAllianceEmojis(allianceId: string): Promise<AllianceEmoji[]> {
  return hubCall((rest) => rest.GET("/alliances/{alliance_id}/emojis", { params: { path: { alliance_id: allianceId } } }));
}

export async function uploadHubEmoji(name: string, mime: string, dataB64: string): Promise<void> {
  await hubCall((rest) => rest.POST("/admin/emojis", { body: { name, mime, data_b64: dataB64 } }));
}

/** `content.edit`; 409 `name_taken` when another emoji has the name. */
export async function renameHubEmoji(id: string, name: string): Promise<void> {
  await hubCall((rest) => rest.PATCH("/admin/emojis/{id}", { params: { path: { id } }, body: { name } }));
}

export async function deleteHubEmoji(id: string): Promise<void> {
  await hubCall((rest) => rest.DELETE("/admin/emojis/{id}", { params: { path: { id } } }));
}
