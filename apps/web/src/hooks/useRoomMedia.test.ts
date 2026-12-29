import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

type Frame = Record<string, unknown>;
const sent: Record<string, Frame[]> = { home: [], other: [] };
const open: Record<string, boolean> = { home: true, other: true };
const session = (id: string) => ({
  hub_id: id,
  hub_url: `https://${id}`,
  ws: sockets[id],
});
const socket = (id: string) => ({ send: (m: Frame) => void sent[id].push(m), isOpen: () => open[id] });
const sockets: Record<string, ReturnType<typeof socket>> = { home: socket("home"), other: socket("other") };

vi.mock("@platform", () => ({
  allSessions: () => ["home", "other"].map(session),
  getSession: (id: string) => session(id),
  activeSession: () => session("home"),
  hubSupports: () => true,
}));
vi.mock("../platform/allianceVisit", () => ({ hubLink: (id: string) => sockets[id], linkSupports: () => true }));
vi.mock("@wavvon/ui", () => ({
  BackgroundProcessor: class {},
  loadBgMode: () => "none",
  loadBgSource: () => null,
  shareVideoConstraints: () => true,
  declaredQuality: () => ({}),
}));
vi.mock("@wavvon/i18n", () => ({ default: { t: (k: string) => k } }));

import { useVideo } from "./useVideo";
import { useScreenShare } from "./useScreenShare";

class Track extends EventTarget {
  readyState = "live";
  kind = "video";
  contentHint = "";
  stop() { this.readyState = "ended"; }
}
const media = () => {
  const tracks = [new Track()];
  return { getTracks: () => tracks, getVideoTracks: () => tracks, getAudioTracks: () => [] };
};
class Peer extends EventTarget {
  static opened = 0;
  closed = false;
  iceGatheringState = "complete";
  localDescription = { sdp: "offer" };
  constructor() { super(); Peer.opened++; }
  addTrack() {}
  addTransceiver() { return { sender: { getParameters: () => ({}), setParameters: async () => {} } }; }
  createOffer = async () => ({ type: "offer", sdp: "offer" });
  setLocalDescription = async () => {};
  setRemoteDescription = async () => {};
  getStats = async () => new Map();
  close() { this.closed = true; }
}

/** Runs a hook once: its state setters do nothing, its refs and calls are real. */
function run<T>(hook: () => T): T {
  let got!: T;
  renderToStaticMarkup(createElement(() => { got = hook(); return null; }));
  return got;
}
const tick = () => new Promise((r) => setTimeout(r, 5));
const types = (id: string) => sent[id].map((m) => m.type);

let camera: ReturnType<typeof media>;
let screen: ReturnType<typeof media>;
let pick: () => void;
const errors: string[] = [];

beforeEach(() => {
  sent.home = [];
  sent.other = [];
  open.home = open.other = true;
  errors.length = 0;
  camera = media();
  screen = media();
  vi.stubGlobal("RTCPeerConnection", Peer);
  vi.stubGlobal("MediaStream", class { addTrack() {} });
  vi.stubGlobal("localStorage", { getItem: () => null });
  const asked = (m: unknown) => new Promise((resolve) => { pick = () => resolve(m); });
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: () => asked(camera), getDisplayMedia: () => asked(screen) } });
});

describe("the camera of a voice room", () => {
  const video = () => {
    const v = run(() => useVideo({ showHubError: (m) => errors.push(m), publicKeyRef: { current: "a" } }));
    v.createVideoSession("room", "home");
    return v;
  };
  async function turnOn(v: ReturnType<typeof video>) {
    const done = v.handleToggleVideo();
    pick();
    await done;
    await tick();
  }

  it("is released when the member left while it was starting", async () => {
    const v = video();
    const starting = v.handleToggleVideo();
    v.disposeVideo();
    pick();
    await starting;
    expect(camera.getTracks()[0].readyState).toBe("ended");
    expect(sent.home).toEqual([]);
    expect(errors).toEqual([]);
  });

  it("goes off with the hub's reason when refused", async () => {
    const v = video();
    await turnOn(v);
    v.handleVideoMessage({ _hub_id: "home", type: "error", context: "video_enable", message: "not here" });
    await tick();
    expect(camera.getTracks()[0].readyState).toBe("ended");
    expect(errors).toEqual(["Camera: not here"]);
  });

  it("opens somebody's camera only when asked to", async () => {
    const v = video();
    v.handleVideoMessage({ _hub_id: "home", type: "video_participant_enabled", channel_id: "room", pubkey: "b" });
    await tick();
    expect(sent.home).toEqual([]);
    v.watchCamera("b", true);
    await tick();
    expect(sent.home).toEqual([{ type: "video_request", channel_id: "room", to_pubkey: "b", watch: true }]);
  });

  it("follows the room's hub only, and comes back after a rejoin", async () => {
    const v = video();
    await turnOn(v);
    v.handleVideoMessage({ _hub_id: "other", type: "video_request_in", channel_id: "room", from_pubkey: "z", to_pubkey: "a", watch: true });
    await tick();
    expect(types("home")).not.toContain("video_offer");
    v.handleVideoMessage({ _hub_id: "home", type: "video_request_in", channel_id: "room", from_pubkey: "b", to_pubkey: "a", watch: true });
    await tick();
    expect(types("home")).toContain("video_offer");
    sent.home = [];
    v.handleVideoMessage({ _hub_id: "home", type: "voice_joined", channel_id: "room" });
    await tick();
    expect(types("home")).toContain("video_enable");
    expect(camera.getTracks()[0].readyState).toBe("live");
  });
});

