import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { setSession, setActiveHubId, resetHubSessions } from "../session";
import { stubFetch, clientFor } from "./fetchStub";
import { mintAllianceVoiceGrant } from "../commands/allianceVoice";

// Voice in an alliance channel (alliances.md): the grant is minted on our own
// hub ahead of the SDK joining, so the user can be told which hub is dialed.

const HUB_URL = "https://hub.example";
const HUB_ID = "hub-pub-key";
const OWNER_URL = "https://owner.example";

const MINTED = {
  grant: { payload: { alliance_id: "all-1" }, signature: "sig" },
  owner_hub_url: OWNER_URL,
  owner_hub_pubkey: "owner-pub-key",
  channel_name: "general",
};

beforeEach(async () => {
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
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("mintAllianceVoiceGrant", () => {
  it("asks our own hub, naming the channel", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe(`${HUB_URL}/alliances/all-1/voice-grant`);
      expect(init?.method).toBe("POST");
      expect(JSON.parse(init!.body as string)).toEqual({ channel_id: "chan-1" });
      return new Response(JSON.stringify(MINTED), { status: 200 });
    });
    stubFetch(fetchMock);

    await expect(mintAllianceVoiceGrant("all-1", "chan-1")).resolves.toEqual(MINTED);
  });
});
