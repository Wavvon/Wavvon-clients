import { beforeEach, describe, expect, it, vi } from "vitest";

const loginToHub = vi.hoisted(() => vi.fn());
vi.mock("../hubClients", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loginIdentity: async () => ({}),
}));
vi.mock("../../identity/store", async (importOriginal) => ({ ...(await importOriginal<object>()), loadIdentity: async () => ({}) }));
vi.mock("../commands/hubAuth", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  hubClient: () => ({}),
  readHubInfo: async () => ({}),
  loginToHub,
}));

import { reauthorizeHub } from "../commands/hubs";
import { getSession, resetHubSessions, setSession } from "../session";
import { setCurrentRoom } from "../voiceRoom";

const URL = "https://hub.example";
const ws = { isRetrying: () => true, close: vi.fn() };

beforeEach(() => {
  ws.isRetrying = () => true;
  // Lobby scope: the session is replaced without opening a real socket.
  loginToHub.mockReset().mockResolvedValue({ token: "new", scope: "lobby", canonicalPubkey: "" });
  // Closes the sockets of the test before.
  resetHubSessions();
  ws.close.mockClear();
  setSession("hub", { hub_id: "hub", hub_url: URL, hub_pubkey: "hub", hub_name: "Hub", hub_icon: null, token: "old", ws: ws as never });
  setCurrentRoom(null);
});

describe("signing in again while the socket is down", () => {
  it("keeps the socket a voice room rides, which joins the room again", async () => {
    setCurrentRoom({ room: {} as never, hubUrl: URL, linkId: "hub" });
    await reauthorizeHub("hub", {});
    expect(ws.close).not.toHaveBeenCalled();
    expect(getSession("hub")?.token).toBe("old");
  });

  it.each([
    ["the room is on another hub", "https://other.example", true],
    ["the hub ended the socket", URL, false],
  ])("replaces it when %s", async (_why, hubUrl, retrying) => {
    setCurrentRoom({ room: {} as never, hubUrl, linkId: "hub" });
    ws.isRetrying = () => retrying;
    await reauthorizeHub("hub", {});
    expect(ws.close).toHaveBeenCalledOnce();
    expect(getSession("hub")?.token).toBe("new");
  });
});
