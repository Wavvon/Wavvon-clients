import { invoke } from "@tauri-apps/api/core";
import type { CrestEditorActions, CrestPolicy, CrestPolicyActions, OwnCrest } from "@wavvon/ui";

export function crestPolicyActionsFor(): CrestPolicyActions {
  return {
    get: () => invoke<CrestPolicy>("crest_policy_get"),
    save: async (policy) => {
      await invoke("crest_policy_put", { body: policy });
    },
  };
}

export function crestEditorActionsFor(hubUrl: string): CrestEditorActions {
  const base = hubUrl.replace(/\/+$/, "");
  return {
    get: async () => {
      const crest = await invoke<OwnCrest>("crest_get");
      return { ...crest, levels: crest.levels.map((l) => ({ ...l, image_url: l.image_url ? base + l.image_url : l.image_url })) };
    },
    save: async (crest) => {
      await invoke("crest_put", { body: crest });
    },
  };
}
