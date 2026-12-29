import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { WsEvent } from "@wavvon/sdk";
import { HubWebSocket } from "../ws";

type Handler = (e: WsEvent) => void;

class FakeStream {
  state: "connecting" | "open" | "reconnecting" | "closed" = "connecting";
  endedBy: Error | undefined;
  sent: object[] = [];
  closed = false;
  private all: Handler[] = [];
  private states: ((s: FakeStream["state"]) => void)[] = [];
  on(_type: "*", fn: Handler) {
    this.all.push(fn);
    return () => {};
  }
  onStateChange(fn: (s: FakeStream["state"]) => void) {
    this.states.push(fn);
    return () => {};
  }
  sendRaw(m: object) {
    this.sent.push(m);
  }
  whenOpen = vi.fn(async () => {});
  reconnectNow = vi.fn();
  connectionStats = () => ({ rttMs: 12, jitterMs: 1, samples: 3 });
  outboundLossPercent = () => 2.5;
  close() {
    this.closed = true;
    this.setState("closed");
  }
  setState(s: FakeStream["state"]) {
    this.state = s;
    this.states.forEach((fn) => fn(s));
  }
  emit(e: unknown) {
    this.all.forEach((fn) => fn(e as WsEvent));
  }
}

let stream: FakeStream;
let connectOpts: unknown;
vi.mock("../hubClients", () => ({
  clientForToken: async () => ({
    connect: (opts: unknown) => {
      connectOpts = opts;
      return stream;
    },
  }),
}));

beforeEach(() => {
  stream = new FakeStream();
  connectOpts = undefined;
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A socket whose stream is attached: the client is resolved in a few
 *  microtasks, which a busy test run must not race. */
async function open(handlers: Record<string, unknown> = {}) {
  const ws = new HubWebSocket("https://hub.example", "tok", "hub-1", handlers);
  for (let i = 0; i < 50 && connectOpts === undefined; i++) await vi.advanceTimersByTimeAsync(0);
  return ws;
}

describe("HubWebSocket on the SDK stream", () => {
  it("probes every two seconds", async () => {
    await open();
    expect(connectOpts).toEqual({ pingIntervalMs: 2000 });
  });

  it("routes frames to the app's handlers, tagged with the hub", async () => {
    const onMessage = vi.fn();
    const onTyping = vi.fn();
    const onMemberOnline = vi.fn();
    const onLagged = vi.fn();
    await open({ onMessage, onTyping, onMemberOnline, onLagged });

    stream.emit({ type: "message", channel_id: "c", message: { id: "m" } });
    stream.emit({ type: "typing", channel_id: "c", public_key: "pk", display_name: null, typing: true });
    stream.emit({ type: "member_online", public_key: "pk" });
    stream.emit({ type: "lagged" });

    expect(onMessage).toHaveBeenCalledWith({ type: "message", channel_id: "c", message: { id: "m" }, _hub_id: "hub-1" });
    expect(onTyping).toHaveBeenCalledWith(expect.objectContaining({ typing: true, _hub_id: "hub-1" }));
    expect(onMemberOnline).toHaveBeenCalledWith("pk", "hub-1");
    expect(onLagged).toHaveBeenCalledWith("hub-1");
  });

  it("passes on a member's crest: an image path made a hub URL, null taken off, absent kept", async () => {
    const onMemberUpdated = vi.fn();
    await open({ onMemberUpdated });
    const base = { type: "member_updated", public_key: "pk", display_name: "A", avatar: null, name_color: null };
    stream.emit({ ...base, crest: { hub_url: "https://hub.example", level: 0, image_url: "/crests/image/ab" } });
    stream.emit({ ...base, crest: null });
    stream.emit(base);
    expect(onMemberUpdated.mock.calls.map((c) => c[5])).toEqual([
      { hub_url: "https://hub.example", level: 0, image_url: "https://hub.example/crests/image/ab" },
      null,
      undefined,
    ]);
  });

  it("says so about a frame the SDK does not know and about one nobody handles", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await open();

    stream.emit({ type: "unknown", rawType: "brand_new", raw: { type: "brand_new" } });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("brand_new"), expect.anything());

    stream.emit({ type: "voice_zone_state_v9" });
    expect(warn).toHaveBeenCalledTimes(2);

    stream.emit({ type: "hello", live_seq: 1 });
    stream.emit({ type: "pong", nonce: 1 });
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("reports connected on open and not connected on every way out of it", async () => {
    const onStatusChange = vi.fn();
    await open({ onStatusChange });

    stream.setState("open");
    stream.setState("reconnecting");
    stream.setState("open");
    expect(onStatusChange.mock.calls).toEqual([[true, "hub-1"], [false, "hub-1"], [true, "hub-1"]]);
  });

  it("asks for a fresh look at the session while it stays down, and stops once it is up", async () => {
    const onReauthNeeded = vi.fn();
    await open({ onReauthNeeded });

    stream.setState("reconnecting");
    await vi.advanceTimersByTimeAsync(7000);
    expect(onReauthNeeded).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect(onReauthNeeded).toHaveBeenCalledWith("hub-1");

    stream.setState("open");
    onReauthNeeded.mockClear();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onReauthNeeded).not.toHaveBeenCalled();
  });

  it("asks once when the hub ended the session (kicked, banned, left)", async () => {
    const onReauthNeeded = vi.fn();
    await open({ onReauthNeeded });
    stream.endedBy = new Error("403");
    stream.setState("closed");
    expect(onReauthNeeded).toHaveBeenCalledTimes(1);
  });

  it("drops a frame handed to a socket that is not open, and sends one that is", async () => {
    const ws = await open();
    ws.sendVoiceSelfState("c", true, false);
    expect(stream.sent).toEqual([]);

    stream.setState("open");
    ws.send({ type: "typing", channel_id: "c", typing: true });
    ws.setWhisperOptout(true);
    expect(stream.sent).toEqual([
      { type: "typing", channel_id: "c", typing: true },
      { type: "voice_whisper_optout", enabled: true },
    ]);
  });

  it("answers the live numbers from the stream, and its calls reach it", async () => {
    const ws = await open();
    expect(ws.connectionStats()).toEqual({ rttMs: 12, jitterMs: 1, samples: 3 });
    expect(ws.outboundLossPercent()).toBe(2.5);
    ws.reconnectNow();
    expect(stream.reconnectNow).toHaveBeenCalled();
    await ws.whenOpen(100);
    expect(stream.whenOpen).toHaveBeenCalledWith(100);
  });

  it("closing before the stream exists closes it as soon as it does", async () => {
    const ws = new HubWebSocket("https://hub.example", "tok", "hub-1", {});
    ws.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(stream.closed).toBe(true);
  });

  it("reads as nothing measured before the stream exists", async () => {
    const ws = new HubWebSocket("https://hub.example", "tok", "hub-1", {});
    expect(ws.connectionStats()).toEqual({ rttMs: null, jitterMs: null, samples: 0 });
    expect(ws.outboundLossPercent()).toBeNull();
  });
});
