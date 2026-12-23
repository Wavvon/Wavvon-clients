import { describe, expect, it } from "vitest";
import { classifyHubRefusal, isVoiceJoinNotGranted, isAllianceOwnerUnreachable, isAllianceReadNotGranted, joinRefusalKey } from "./hubRefusal";

describe("classifyHubRefusal", () => {
  it("reads the invite gate", () => {
    expect(classifyHubRefusal(403, "This hub requires an invite code")).toEqual({
      kind: "invite_required",
      reason: "This hub requires an invite code",
    });
  });
  it("reads local and federated bans", () => {
    expect(classifyHubRefusal(403, "User is banned")?.kind).toBe("banned");
    expect(classifyHubRefusal(403, "Access denied")?.kind).toBe("banned");
  });
  it("keeps any other 403 body as the reason", () => {
    expect(classifyHubRefusal(403, "nope")).toEqual({ kind: "other", reason: "nope" });
  });
  it("does not treat pending approval or lobby confinement as a refusal", () => {
    expect(classifyHubRefusal(403, "Account is pending admin approval")).toBeNull();
    expect(classifyHubRefusal(403, "lobby_scope_confined")).toBeNull();
  });
  it("does not treat other statuses as a refusal", () => {
    expect(classifyHubRefusal(500, "User is banned")).toBeNull();
    expect(classifyHubRefusal(401, "Key has been revoked")).toBeNull();
    expect(classifyHubRefusal(404, "")).toBeNull();
  });
});

describe("isVoiceJoinNotGranted", () => {
  it("reads the owning hub's refusal however it is wrapped", () => {
    expect(isVoiceJoinNotGranted(new Error("voice_join_not_granted"))).toBe(true);
    expect(isVoiceJoinNotGranted("Auth verify failed: voice_join_not_granted")).toBe(true);
    expect(isVoiceJoinNotGranted(new Error("channel_not_shared"))).toBe(false);
  });
});

describe("isAllianceReadNotGranted", () => {
  it("reads the owning hub's read refusal however it is wrapped", () => {
    expect(isAllianceReadNotGranted(new Error("403:alliance_read_not_granted"))).toBe(true);
    expect(isAllianceReadNotGranted("Peer returned HTTP 403 Forbidden: alliance_read_not_granted")).toBe(true);
    expect(isAllianceReadNotGranted(new Error("403:Missing permission: messages.read"))).toBe(false);
    expect(isAllianceReadNotGranted(new Error("502:Failed to fetch messages from peer"))).toBe(false);
  });
});

describe("joinRefusalKey", () => {
  it("names the invite refusal however it arrives, and nothing else", () => {
    expect(joinRefusalKey(new Error("This hub requires an invite code"))).toBe("hub.refused.reason_invite_required");
    expect(joinRefusalKey("Failed to join: 403 This hub requires an invite code")).toBe("hub.refused.reason_invite_required");
    expect(joinRefusalKey(new Error("Hub unreachable"))).toBeNull();
  });
});

describe("isAllianceOwnerUnreachable (Wavvon-server#729)", () => {
  it("reads the 502 by its text or its code, and nothing else", () => {
    expect(isAllianceOwnerUnreachable(new Error("hub answered 502: The hub that owns this alliance channel did not answer"))).toBe(true);
    expect(isAllianceOwnerUnreachable("502:alliance_owner_unreachable: the hub that owns this channel did not answer")).toBe(true);
    expect(isAllianceOwnerUnreachable(new Error("404:Alliance channel not found on any member hub"))).toBe(false);
  });
});
