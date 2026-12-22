import i18n from "@wavvon/i18n";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { setSession, setActiveHubId, resetHubSessions, getSession } from "../session";
import { hubCall, HubApiError } from "../http";
import { stubFetch, clientFor } from "./fetchStub";

const HUB_URL = "https://hub.example";
const HUB_ID = "hub-pub-key";

const store = new Map<string, string>();
const storage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};

beforeEach(async () => {
  store.clear();
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("sessionStorage", storage);
  resetHubSessions();
  setSession(HUB_ID, {
    hub_id: HUB_ID,
    hub_url: HUB_URL,
    hub_pubkey: HUB_ID,
    hub_name: "Hub",
    hub_icon: null,
    token: "tok",
    ws: null,
  });
  setActiveHubId(HUB_ID);
  await clientFor(HUB_URL, "tok");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("hubCall through the SDK client", () => {
  it("sends the session's bearer token and the body as JSON", async () => {
    const mock = stubFetch(vi.fn(async (_u: string, _i?: RequestInit) => json({ ok: true })));
    const data = await hubCall((rest) =>
      rest.POST("/channels/{channel_id}/messages", { params: { path: { channel_id: "c1" } }, body: { content: "hi" } }),
    );

    expect(data).toEqual({ ok: true });
    const [url, init] = mock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${HUB_URL}/channels/c1/messages`);
    const headers = new Headers(init.headers);
    expect(headers.get("Authorization")).toBe("Bearer tok");
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(init.body).toBe(JSON.stringify({ content: "hi" }));
  });

  it("encodes a query value", async () => {
    const mock = stubFetch(vi.fn(async (_u: string) => json([])));
    await hubCall((rest) => rest.GET("/users", { params: { query: { limit: 500, cursor: "a/b" } } }));
    expect(mock.mock.calls[0][0]).toBe(`${HUB_URL}/users?limit=500&cursor=a%2Fb`);
  });

  it("reports a hub's refusal as a HubApiError with its words", async () => {
    stubFetch(vi.fn(async () => new Response("Channel not found", { status: 404 })));
    const err = await hubCall((rest) => rest.GET("/channels/{channel_id}/messages", { params: { path: { channel_id: "x" } } })).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HubApiError);
    expect(err).toMatchObject({ status: 404, message: "Channel not found" });
  });

  it("tells an unrouted path from a missing thing", async () => {
    stubFetch(vi.fn(async () => new Response("Not Found", { status: 404 })));
    await expect(hubCall((rest) => rest.GET("/channels"))).rejects.toMatchObject({
      status: 404,
      message: i18n.t("errors.hub_too_old"),
    });
  });

  it("retries a read that met a 503 and returns the answer", async () => {
    vi.useFakeTimers();
    let calls = 0;
    stubFetch(vi.fn(async () => (++calls === 1 ? new Response("down", { status: 503 }) : json([1]))));
    const pending = hubCall((rest) => rest.GET("/channels"));
    await vi.advanceTimersByTimeAsync(5000);
    expect(await pending).toEqual([1]);
    expect(calls).toBe(2);
  });

  it("does not repeat a write after a 5xx, and does not call it an answer", async () => {
    let calls = 0;
    stubFetch(vi.fn(async () => (++calls, new Response("boom", { status: 502 }))));
    const err = await hubCall((rest) =>
      rest.POST("/channels/{channel_id}/messages", { params: { path: { channel_id: "c" } }, body: { content: "x" } }),
    ).catch((e: unknown) => e);
    expect(calls).toBe(1);
    expect(err).toBeInstanceOf(HubApiError);
    expect((err as HubApiError).status).toBe(502);
  });

  it("repeats a write that was rate limited", async () => {
    vi.useFakeTimers();
    let calls = 0;
    stubFetch(vi.fn(async () => (++calls === 1 ? new Response("slow down", { status: 429 }) : json({ id: "m" }, 201))));
    const pending = hubCall((rest) =>
      rest.POST("/channels/{channel_id}/messages", { params: { path: { channel_id: "c" } }, body: { content: "x" } }),
    );
    await vi.advanceTimersByTimeAsync(5000);
    expect(await pending).toEqual({ id: "m" });
    expect(calls).toBe(2);
  });

  it("gives up on a hub that never answers as an unreachable hub, not an empty answer", async () => {
    vi.useFakeTimers();
    stubFetch(vi.fn(async () => {
      throw new TypeError("network");
    }));
    const pending = hubCall((rest) => rest.GET("/channels")).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(60_000);
    const err = await pending;
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(HubApiError);
  });

  it("logs in again on a 401 and keeps the renewed token for the next call and the saved session", async () => {
    const seen: string[] = [];
    stubFetch(vi.fn(async (url: string, init?: RequestInit) => {
      if (url === `${HUB_URL}/info`) return json({ public_key: HUB_ID });
      if (url === `${HUB_URL}/auth/challenge`) return json({ challenge: "ab".repeat(32), scheme: "tagged-v1" });
      if (url === `${HUB_URL}/auth/verify`) return json({ token: "fresh", scope: "member" });
      const auth = new Headers(init?.headers).get("Authorization") ?? "";
      seen.push(auth);
      return auth === "Bearer fresh" ? json({ ok: true }) : new Response("expired", { status: 401 });
    }));

    expect(await hubCall((rest) => rest.GET("/me"))).toEqual({ ok: true });
    expect(seen).toEqual(["Bearer tok", "Bearer fresh"]);
    expect(getSession(HUB_ID)?.token).toBe("fresh");

    await hubCall((rest) => rest.GET("/me"));
    expect(seen[seen.length - 1]).toBe("Bearer fresh");
    expect(seen).toHaveLength(3);
  });
});
