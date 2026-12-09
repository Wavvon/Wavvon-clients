import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// The Reconnect button on a disconnected hub (#691): it has to open a socket
// now, not wait out the backoff, and must not open a second one beside a
// socket that is already up or on its way.

class FakeWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 3;
  static instances: FakeWebSocket[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  binaryType = "blob";
  readyState = FakeWebSocket.CONNECTING;
  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
  }
  send() {}
  close() {
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.();
  }
}

beforeEach(() => {
  FakeWebSocket.instances = [];
  vi.stubGlobal("WebSocket", FakeWebSocket);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("HubWebSocket.reconnectNow", () => {
  it("opens a socket at once after a drop, without waiting for the backoff", async () => {
    const { HubWebSocket } = await import("../ws");
    const socket = new HubWebSocket("https://hub.example", "token", "hub-1", {});
    FakeWebSocket.instances[0].close();
    expect(FakeWebSocket.instances).toHaveLength(1);

    socket.reconnectNow();
    expect(FakeWebSocket.instances).toHaveLength(2);

    // The retry the drop armed is cancelled, not run as well.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it("leaves an open or opening socket alone", async () => {
    const { HubWebSocket } = await import("../ws");
    const socket = new HubWebSocket("https://hub.example", "token", "hub-1", {});

    socket.reconnectNow();
    expect(FakeWebSocket.instances).toHaveLength(1);

    FakeWebSocket.instances[0].readyState = FakeWebSocket.OPEN;
    socket.reconnectNow();
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it("does nothing once the socket was closed for good", async () => {
    const { HubWebSocket } = await import("../ws");
    const socket = new HubWebSocket("https://hub.example", "token", "hub-1", {});
    socket.close();

    socket.reconnectNow();
    expect(FakeWebSocket.instances).toHaveLength(1);
  });
});
