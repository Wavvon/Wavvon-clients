import { HubError, HubUnavailableError } from "@wavvon/sdk";
import i18n from "@wavvon/i18n";
import type { WavvonClient } from "@wavvon/sdk";
import { clientForToken, type SessionClientOptions } from "./hubClients";
import { activeSession } from "./session";

export class HubApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = "HubApiError";
  }
}

// A hub-side per-account list (dm-blocks) 404s or
// 403s when the account being managed (via hubFetchAs — see
// platform/hubFetchAs.ts) has never joined the active hub. Sections managing
// a non-active account use this to show a friendly "not a member" notice
// instead of a raw error string.
export function isNotMemberError(e: unknown): boolean {
  return e instanceof HubApiError && (e.status === 403 || e.status === 404);
}

// Default ceiling for a single network request. Without this a call to an
// unreachable host (a mistyped hub address, a down discovery service) hangs
// indefinitely and the UI is stuck on a spinner; with it the caller gets a
// clear "unreachable" error to surface.
export const DEFAULT_FETCH_TIMEOUT_MS = 10000;

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** Why nothing answered. A browser turns any text into a host (spaces become
 *  `%20`), so a name that is not an address has to be told apart here. */
function unreachable(url: string): Error {
  const host = hostOf(url);
  return new Error(/[%\s]/.test(host) ? i18n.t("errors.not_a_hub_address") : i18n.t("errors.could_not_reach", { host }));
}

// fetch() with a timeout that turns "host unreachable / hung" into a clear,
// user-presentable Error instead of an indefinite pending promise. If the
// caller passes its own AbortSignal it is respected (and not overridden).
export async function fetchWithTimeout(
  url: string,
  init?: RequestInit,
  timeoutMs = DEFAULT_FETCH_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: init?.signal ?? controller.signal });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError" && controller.signal.aborted) {
      throw new Error(i18n.t("errors.timed_out_reaching", { host: hostOf(url) }));
    }
    if (e instanceof TypeError) {
      // Browser network failure (DNS, refused, CORS, offline).
      throw unreachable(url);
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// Safety net for version skew, the backstop behind capability advertising
// (decisions.md). Capabilities are the primary mechanism — this catches the
// feature whose author forgot to gate it, so the user reads "this hub is
// older" instead of a bare "Not Found".
//
// The signal is precise, not a guess about 404 in general: the hub answers an
// unrouted path with exactly this body (web_client.rs, the non-HTML branch of
// the SPA fallback), while every handler's own 404 carries a real message
// ("Channel not found", …). Matching the body rather than the status is what
// keeps "this endpoint does not exist here" distinct from "this thing does not
// exist here" — including for isNotMemberError, which reads 404 as the latter.
const UNROUTED_404_BODY = "Not Found";

function throwForStatus(status: number, statusText: string, url: string, text: string): never {
  if (import.meta.env.DEV && status >= 400 && status < 500) {
    console.warn(`[hubFetch] ${status} ${url} — ${text || statusText}`);
  }
  if (status === 404 && (text === UNROUTED_404_BODY || text === "")) {
    throw new HubApiError(
      404,
      "This hub doesn't support that yet — it's running an older version.",
    );
  }
  throw new HubApiError(status, text || statusText);
}

async function checkResponse(res: Response): Promise<Response> {
  if (!res.ok) throwForStatus(res.status, res.statusText, res.url, await res.text().catch(() => ""));
  return res;
}

/**
 * Runs an SDK call and keeps the app's error contract: a hub that answered is a
 * HubApiError with its status; a 429 or 5xx that outlasted the retry budget
 * keeps its status; an unreachable hub or a timeout reads as it always did.
 * `olderHub` words an unrouted 404 as an older hub, as the reads that went
 * through fetch did.
 */
export async function asHubApiError<T>(
  hubUrl: string,
  run: () => Promise<T>,
  olderHub = false,
): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof HubError) {
      if (olderHub) throwForStatus(e.status, "", hubUrl, e.body);
      throw new HubApiError(e.status, e.body);
    }
    if (e instanceof HubUnavailableError) {
      if (e.lastStatus !== undefined) throw new HubApiError(e.lastStatus, e.lastBody || e.message);
      if (((e as { cause?: { name?: string } }).cause)?.name === "TimeoutError") {
        throw new Error(i18n.t("errors.timed_out_reaching", { host: hostOf(hubUrl) }));
      }
      throw unreachable(hubUrl);
    }
    throw e;
  }
}

