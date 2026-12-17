import { vi } from "vitest";

/** Answers every fetch from `table` (URL to JSON body, or raw bytes); an unlisted URL is a 404. */
export function serveHub(table: Record<string, unknown>): string[] {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = (input instanceof Request ? input.url : String(input)).replace(/\?.*$/, "");
    asked.push(url);
    const body = table[url];
    if (body === undefined) return new Response("not found", { status: 404 });
    if (body instanceof Uint8Array) return new Response(body as BodyInit);
    return Response.json(body);
  });
  return asked;
}
