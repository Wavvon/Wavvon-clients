import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const reauthorizeHub = vi.fn<() => Promise<void>>();
const socket = { isOpen: () => false, isRetrying: () => false };
let session: { ws: typeof socket } | undefined;

vi.mock("@platform", () => ({
  HubApiError: class extends Error {
    constructor(public status: number, message: string) { super(message); }
  },
  reauthorizeHub: () => reauthorizeHub(),
  getSession: () => session,
}));

import { HubApiError } from "@platform";
import { useWsHandlers, type UseWsHandlersParams } from "./useWsHandlers";

const loadHubData = vi.fn(async () => {});

function handlers() {
  let got!: ReturnType<typeof useWsHandlers>["stableHandlers"];
  const params = {
    activeHubIdRef: { current: "hub" },
    loadHubDataRef: { current: loadHubData },
  } as unknown as UseWsHandlersParams;
  renderToStaticMarkup(createElement(() => {
    got = useWsHandlers(params).stableHandlers;
    return null;
  }));
  return got;
}

const apiError = (status: number, message: string) =>
  new (HubApiError as unknown as new (s: number, m: string) => Error)(status, message);

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  session = { ws: socket };
  socket.isRetrying = () => false;
  reauthorizeHub.mockReset();
  loadHubData.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("signing in again after the hub closed the socket", () => {
  it.each([
    ["a ban", 403, "User is banned"],
    ["a rate limit", 429, "Rate limit exceeded"],
  ])("tries again later after %s, and loads the hub once let in", async (_why, status, message) => {
    reauthorizeHub.mockRejectedValueOnce(apiError(status, message)).mockResolvedValue(undefined);
    handlers().onReauthNeeded?.("hub");
    await vi.advanceTimersByTimeAsync(29_000);
    expect(reauthorizeHub).toHaveBeenCalledTimes(1);
    loadHubData.mockClear();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(reauthorizeHub).toHaveBeenCalledTimes(2);
    expect(loadHubData).toHaveBeenCalledTimes(1);
  });

  it("leaves the pace to a socket that is still reconnecting", async () => {
    socket.isRetrying = () => true;
    reauthorizeHub.mockRejectedValue(apiError(502, "bad gateway"));
    const h = handlers();
    h.onReauthNeeded?.("hub");
    await vi.advanceTimersByTimeAsync(8_000);
    h.onReauthNeeded?.("hub");
    expect(reauthorizeHub).toHaveBeenCalledTimes(2);
  });

  it("stops once the hub is gone from the list", async () => {
    reauthorizeHub.mockImplementation(async () => { session = undefined; throw new Error("hub_reinstalled"); });
    handlers().onReauthNeeded?.("hub");
    await vi.advanceTimersByTimeAsync(120_000);
    expect(reauthorizeHub).toHaveBeenCalledTimes(1);
  });
});
