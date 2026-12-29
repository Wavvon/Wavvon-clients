import { ok, HubError, HubUnavailableError } from "@wavvon/sdk";
import { fetchHubInfo, publicHub } from "@wavvon/ui";

type PublicHub = ReturnType<typeof publicHub>;

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export async function withReadableErrors<T>(hubUrl: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof HubError) throw new Error(e.body || `HTTP ${e.status}`);
    if (e instanceof HubUnavailableError) {
      if ((e as { cause?: { name?: string } }).cause?.name === "TimeoutError") {
        throw new Error(`Timed out reaching ${hostOf(hubUrl)} — it may be offline or unreachable.`);
      }
      throw new Error(`Could not reach ${hostOf(hubUrl)} — check the address and your connection.`);
    }
    throw e;
  }
}

/** One session-less read of a hub through the SDK, failing with the texts the
 *  app's fetch wrapper gave: `run` returns the typed `hub.GET(...)` result. */
export function readPublic<T>(
  hubUrl: string,
  run: (hub: PublicHub) => Promise<{ data?: unknown; error?: unknown; response: Response }>,
  timeoutMs?: number,
): Promise<T> {
  return withReadableErrors(hubUrl, async () => ok(await run(publicHub(hubUrl, timeoutMs))) as T);
}

/** `GET /info`; the type is the caller's, the SDK types the documented fields only. */
export function readInfo<T>(hubUrl: string, timeoutMs?: number): Promise<T> {
  return withReadableErrors(hubUrl, async () => (await fetchHubInfo(hubUrl, timeoutMs)) as unknown as T);
}
