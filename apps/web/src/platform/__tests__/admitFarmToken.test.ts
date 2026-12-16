import { describe, it, expect, vi } from "vitest";
import { hubClient, loginToHub } from "../commands/hubAuth";
import { HubApiError } from "../http";

const HUB = "https://hub.example";
const FARM = "https://hub.example/farm";
const closed = () => new Response("This hub requires an invite code", { status: 403 });

function stub(probe: () => Response) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${url}`);
    if (url === `${HUB}/info`) {
      return new Response(JSON.stringify({ public_key: "hub-pk", farm_url: FARM }), { status: 200 });
    }
    if (url.endsWith("/auth/challenge")) {
      return new Response(JSON.stringify({ challenge: "ab".repeat(32), scheme: "tagged-v1" }), { status: 200 });
    }
    if (url.endsWith("/auth/verify")) return new Response(JSON.stringify({ token: "t" }), { status: 200 });
    return url.endsWith("/me") ? probe() : new Response(null, { status: 204 });
  }));
  return calls;
}

const login = (inviteCode?: string) =>
  loginToHub(
    hubClient({
      hubUrl: HUB,
      identity: { seed_hex: "cd".repeat(32), security_nonce: 0, security_level: 0 },
      inviteCode,
    }),
  );

describe("login at a farm", () => {
  it("authenticates at the farm and redeems the invite when the hub refuses a non-member", async () => {
    const calls = stub(closed);
    await login("a/b");
    expect(calls).toContain(`POST ${FARM}/auth/verify`);
    expect(calls.slice(-2)).toEqual([`GET ${HUB}/me`, `POST ${HUB}/join/a%2Fb`]);
  });

  it("spends no invite use on a member", async () => {
    const calls = stub(() => new Response("{}", { status: 200 }));
    await login("code");
    expect(calls.slice(-1)).toEqual([`GET ${HUB}/me`]);
  });

  it("surfaces the refusal as a HubApiError when no invite is held", async () => {
    stub(closed);
    const err = await login().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HubApiError);
    expect((err as HubApiError).message).toMatch(/requires an invite code/);
  });

  it("leaves other failures to the first real request", async () => {
    stub(() => new Response("banned", { status: 403 }));
    await expect(login("code")).resolves.toMatchObject({ token: "t" });
  });
});
