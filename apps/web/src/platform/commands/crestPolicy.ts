import type { CrestEditorActions, CrestPolicy, OwnCrest } from "@wavvon/ui";
import { hubCall } from "../http";
import { activeSession } from "../session";

export async function getCrestPolicy(): Promise<CrestPolicy> {
  return (await hubCall((rest) => rest.GET("/admin/crest/policy"))) as CrestPolicy;
}

export async function saveCrestPolicy(policy: CrestPolicy): Promise<void> {
  await hubCall((rest) => rest.PUT("/admin/crest/policy", { body: policy }));
}

/** This hub's own crest, its level images made absolute for an <img>. */
export async function getOwnCrest(): Promise<OwnCrest> {
  const base = activeSession().hub_url.replace(/\/+$/, "");
  const crest = (await hubCall((rest) => rest.GET("/crest"))) as OwnCrest;
  return { ...crest, levels: crest.levels.map((l) => ({ ...l, image_url: l.image_url ? base + l.image_url : l.image_url })) };
}

export async function saveOwnCrest(crest: Parameters<CrestEditorActions["save"]>[0]): Promise<void> {
  await hubCall((rest) => rest.PUT("/admin/crest", { body: crest }));
}
