import { describe, it, expect, vi } from "vitest";
import { testLogin } from "./testKeys";
import { hubClient, loginToHub } from "../commands/hubAuth";

const HUB = "https://hub.example";
const FARM = "https://hub.example/farm";

// Every device now holds a subkey cert (identity-control.md §2), and a farm
// cannot resolve a subkey: a farm-hosted hub is signed in to directly, so a
// device is never seated at the farm as a stranger.
describe("login at a farm-hosted hub", () => {
  it("authenticates at the hub itself, not at the farm /info names", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      calls.push(`${input instanceof Request ? input.method : init?.method ?? "GET"} ${url}`);
      if (url === `${HUB}/info`) return new Response(JSON.stringify({ public_key: "hub-pk", farm_url: FARM }), { status: 200 });
      if (url.endsWith("/auth/challenge")) {
        return new Response(JSON.stringify({ challenge: "ab".repeat(32), scheme: "tagged-v1" }), { status: 200 });
      }
      if (url.endsWith("/auth/verify")) return new Response(JSON.stringify({ token: "t" }), { status: 200 });
      return new Response(null, { status: 204 });
    }));
    await expect(loginToHub(hubClient({ hubUrl: HUB, identity: testLogin(), inviteCode: "a/b" }))).resolves.toMatchObject({ token: "t" });
    expect(calls).toContain(`POST ${HUB}/auth/verify`);
    expect(calls.some((c) => c.includes("/farm/"))).toBe(false);
    vi.unstubAllGlobals();
  });
});
