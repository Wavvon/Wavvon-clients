import type { LinkPreview } from "@shared/types";
import { hubCallWithToken } from "../http";

export async function fetchLinkPreview(
  hubUrl: string,
  url: string,
  token: string,
): Promise<LinkPreview> {
  return (await hubCallWithToken(hubUrl, token, (rest) =>
    rest.GET("/preview", { params: { query: { url } } }),
  )) as unknown as LinkPreview;
}
