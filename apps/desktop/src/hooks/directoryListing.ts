import type { HubDirectoryListing } from "@wavvon/ui";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";

/** A hub's key, and what the directory holds for it; `listing` is null when
 *  the directory has never heard of the hub. */
export async function loadHubDirectoryListing(
  directoryUrl: string,
  hubUrl: string,
): Promise<{ hubPubkey: string; listing: HubDirectoryListing | null }> {
  const info = (await (await fetchWithTimeout(`${hubUrl.replace(/\/+$/, "")}/info`)).json()) as { public_key: string };
  const res = await fetchWithTimeout(`${directoryUrl.replace(/\/+$/, "")}/api/hubs/${info.public_key}`);
  // 404 is "not listed yet"; any other failure is not an answer.
  if (res.status === 404) return { hubPubkey: info.public_key, listing: null };
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const l = (await res.json()) as Partial<HubDirectoryListing>;
  return {
    hubPubkey: info.public_key,
    listing: { tags: l.tags ?? [], languages: l.languages ?? [], bio: l.bio ?? "", invite_code: l.invite_code ?? null },
  };
}
