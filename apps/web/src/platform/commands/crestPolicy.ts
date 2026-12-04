import type { CrestEditorActions, CrestPolicy, OwnCrest } from "@wavvon/ui";
import { hubFetch } from "../http";
import { activeSession } from "../session";

export async function getCrestPolicy(): Promise<CrestPolicy> {
  return (await (await hubFetch("/admin/crest/policy")).json()) as CrestPolicy;
}

export async function saveCrestPolicy(policy: CrestPolicy): Promise<void> {
  await hubFetch("/admin/crest/policy", { method: "PUT", body: JSON.stringify(policy) });
}

/** This hub's own crest, its level images made absolute for an <img>. */
export async function getOwnCrest(): Promise<OwnCrest> {
  const base = activeSession().hub_url.replace(/\/+$/, "");
  const crest = (await (await hubFetch("/crest")).json()) as OwnCrest;
  return { ...crest, levels: crest.levels.map((l) => ({ ...l, image_url: l.image_url ? base + l.image_url : l.image_url })) };
}

export async function saveOwnCrest(crest: Parameters<CrestEditorActions["save"]>[0]): Promise<void> {
  await hubFetch("/admin/crest", { method: "PUT", body: JSON.stringify(crest) });
}
