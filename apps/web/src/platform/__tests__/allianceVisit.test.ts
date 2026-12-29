import { beforeEach, describe, expect, it, vi } from "vitest";

type Fn = (x: never) => void;
class Stream {
  state = "open";
  closed = 0;
  sent: object[] = [];
  onAny: Fn = () => {};
  onState: Fn = () => {};
  on(_: string, f: Fn) { this.onAny = f; }
  onStateChange(f: Fn) { this.onState = f; }
  sendRaw(m: object) { this.sent.push(m); }
  close() { this.closed++; this.state = "closed"; this.onState("closed" as never); }
}
const { streams, login, mint } = vi.hoisted(() => ({ streams: [] as unknown[], login: vi.fn(), mint: vi.fn() }));
vi.mock("../commands/allianceVoice", async (original) => ({ ...(await original<object>()), mintAllianceVoiceGrant: mint }));
vi.mock("../hubClients", async (original) => ({
  ...(await original<object>()),
  clientForToken: async () => ({
    visitAllianceRoom: async () => ({ login, connect: () => { const s = new Stream(); streams.push(s); return s; } }),
  }),
}));

import { closeVisits, hubLink, openVisit, setVisitSink } from "../allianceVisit";
import { resetHubSessions, setActiveHubId, setSession } from "../session";

const last = () => streams[streams.length - 1] as Stream;
const yes = async () => true;

beforeEach(() => {
  vi.useFakeTimers();
  closeVisits();
  streams.length = 0;
  login.mockReset().mockResolvedValue({});
  mint.mockReset().mockResolvedValue({ grant: {}, owner_hub_url: "https://ally.example", owner_hub_pubkey: "ally", channel_name: "c" });
  resetHubSessions();
  setSession("hub", { hub_id: "hub", hub_url: "https://hub.example", hub_pubkey: "hub", hub_name: "Hub", hub_icon: null, token: "t", ws: null });
  setActiveHubId("hub");
});

describe("openVisit", () => {
  it("reaches the other hub only once the member agrees", async () => {
    expect(await openVisit("a", "c", async () => false)).toBeNull();
    expect(mint).not.toHaveBeenCalled();
    expect(streams).toHaveLength(0);
  });

  it("is one per room, open until the last who needs it lets go", async () => {
    const [voice, live] = await Promise.all([openVisit("a", "c", yes), openVisit("a", "c", yes)]);
    expect(streams).toHaveLength(1);
    voice!.release();
    voice!.release();
    vi.advanceTimersByTime(5000);
    expect(last().closed).toBe(0);
    live!.release();
    await vi.advanceTimersByTimeAsync(5000);
    expect(last().closed).toBe(1);
    expect(hubLink("visit:c")).toBeNull();
  });

  it("hands on what the room's socket says under the visit's own name", async () => {
    const onEvent = vi.fn();
    const onState = vi.fn();
    setVisitSink({ onEvent, onState });
    const lease = await openVisit("a", "c", yes);
    last().onAny({ type: "video_offer_in" } as never);
    expect(onEvent).toHaveBeenCalledWith({ type: "video_offer_in", _hub_id: "visit:c" });
    hubLink(lease!.visit.linkId)!.send({ type: "x" });
    expect(last().sent).toEqual([{ type: "x" }]);
    last().onState("reconnecting" as never);
    expect(onState).toHaveBeenLastCalledWith("visit:c", false);
  });

  it("starts over after a refusal, and after the socket ended for good", async () => {
    login.mockRejectedValueOnce(new Error("no"));
    await expect(openVisit("a", "c", yes)).rejects.toThrow("no");
    await openVisit("a", "c", yes);
    last().close();
    await openVisit("a", "c", yes);
    expect(streams).toHaveLength(2);
    expect(last().state).toBe("open");
  });
});
