import { invoke } from "@tauri-apps/api/core";
import type { SavedWidget, WidgetActions } from "@wavvon/ui";

// The shell reports a refusal as "<status>:<body>"; the section shows the body.
async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (e) {
    throw new Error(String(e).replace(/^\d{3}:/, ""));
  }
}

const widgetCalls: Omit<WidgetActions, "layout"> = {
  list: () => call<SavedWidget[]>("widget_list"),
  create: (input) => call<SavedWidget>("widget_create", { body: input }),
  update: (id, input) => call<SavedWidget>("widget_update", { id, body: input }),
  remove: async (id) => { await call<null>("widget_remove", { id }); },
  preview: (input) => call<string>("widget_preview", { body: input }),
};

// Two fixed objects, not one built per render: the section reloads whenever
// its actions object changes.
export const widgetActions: WidgetActions = { ...widgetCalls, layout: true };
export const widgetActionsOldHub: WidgetActions = { ...widgetCalls, layout: false };
