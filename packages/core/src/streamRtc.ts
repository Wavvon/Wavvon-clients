// Screen-share streams over WebRTC through the hub (screen-share-sfu.md).
//
// A sharer publishes each stream to the hub over its own peer connection; a
// viewer opens a receive-only connection per stream it watches, and the hub
// forwards the publisher's frames and asks it for keyframes when a viewer
// needs one. The hub is ICE-lite and answers with its host candidates, so no
// STUN or TURN server is configured, and it has no trickle: an offer goes out
// whole, candidates included. Signalling rides the hub's main socket; the app
// hands this class a `send` and feeds it the hub's answers through `handle`.

const ANSWER_TIMEOUT_MS = 15_000;

export type StreamRtcSend = (msg: Record<string, unknown>) => void;

type Role = "publish" | "view";

interface Pending {
  resolve: (sdp: string) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export interface StreamRtcOptions {
  /** A connection that failed after it was set up: the app opens a viewer
   *  again, or tells a sharer its stream stopped reaching the hub. */
  onFailed?: (streamId: string, role: Role) => void;
}

export class StreamRtc {
  private readonly conns = new Map<string, RTCPeerConnection>();
  private readonly pending = new Map<string, Pending>();

  constructor(private readonly send: StreamRtcSend, private readonly options: StreamRtcOptions = {}) {}

  /** Sends a stream's tracks to the hub: its first video track, and its
   *  first audio track if it has one. The encoder is held to `maxKbps`, the
   *  bitrate the stream declared, which the hub enforces too. */
  async publish(streamId: string, stream: MediaStream, maxKbps?: number): Promise<void> {
    const pc = this.open("publish", streamId);
    const video = stream.getVideoTracks()[0];
    const audio = stream.getAudioTracks()[0];
    const sender = video ? pc.addTransceiver(video, { direction: "sendonly", streams: [stream] }).sender : null;
    if (audio) pc.addTransceiver(audio, { direction: "sendonly", streams: [stream] });
    await this.negotiate(pc, "publish", streamId);
    if (sender && maxKbps) {
      const params = sender.getParameters();
      if (params.encodings?.[0]) {
        params.encodings[0].maxBitrate = maxKbps * 1000;
        await sender.setParameters(params).catch(() => { /* the hub's cap still holds */ });
      }
    }
  }

  /** Opens a stream; the returned MediaStream fills as its tracks arrive. */
  async view(streamId: string, hasAudio: boolean): Promise<MediaStream> {
    const pc = this.open("view", streamId);
    const media = new MediaStream();
    pc.addEventListener("track", (e) => media.addTrack(e.track));
    pc.addTransceiver("video", { direction: "recvonly" });
    if (hasAudio) pc.addTransceiver("audio", { direction: "recvonly" });
    await this.negotiate(pc, "view", streamId);
    return media;
  }

  /** Bytes the publishing connection has sent, for a bitrate readout. */
  async bytesSent(streamId: string): Promise<number> {
    const pc = this.conns.get(key("publish", streamId));
    if (!pc) return 0;
    let bytes = 0;
    (await pc.getStats()).forEach((s: { type?: string; bytesSent?: number }) => {
      if (s.type === "outbound-rtp") bytes += s.bytesSent ?? 0;
    });
    return bytes;
  }

  closeView(streamId: string): void {
    if (this.drop("view", streamId)) this.send({ type: "stream_view_close", stream_id: streamId });
  }

  /** The publishing connection only; ending the stream itself is
   *  `screen_share_stop`, which closes it on the hub too. */
  closePublish(streamId: string): void {
    this.drop("publish", streamId);
  }

  closeAll(): void {
    for (const key of [...this.conns.keys()]) {
      const [role, streamId] = splitKey(key);
      if (role === "view") this.closeView(streamId);
      else this.closePublish(streamId);
    }
  }

  /** Feeds a hub message; true when it was one of ours. */
  handle(msg: { type?: unknown; stream_id?: unknown; sdp?: unknown; message?: unknown }): boolean {
    const streamId = typeof msg.stream_id === "string" ? msg.stream_id : null;
    if (!streamId) return false;
    if (msg.type === "stream_publish_answer" || msg.type === "stream_view_answer") {
      const role: Role = msg.type === "stream_publish_answer" ? "publish" : "view";
      this.settle(key(role, streamId), (p) => p.resolve(String(msg.sdp ?? "")));
      return true;
    }
    if (msg.type === "stream_rtc_error") {
      // The error names the stream, not the offer: it fails whichever is
      // waiting, and an offer that was not waiting has nothing to fail.
      const err = new Error(typeof msg.message === "string" ? msg.message : "stream refused");
      for (const role of ["publish", "view"] as const) {
        this.settle(key(role, streamId), (p) => p.reject(err));
      }
      return true;
    }
    return false;
  }

  private open(role: Role, streamId: string): RTCPeerConnection {
    this.drop(role, streamId);
    const pc = new RTCPeerConnection();
    const k = key(role, streamId);
    this.conns.set(k, pc);
    pc.addEventListener("connectionstatechange", () => {
      if (pc.connectionState !== "failed" || this.conns.get(k) !== pc) return;
      this.drop(role, streamId);
      this.options.onFailed?.(streamId, role);
    });
    return pc;
  }

  private drop(role: Role, streamId: string): boolean {
    const k = key(role, streamId);
    const pc = this.conns.get(k);
    this.settle(k, (p) => p.reject(new Error("closed")));
    if (!pc) return false;
    this.conns.delete(k);
    pc.close();
    return true;
  }

  private async negotiate(pc: RTCPeerConnection, role: Role, streamId: string): Promise<void> {
    await pc.setLocalDescription(await pc.createOffer());
    await iceGatheringComplete(pc);
    const k = key(role, streamId);
    const answer = new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(k);
        reject(new Error("the hub did not answer"));
      }, ANSWER_TIMEOUT_MS);
      this.pending.set(k, { resolve, reject, timer });
    });
    this.send({
      type: role === "publish" ? "stream_publish_offer" : "stream_view_offer",
      stream_id: streamId,
      sdp: pc.localDescription!.sdp,
    });
    const sdp = await answer;
    if (this.conns.get(k) !== pc) throw new Error("closed");
    await pc.setRemoteDescription({ type: "answer", sdp });
  }

  private settle(k: string, fn: (p: Pending) => void): void {
    const p = this.pending.get(k);
    if (!p) return;
    this.pending.delete(k);
    clearTimeout(p.timer);
    fn(p);
  }
}

function key(role: Role, streamId: string): string {
  return `${role}:${streamId}`;
}

function splitKey(k: string): [Role, string] {
  const i = k.indexOf(":");
  return [k.slice(0, i) as Role, k.slice(i + 1)];
}

function iceGatheringComplete(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      if (pc.iceGatheringState === "complete") {
        pc.removeEventListener("icegatheringstatechange", done);
        resolve();
      }
    };
    pc.addEventListener("icegatheringstatechange", done);
  });
}
