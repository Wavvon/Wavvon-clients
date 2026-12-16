import type { LinkPreview } from "@shared/types";
import { hubFetchWithToken } from "../http";

export async function fetchLinkPreview(
  hubUrl: string,
  url: string,
  token: string,
): Promise<LinkPreview> {
  const res = await hubFetchWithToken(hubUrl, token, `/preview?url=${encodeURIComponent(url)}`);
  return res.json() as Promise<LinkPreview>;
}
