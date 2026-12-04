import type { CrestPolicy } from "@wavvon/ui";
import { hubFetch } from "../http";

export async function getCrestPolicy(): Promise<CrestPolicy> {
  return (await (await hubFetch("/admin/crest/policy")).json()) as CrestPolicy;
}

export async function saveCrestPolicy(policy: CrestPolicy): Promise<void> {
  await hubFetch("/admin/crest/policy", { method: "PUT", body: JSON.stringify(policy) });
}
