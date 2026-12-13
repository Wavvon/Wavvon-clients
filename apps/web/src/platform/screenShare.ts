import type { HubWebSocket } from "./ws";
import type { StreamRtc } from "@wavvon/core";
import { shareVideoConstraints, declaredQuality, type ShareQuality } from "@wavvon/ui";

// Outbound screen share over WebRTC through the hub (screen-share-sfu.md):
// `screen_share_start`, then the media through `StreamRtc`, then
// `screen_share_stop`.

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
  /** Fired with a kbps estimate once a second while sending. */
  onBitrate?: (kbps: number) => void;
  /** Fired when the share ends (user clicked stop, or stopped via the browser's own control). */
  onEnded?: () => void;
  onError?: (message: string) => void;
}

export class WebScreenShareSession {
  private stream: MediaStream | null = null;
  private stopped = false;
  readonly streamId = randomId();

  private bitrateTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private ws: HubWebSocket,
    private channelId: string,
    private handlers: ScreenShareHandlers,
    private rtc: StreamRtc,
  ) {}

  // Prompts the browser's screen picker, then starts publishing.
  // Throws if the user cancels the picker or capture fails (caller shows it).
  async start(quality: ShareQuality): Promise<void> {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: shareVideoConstraints(quality),
      audio: quality.audio,
    });
    const declared = declaredQuality(quality, stream.getVideoTracks()[0]);
    await this.publish(stream, "screen", quality.kbps, declared);
  }

  // The camera as a second stream beside a screen (desktop's same option).
  // Throws if there is no camera or it is refused.
  async startCamera(deviceId: string): Promise<void> {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: deviceId ? { deviceId } : true,
      audio: false,
    });
    await this.publish(stream, "webcam", 2500, {});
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
    const rtc = this.rtc;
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

  getStream(): MediaStream | null {
    return this.stream;
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    if (this.bitrateTimer) clearInterval(this.bitrateTimer);
    this.rtc.closePublish(this.streamId);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ws.send({
      type: "screen_share_stop",
      channel_id: this.channelId,
      stream_id: this.streamId,
    });
    this.handlers.onEnded?.();
  }
}
