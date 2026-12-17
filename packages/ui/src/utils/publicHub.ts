import { hubInfo, publicClient } from "@wavvon/sdk";

/** What a person waiting on a screen tolerates for one read of a hub. */
export const PUBLIC_READ_TIMEOUT_MS = 10_000;

/** One attempt, bounded: a read that fails must fail quickly, the screen has its own fallback. */
const once = (timeoutMs: number) => ({ retry: { maxAttempts: 1, timeoutMs } });

/** A hub's session-less routes through the SDK, without its retry. */
export function publicHub(hubUrl: string, timeoutMs = PUBLIC_READ_TIMEOUT_MS) {
  return publicClient(hubUrl, once(timeoutMs));
}

/** `GET /info`, read afresh; throws the SDK's `HubError` or `HubUnavailableError`. */
export function fetchHubInfo(hubUrl: string, timeoutMs = PUBLIC_READ_TIMEOUT_MS) {
  return hubInfo(hubUrl, once(timeoutMs));
}

/** `GET /info` as null when the hub does not answer. */
export function tryHubInfo(hubUrl: string, timeoutMs = PUBLIC_READ_TIMEOUT_MS) {
  return fetchHubInfo(hubUrl, timeoutMs).catch(() => null);
}

/** The data of an openapi-fetch result; null for a refusal (a 404 included) or a failure. */
type FetchResult<T> = { data?: T; response: Response };

export async function dataOrNull<T>(run: () => Promise<FetchResult<T>>) {
  try {
    const r = await run();
    return r.response.ok ? (r.data ?? null) : null;
  } catch {
    return null;
  }
}
