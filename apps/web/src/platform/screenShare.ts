import type { HubWebSocket } from "./ws";
import type { StreamRtc } from "@wavvon/core";
import { shareVideoConstraints, shareRecorderOptions, declaredQuality, type ShareQuality } from "@wavvon/ui";

// Outbound screen share. On a hub with `streams.webrtc` the stream goes to the
// hub over WebRTC (screen-share-sfu.md): `screen_share_start`, then the media
// through `StreamRtc`, then `screen_share_stop`. On an older hub it goes over
// the chunk relay — the same wire messages the desktop client sends and the
// MSE viewer consumes: per MediaRecorder blob a `screen_share_chunk` JSON
// envelope immediately followed by a raw binary frame.

// The viewer opens its SourceBuffer with this exact type, and Chrome waits
// forever for a track the codecs list names but the stream lacks: a
// video-only share advertised as vp8,opus never decodes a frame.
function pickMime(hasAudio: boolean): string {
  const candidates = hasAudio
    ? ["video/webm;codecs=vp8,opus", "video/webm;codecs=vp9,opus"]
    : ["video/webm;codecs=vp8", "video/webm;codecs=vp9"];
  for (const m of candidates) {
    if (MediaRecorder.isTypeSupported(m)) return m;
  }
  return "video/webm";
}

// crypto.randomUUID needs a secure context; localhost qualifies. Fall back
// just in case so a share never fails on id generation.
function randomId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `s-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
  }
}

export interface ScreenShareHandlers {
  /** Fired with a rolling kbps estimate as chunks are sent. */
  onBitrate?: (kbps: number) => void;
  /** Fired when the share ends (user clicked stop, or stopped via the browser's own control). */
  onEnded?: () => void;
  onError?: (message: string) => void;
}

export class WebScreenShareSession {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private seq = 0;
  private firstChunk = true;
  private stopped = false;
  private bytesInWindow = 0;
  private windowStart = 0;
  readonly streamId = randomId();

  private bitrateTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private ws: HubWebSocket,
    private channelId: string,
    private handlers: ScreenShareHandlers = {},
    /** Set on a hub with `streams.webrtc`. */
    private rtc: StreamRtc | null = null,
  ) {}

  // Prompts the browser's screen picker, then starts recording + relaying.
  // Throws if the user cancels the picker or capture fails (caller shows it).
  async start(quality: ShareQuality): Promise<void> {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: shareVideoConstraints(quality),
      audio: quality.audio,
    });
    const hasAudio = stream.getAudioTracks().length > 0;
    const declared = declaredQuality(quality, stream.getVideoTracks()[0]);
    if (this.rtc) await this.publish(stream, "screen", quality.kbps, declared);
    else this.relay(stream, "screen", pickMime(hasAudio), quality.kbps * 1000, declared);
  }

  // The camera as a second stream beside a screen (desktop's same option).
  // Throws if there is no camera or it is refused.
  async startCamera(deviceId: string): Promise<void> {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: deviceId ? { deviceId } : true,
      audio: false,
    });
    if (this.rtc) await this.publish(stream, "webcam", 2500, {});
    else this.relay(stream, "webcam", pickMime(false), 2_500_000, {});
  }

  private async publish(stream: MediaStream, kind: "screen" | "webcam", kbps: number, declared: object): Promise<void> {
    this.stream = stream;
    const video = stream.getVideoTracks()[0];
    // A screen keeps its sharpness and gives up frames under pressure; a
    // camera the other way round.
    if (video) video.contentHint = kind === "screen" ? "detail" : "motion";
    this.ws.subscribeChannel(this.channelId);
    this.ws.send({
      type: "screen_share_start",
      channel_id: this.channelId,
      stream_id: this.streamId,
      kind,
      mime: "video/vp8",
      has_audio: stream.getAudioTracks().length > 0,
      ...declared,
    });
    video?.addEventListener("ended", () => this.stop());
    const rtc = this.rtc!;
    try {
      await rtc.publish(this.streamId, stream, kbps);
    } catch (err) {
      if (this.stopped) return;
      this.handlers.onError?.(err instanceof Error ? err.message : String(err));
      this.stop();
      return;
    }
    let last = 0;
    let lastAt = performance.now();
    this.bitrateTimer = setInterval(() => {
      void rtc.bytesSent(this.streamId).then((bytes) => {
        const now = performance.now();
        if (bytes >= last && now > lastAt) this.handlers.onBitrate?.(Math.round(((bytes - last) * 8) / (now - lastAt)));
        last = bytes;
        lastAt = now;
      });
    }, 1000);
  }

  private relay(stream: MediaStream, kind: "screen" | "webcam", mime: string, bitsPerSecond: number, declared: object): void {
    this.stream = stream;
    const hasAudio = stream.getAudioTracks().length > 0;

    // The hub relays start-before-first-chunk; subscribe so we also receive
    // our own stream events, matching the desktop path.
    this.ws.subscribeChannel(this.channelId);
    this.ws.send({
      type: "screen_share_start",
      channel_id: this.channelId,
      stream_id: this.streamId,
      kind,
      mime,
      has_audio: hasAudio,
      transport: "chunks",
      ...declared,
    });

    // If the user stops sharing via the browser's native control, end cleanly.
    stream.getVideoTracks()[0]?.addEventListener("ended", () => this.stop());

    const recorder = new MediaRecorder(stream, shareRecorderOptions(mime, bitsPerSecond));
    this.recorder = recorder;
    this.windowStart = performance.now();
    recorder.ondataavailable = async (e) => {
      if (this.stopped || e.data.size === 0) return;
      try {
        const buf = await e.data.arrayBuffer();
        this.ws.send({
          type: "screen_share_chunk",
          channel_id: this.channelId,
          stream_id: this.streamId,
          seq: this.seq++,
          is_init: this.firstChunk,
        });
        this.ws.sendBinary(buf);
        this.firstChunk = false;
        this.trackBitrate(buf.byteLength);
      } catch (err) {
        this.handlers.onError?.(String(err));
      }
    };
    recorder.start(250);
  }

  private trackBitrate(bytes: number): void {
    this.bytesInWindow += bytes;
    const now = performance.now();
    const elapsed = now - this.windowStart;
    if (elapsed >= 1000) {
      const kbps = Math.round((this.bytesInWindow * 8) / elapsed);
      this.handlers.onBitrate?.(kbps);
      this.bytesInWindow = 0;
      this.windowStart = now;
    }
  }

  getStream(): MediaStream | null {
    return this.stream;
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    if (this.bitrateTimer) clearInterval(this.bitrateTimer);
    this.rtc?.closePublish(this.streamId);
    try {
      if (this.recorder && this.recorder.state !== "inactive") this.recorder.stop();
    } catch { /* already stopped */ }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ws.send({
      type: "screen_share_stop",
      channel_id: this.channelId,
      stream_id: this.streamId,
    });
    this.handlers.onEnded?.();
  }
}
