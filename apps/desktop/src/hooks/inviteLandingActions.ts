import { invoke } from "@tauri-apps/api/core";
import type { HubLanding } from "@wavvon/core";
import { dataOrNull, publicHub, readDisclosures, type InviteLandingActions } from "@wavvon/ui";
import { readInfo } from "../utils/publicHub";

export function makeInviteLandingActions(hubUrl: string): InviteLandingActions {
  const base = hubUrl.replace(/\/+$/, "");
  const patch = (body: object) => invoke("sticker_api", { method: "PATCH", path: "/hub", body }).then(() => {});
  return {
    load: async () => {
      const [s, info, crest] = (await Promise.all([
        invoke("sticker_api", { method: "GET", path: "/hub/settings", body: null }),
        readInfo(hubUrl),
        dataOrNull(() => publicHub(hubUrl).GET("/crest")),
      ])) as [{ landing?: HubLanding }, { spoken_languages?: string[]; description?: string | null; created_at?: number }, { member_count_approx?: number; online_count?: number } | null];
      return {
        // The path never changes, so a fresh query keeps a replaced image out of the cache.
        imageUrl: s.landing?.image ? `${base}${s.landing.image}?v=${Date.now()}` : null,
        colors: s.landing?.colors ?? null,
        languages: info.spoken_languages ?? [],
        description: info.description ?? null,
        createdAt: info.created_at ?? null,
        memberCountApprox: crest?.member_count_approx ?? null,
        onlineCount: crest?.online_count ?? null,
        disclosures: readDisclosures(info),
      };
    },
    saveImage: (dataUrl) => patch({ landing_image: dataUrl }),
    saveColors: (colors) => patch({ landing_colors: colors ?? [] }),
    saveLanguages: (codes) => patch({ spoken_languages: codes }),
  };
}
