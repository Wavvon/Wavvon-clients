import { invoke } from "@tauri-apps/api/core";
import type { CrestPolicy, CrestPolicyActions } from "@wavvon/ui";

export function crestPolicyActionsFor(): CrestPolicyActions {
  return {
    get: () => invoke<CrestPolicy>("sticker_api", { method: "GET", path: "/admin/crest/policy", body: null }),
    save: async (policy) => {
      await invoke("sticker_api", { method: "PUT", path: "/admin/crest/policy", body: policy });
    },
  };
}
