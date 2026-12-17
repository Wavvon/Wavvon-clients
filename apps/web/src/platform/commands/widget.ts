import { hubCall } from "../http";
import type { SavedWidget, WidgetInput } from "@wavvon/ui";

export async function listWidgets(): Promise<SavedWidget[]> {
  return (await hubCall((rest) => rest.GET("/admin/widgets"))) as SavedWidget[];
}

export async function createWidget(input: WidgetInput): Promise<SavedWidget> {
  return (await hubCall((rest) => rest.POST("/admin/widgets", { body: input }))) as SavedWidget;
}

export async function updateWidget(id: string, input: WidgetInput): Promise<SavedWidget> {
  return (await hubCall((rest) => rest.PUT("/admin/widgets/{id}", { params: { path: { id } }, body: input }))) as SavedWidget;
}

export async function deleteWidget(id: string): Promise<void> {
  await hubCall((rest) => rest.DELETE("/admin/widgets/{id}", { params: { path: { id } } }));
}

export async function previewWidget(input: WidgetInput): Promise<string> {
  return (await hubCall((rest) => rest.POST("/admin/widgets/preview", { body: input, parseAs: "text" }))) as string;
}
