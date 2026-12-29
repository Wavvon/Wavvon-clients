import { WavvonError, paginate } from "@wavvon/sdk";

/**
 * Walk a hub list endpoint to exhaustion.
 *
 * The hub's list dialect is an array plus `limit` and a keyset `cursor` on the
 * previous page's last row. Everything on the client that reads one of these
 * wants the whole list — a member sidebar, an admin table, a pin panel — so a
 * page is never the answer, and stopping at the page size while saying nothing
 * is the truncation bug pagination was added to fix. The walk is the SDK's
 * `paginate`; this wrapper turns the hub's advertised capabilities into its
 * `supported` gate.
 *
 * `capabilities` is the hub's advertised list, and the `null` in it is
 * load-bearing (see `hubCapabilities`): a hub that predates the endpoint's
 * pagination ignores both parameters and answers with the whole unbounded
 * list, so walking pages against it would re-fetch that same response
 * `maxPages` times and return that many copies of every row. Only take the
 * one-shot branch when the hub has actually said it lacks the capability;
 * unknown pages instead, which is correct against a new hub and covered by the
 * pager's repeated-page guard against an old one.
 *
 * Network and hub errors propagate: a failed page is never a short list. Only
 * the pager's own two give-ups (the page cap, a hub that ignores the cursor)
 * return what was gathered, with a warning — the SDK throws there, but this
 * client has always shown a long list over none, and the callers are admin
 * tables and the member roster where a partial list is the better failure.
 */
export async function fetchAllPages<T>(opts: {
  /** The hub's advertised capabilities — null when we have never asked it. */
  capabilities: string[] | null;
  /** The capability string that says this endpoint honours limit + cursor. */
  capability: string;
  pageSize: number;
  maxPages: number;
  /** The cursor value carried by a row — the field the keyset is built on. */
  cursorOf: (row: T) => string | undefined;
  /** Issue one request. `params` is null for the un-paged first call. */
  fetchPage: (params: URLSearchParams | null) => Promise<T[]>;
  /** Endpoint name, for the warnings. */
  label: string;
}): Promise<T[]> {
  const paged = !opts.capabilities || opts.capabilities.includes(opts.capability);
  const all: T[] = [];
  try {
    for await (const row of paginate<T>(
      (cursor, limit) => {
        if (!paged) return opts.fetchPage(null);
        const params = new URLSearchParams({ limit: String(limit) });
        if (cursor) params.set("cursor", cursor);
        return opts.fetchPage(params);
      },
      (row) => opts.cursorOf(row) ?? "",
      opts.pageSize,
      { supported: paged, maxPages: opts.maxPages },
    )) {
      all.push(row);
    }
  } catch (e) {
    if (e instanceof WavvonError && e.constructor === WavvonError) {
      console.warn(`${opts.label}: ${e.message} (${all.length} rows)`);
      return all;
    }
    throw e;
  }
  return all;
}

/** The hub clamps every one of these lists to 500. */
export const LIST_PAGE_SIZE = 500;

// 20k rows is more than any of these lists is expected to hold, and
// the cap only exists so a server that stops advancing the cursor cannot spin
// here forever. Raise it if a real hub ever gets that far.
export const LIST_MAX_PAGES = 40;

/** The capability gating limit + cursor on the lists paged in 2026-09. */
export const LIST_CURSOR_CAP = "list.cursor.lists";

/** The capability gating limit + cursor on the admin lists that grow with the hub. */
export const LIST_CURSOR_ADMIN_CAP = "list.cursor.admin";

/** The typed `limit` + `cursor` query for one page; undefined for the un-paged call. */
export function pageQuery(params: URLSearchParams | null): { limit: number; cursor?: string } | undefined {
  if (!params) return undefined;
  return { limit: Number(params.get("limit")), cursor: params.get("cursor") ?? undefined };
}