// Authenticated fetch against an explicit hub + token — the shared core
// behind both hubFetch (active session) and hubFetchAs (a non-active local
// account's background-acquired token; see platform/hubFetchAs.ts). The request
// goes through the hub's SDK client: bearer, reads retried, writes retried only
// on a 429, one re-login on a 401.
export async function hubFetchWithToken(
  hub_url: string,
  token: string,
  path: string,
  init?: RequestInit,
  who?: SessionClientOptions,
): Promise<Response> {
  const client = await clientForToken(hub_url, token, who);
  const headers: Record<string, string | null> = { ...(init?.headers as Record<string, string>) };
  const body = init?.body ?? undefined;
  if (typeof body === "string") headers["Content-Type"] = "application/json";
  else if (body !== undefined && !(body instanceof FormData)) headers["Content-Type"] ??= null;

  let refusal: string | undefined;
  const { response } = await asHubApiError(hub_url, () =>
    client.rest.request((init?.method ?? "GET") as never, path as never, {
      headers,
      body: body as never,
      bodySerializer: (b: unknown) => b as BodyInit,
      parseAs: "stream",
      middleware: [
        {
          onResponse: async ({ response: res }: { response: Response }) => {
            if (!res.ok) refusal = await res.clone().text().catch(() => "");
          },
        },
      ],
    } as never),
  );
  if (!response.ok) throwForStatus(response.status, response.statusText, response.url, refusal ?? "");
  return response;
}

type HubRest = WavvonClient["rest"];
type RestResult<T> = { data?: T; error?: unknown; response: Response };

/**
 * One typed operation of the SDK against the active hub, with hubFetch's
 * error texts: `run` gets the session's REST client and returns its
 * `rest.GET(...)` (or POST, PUT, ...) result; a refusal throws the HubApiError
 * hubFetch would have thrown for the same answer.
 */
export async function hubCall<T>(run: (rest: HubRest) => Promise<RestResult<T>>): Promise<T> {
  const { hub_url, token } = activeSession();
  return hubCallWithToken(hub_url, token, run);
}

/** `hubCall` against an explicit hub and token. */
export async function hubCallWithToken<T>(
  hub_url: string,
  token: string,
  run: (rest: HubRest) => Promise<RestResult<T>>,
  who?: SessionClientOptions,
): Promise<T> {
  const client = await clientForToken(hub_url, token, who);
  const { data, error, response } = await asHubApiError(hub_url, () => run(client.rest));
  if (!response.ok) {
    const text = typeof error === "string" ? error : error === undefined ? "" : JSON.stringify(error);
    throwForStatus(response.status, response.statusText, response.url, text);
  }
  return data as T;
}

// Authenticated fetch against the active hub.
export async function hubFetch(
  path: string,
  init?: RequestInit,
): Promise<Response> {
  const { hub_url, token } = activeSession();
  return hubFetchWithToken(hub_url, token, path, init);
}

// Unauthenticated fetch to any URL (used during hub add).
export async function rawFetch(url: string, init?: RequestInit): Promise<Response> {
  const headers: Record<string, string> = {
    ...(init?.headers as Record<string, string>),
  };
  if (init?.body && typeof init.body === "string") {
    headers["Content-Type"] = "application/json";
  }
  const res = await fetchWithTimeout(url, { ...init, headers });
  return checkResponse(res);
}
