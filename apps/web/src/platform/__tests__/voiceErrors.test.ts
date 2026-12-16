import { describe, it, expect } from "vitest";
import { UnsupportedByHubError, VoiceError } from "@wavvon/sdk";
import { asVoiceFailure, classifyVoiceFailure, VoiceTransportError } from "../voiceErrors";
import { HubApiError } from "../http";

describe("classifyVoiceFailure", () => {
  it("tells a transport failure from a refused join", () => {
    expect(classifyVoiceFailure(new VoiceTransportError("https://h:3001", "transport", "", 4000))).toBe("transport");
    expect(classifyVoiceFailure(new VoiceError("refused", "channel full"))).toBe("join_refused");
    expect(classifyVoiceFailure(new Error("something else"))).toBe("other");
  });

  it("treats a hub API error as a refused join", () => {
    const e = Object.create(HubApiError.prototype) as HubApiError;
    expect(classifyVoiceFailure(e)).toBe("join_refused");
  });
});

describe("asVoiceFailure", () => {
  it("names the hub and how long the join took for a transport failure", () => {
    const e = asVoiceFailure(new VoiceError("transport", "timed out waiting for the hub"), "https://h", performance.now() - 1500);
    expect(e).toBeInstanceOf(VoiceTransportError);
    expect((e as VoiceTransportError).url).toBe("https://h");
    expect((e as VoiceTransportError).elapsedMs).toBeGreaterThanOrEqual(1500);
  });

  it("reads a hub without the capability as a transport that is not there", () => {
    const e = asVoiceFailure(new UnsupportedByHubError("voice.webrtc"), "https://h", performance.now());
    expect(e).toBeInstanceOf(VoiceTransportError);
    expect((e as VoiceTransportError).reason).toBe("unsupported");
  });

  it("leaves a refusal as it is", () => {
    const refused = new VoiceError("refused", "no");
    expect(asVoiceFailure(refused, "https://h", performance.now())).toBe(refused);
  });
});