describe("a screen share", () => {
  const active = { current: "home" as string | null };
  const share = () => run(() => useScreenShare({
    activeHubIdRef: active,
    showHubError: (m) => errors.push(m),
    room: { channelId: "room", hubUrl: "https://home", linkId: "home" },
    visitRoom: async () => null,
    channelById: () => undefined,
  }));
  const opts = { quality: { audio: false }, includeWebcam: false } as never;
  async function start(s: ReturnType<typeof share>) {
    void s.handleShareChosen(opts);
    pick();
    await tick();
    expect(types("home")).toContain("screen_share_start");
  }

  it("is never sent when the member left while choosing what to share", async () => {
    const s = share();
    const choosing = s.handleShareChosen(opts);
    s.handleStopShare();
    pick();
    await choosing;
    expect(screen.getTracks()[0].readyState).toBe("ended");
    expect(sent.home).toEqual([]);
  });

  it("goes on while a live of another hub is watched", async () => {
    const s = share();
    await start(s);
    active.current = "other";
    s.handleWatchStream("c", "live");
    active.current = "home";
    s.onStreamSocket("other", true);
    await tick();
    expect(types("other")).toContain("stream_view_offer");
    expect(screen.getTracks()[0].readyState).toBe("live");
    expect(types("home")).not.toContain("screen_share_stop");
  });

  it("ends at once when its hub's socket drops, not another's", async () => {
    const s = share();
    await start(s);
    s.onStreamSocket("other", false);
    expect(screen.getTracks()[0].readyState).toBe("live");
    s.onStreamSocket("home", false);
    expect(screen.getTracks()[0].readyState).toBe("ended");
    expect(errors).toEqual(["errors.screen_share_connection"]);
  });

  it("says why the hub refused it", async () => {
    const s = share();
    await start(s);
    const stream_id = sent.home.find((m) => m.type === "stream_publish_offer")!.stream_id;
    expect(s.onScreenShare({ _hub_id: "home", type: "error", context: "screen_share_start", message: "not allowed" })).toBe(true);
    s.onScreenShare({ _hub_id: "home", type: "stream_rtc_error", stream_id, message: "No active stream with that ID." });
    await tick();
    expect(errors).toEqual(["Screen share: not allowed"]);
  });
});

describe("a live in an ally's room", () => {
  const channel = { id: "far", allied: { hub_public_key: "ally" } } as never;
  function viewer(visitRoom: Parameters<typeof useScreenShare>[0]["visitRoom"]) {
    return run(() => useScreenShare({
      activeHubIdRef: { current: "home" },
      showHubError: (m) => errors.push(m),
      room: null,
      visitRoom,
      channelById: () => channel,
    }));
  }

  it("is watched over a visit, without entering the room, and ends the visit when closed", async () => {
    const release = vi.fn();
    const s = viewer(async () => ({ visit: { linkId: "other" } as never, release }));
    await s.handleWatchStream("far", "s1");
    s.onStreamSocket("other", true);
    await tick();
    expect(errors).toEqual([]);
    expect(sent.home).toEqual([]);
    expect(types("other")).toContain("stream_view_offer");
    s.handleStopWatchStream("far", "s1");
    expect(release).toHaveBeenCalledOnce();
  });

  it("goes nowhere when the member says no", async () => {
    await viewer(async () => null).handleWatchStream("far", "s1");
    expect(sent.home).toEqual([]);
    expect(sent.other).toEqual([]);
  });
});
