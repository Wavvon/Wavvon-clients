/** A hub without a public URL answers webhook URLs as a path (`/webhooks/<id>/<token>`);
 *  that only means something against the address this client reaches the hub at. */
export function resolveHubUrl(url: string, hubUrl: string): string {
  if (!url.startsWith("/") || url.startsWith("//") || !hubUrl) return url;
  return hubUrl.replace(/\/+$/, "") + url;
}
