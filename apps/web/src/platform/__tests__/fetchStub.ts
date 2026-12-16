import { vi } from "vitest";
import { clientForToken } from "../hubClients";

export const TEST_IDENTITY = { seed_hex: "ab".repeat(32), security_nonce: 0, security_level: 0 };

type Handler = (url: string, init?: RequestInit) => unknown;

// The SDK hands fetch a Request; the suites assert on (url, init). The adapter
// converts at the boundary so the mocks keep seeing what they always saw.
async function toUrlInit(input: RequestInfo | URL, init?: RequestInit): Promise<[string, RequestInit | undefined]> {
  if (!(input instanceof Request)) return [String(input), init];
  const body = input.method === "GET" || input.method === "HEAD" ? undefined : await input.clone().text();
  const headers: Record<string, string> = {};
  input.headers.forEach((v, k) => {
    headers[k === "authorization" ? "Authorization" : k === "content-type" ? "Content-Type" : k] = v;
  });
  return [input.url, { method: input.method, headers, body: body || undefined }];
}

export function adaptFetch<F extends Handler>(handler: F): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const [url, merged] = await toUrlInit(input, init);
    return handler(url, merged);
  }) as typeof fetch;
}

/** Stubs global fetch with a handler that sees `(url, init)`; returns the mock for assertions. */
export function stubFetch<F extends Handler>(handler: F): F {
  const mock = (vi.isMockFunction(handler) ? handler : vi.fn(handler)) as unknown as F;
  vi.stubGlobal("fetch", adaptFetch(mock as Handler));
  return mock;
}

/** Gives a session's token an SDK client, as a join or restore does. */
export function clientFor(hubUrl: string, token: string): Promise<unknown> {
  return clientForToken(hubUrl, token, { identity: TEST_IDENTITY });
}

export function stubFetchWith(response: Response): ReturnType<typeof vi.fn> {
  return stubFetch(vi.fn(async () => response));
}
