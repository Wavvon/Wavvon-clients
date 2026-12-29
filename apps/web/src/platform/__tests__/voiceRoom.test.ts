import { describe, it, expect, beforeEach, vi } from "vitest";

const { joinVoice } = vi.hoisted(() => ({ joinVoice: vi.fn() }));
vi.mock("@wavvon/sdk", async (importOriginal) => ({ ...(await importOriginal<object>()), joinVoice }));
const DEVICES = { id: "devices" };
vi.mock("../hubClients", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  clientForToken: async () => ({ id: "client", devices: () => DEVICES }),
}));

import { VoiceError } from "@wavvon/sdk";
import { setSession, setActiveHubId, resetHubSessions } from "../session";
import { joinHubRoom } from "../voiceRoom";
import { VoiceTransportError } from "../voiceErrors";

const STREAM = { id: "stream" };
const sink = () => true;

beforeEach(() => {
  joinVoice.mockReset();
  resetHubSessions();
  setSession("hub", {
    hub_id: "hub", hub_url: "https://hub.example", hub_pubkey: "hub", hub_name: "Hub", hub_icon: null,
    token: "tok", ws: { eventStream: async () => STREAM, close() {} } as never,
  });
  setActiveHubId("hub");
});

describe("joinHubRoom", () => {
  it("rides the app's own socket and the identity's device layer", async () => {
    joinVoice.mockResolvedValue({ channelId: "c" });
    const { hubUrl } = await joinHubRoom("c", sink);
    expect(hubUrl).toBe("https://hub.example");
    const [client, channel, devices, opts] = joinVoice.mock.calls[0];
    expect(client.id).toBe("client");
    expect(channel).toBe("c");
    expect(devices).toBe(DEVICES);
    expect(opts.stream).toBe(STREAM);
    expect(opts.sendFrom).toBe("worker");
    expect(opts.onChannel).toBe(sink);
  });

  it("reports a transport failure with the hub and the time it took", async () => {
    joinVoice.mockRejectedValue(new VoiceError("transport", "timed out waiting for the hub"));
    const e = await joinHubRoom("c", sink).catch((x) => x);
    expect(e).toBeInstanceOf(VoiceTransportError);
    expect(e.url).toBe("https://hub.example");
  });
});
