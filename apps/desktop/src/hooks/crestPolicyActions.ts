import { invoke } from "@tauri-apps/api/core";
import type { CrestEditorActions, CrestPolicy, CrestPolicyActions, OwnCrest } from "@wavvon/ui";

export function crestPolicyActionsFor(): CrestPolicyActions {
  return {
    get: () => invoke<CrestPolicy>("sticker_api", { method: "GET", path: "/admin/crest/policy", body: null }),
    save: async (policy) => {
      await invoke("sticker_api", { method: "PUT", path: "/admin/crest/policy", body: policy });
    },
  };
}

export function crestEditorActionsFor(hubUrl: string): CrestEditorActions {
  const base = hubUrl.replace(/\/+$/, "");
  return {
    get: async () => {
      const crest = await invoke<OwnCrest>("sticker_api", { method: "GET", path: "/crest", body: null });
      return { ...crest, levels: crest.levels.map((l) => ({ ...l, image_url: l.image_url ? base + l.image_url : l.image_url })) };
    },
    save: async (crest) => {
      await invoke("sticker_api", { method: "PUT", path: "/admin/crest", body: crest });
    },
  };
}
