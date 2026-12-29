import { hubCall } from "../http";
import type { HubIcon } from "@wavvon/ui";

export type { HubIcon };

// Hub SVG icon library (MANAGE_HUB_ICONS to write).
export async function listHubIcons(): Promise<HubIcon[]> {
  return (await hubCall((rest) => rest.GET("/hub/icons"))) as HubIcon[];
}

export async function createHubIcon(name: string, svgContent: string): Promise<HubIcon> {
  return (await hubCall((rest) => rest.POST("/hub/icons", { body: { name, svg_content: svgContent } }))) as HubIcon;
}

export async function renameHubIcon(iconId: string, name: string): Promise<void> {
  await hubCall((rest) => rest.PATCH("/hub/icons/{icon_id}", { params: { path: { icon_id: iconId } }, body: { name } }));
}

export async function deleteHubIcon(iconId: string): Promise<void> {
  await hubCall((rest) => rest.DELETE("/hub/icons/{icon_id}", { params: { path: { icon_id: iconId } } }));
}
