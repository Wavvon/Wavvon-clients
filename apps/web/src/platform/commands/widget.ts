import { hubFetch } from "../http";
import type { SavedWidget, WidgetInput } from "@wavvon/ui";

export async function listWidgets(): Promise<SavedWidget[]> {
  return (await hubFetch("/admin/widgets")).json() as Promise<SavedWidget[]>;
}

export async function createWidget(input: WidgetInput): Promise<SavedWidget> {
  const res = await hubFetch("/admin/widgets", { method: "POST", body: JSON.stringify(input) });
  return res.json() as Promise<SavedWidget>;
}

export async function updateWidget(id: string, input: WidgetInput): Promise<SavedWidget> {
  const res = await hubFetch(`/admin/widgets/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(input) });
  return res.json() as Promise<SavedWidget>;
}

export async function deleteWidget(id: string): Promise<void> {
  await hubFetch(`/admin/widgets/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function previewWidget(input: WidgetInput): Promise<string> {
  const res = await hubFetch("/admin/widgets/preview", { method: "POST", body: JSON.stringify(input) });
  return res.text();
}
