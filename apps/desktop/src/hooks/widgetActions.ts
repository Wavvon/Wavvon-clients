import { invoke } from "@tauri-apps/api/core";
import type { SavedWidget, WidgetActions, WidgetInput } from "@wavvon/ui";

// Through the shell's generic hub-settings pass-through, like attachments.
// The shell reports a refusal as "<status>:<body>"; the section shows the body.
async function call<T>(method: string, path: string, body: WidgetInput | null): Promise<T> {
  try {
    return await invoke<T>("sticker_api", { method, path, body });
  } catch (e) {
    throw new Error(String(e).replace(/^\d{3}:/, ""));
  }
}

const widgetCalls: Omit<WidgetActions, "layout"> = {
  list: () => call<SavedWidget[]>("GET", "/admin/widgets", null),
  create: (input) => call<SavedWidget>("POST", "/admin/widgets", input),
  update: (id, input) => call<SavedWidget>("PUT", `/admin/widgets/${encodeURIComponent(id)}`, input),
  remove: async (id) => { await call<null>("DELETE", `/admin/widgets/${encodeURIComponent(id)}`, null); },
  preview: (input) => call<string>("POST", "/admin/widgets/preview", input),
};

// Two fixed objects, not one built per render: the section reloads whenever
// its actions object changes.
export const widgetActions: WidgetActions = { ...widgetCalls, layout: true };
export const widgetActionsOldHub: WidgetActions = { ...widgetCalls, layout: false };
