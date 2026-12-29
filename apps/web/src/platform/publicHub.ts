import { ok } from "@wavvon/sdk";
import { fetchHubInfo, publicHub } from "@wavvon/ui";
import { asHubApiError, orNotAHub } from "./http";

type PublicHub = ReturnType<typeof publicHub>;

/** One session-less read of a hub through the SDK, failing with the app's own
 *  error texts: `run` returns the typed `hub.GET(...)` result, a refusal
 *  becomes a HubApiError, and `T` is the caller's narrower reading of the body. */
export function readPublic<T>(
  hubUrl: string,
  run: (hub: PublicHub) => Promise<{ data?: unknown; error?: unknown; response: Response }>,
  timeoutMs?: number,
): Promise<T> {
  return asHubApiError(hubUrl, async () => ok(await run(publicHub(hubUrl, timeoutMs))) as T, true);
}

/** `GET /info`; the type is the caller's, the SDK types the documented fields only. */
export function readInfo<T>(hubUrl: string, timeoutMs?: number): Promise<T> {
  return orNotAHub(hubUrl, () => asHubApiError(
    hubUrl,
    async () => (await fetchHubInfo(hubUrl, timeoutMs)) as unknown as T,
    true,
  ));
}
