import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import type { ActiveStream } from "../types";

export interface ScreenShareViewerRef {
  appendChunk: (streamId: string, isInit: boolean, data: ArrayBuffer) => void;
  stopStream: (streamId: string) => void;
  /** Attaches a MediaStream received over a lower-latency WebRTC path
   *  (bypassing the MSE chunk relay below) directly to the video element. */
  attachStream: (streamId: string, stream: MediaStream) => void;
}

interface Props {
  streams: ActiveStream[];
  /** Routes playback through a non-default audio output device. */
  mediaOutputDeviceId?: string;
  /** Native OS pop-out windows, one per stream — a Tauri-only capability.
   *  The five are supplied together or not at all; omit to hide the
   *  affordance entirely (the browser's Picture-in-Picture still works). */
  onOpenOsPipWindow?: (streamId: string) => Promise<void>;
  onCloseOsPipWindow?: (streamId: string) => Promise<void>;
  onOsPipChunk?: (streamId: string, data: ArrayBuffer) => void;
  onOsPipStop?: (streamId: string) => void;
  onListenOsPipClose?: (streamId: string, onClosed: () => void) => () => void;
  /** Turns click-through off on a stream's pop-out: a window that lets the
   *  mouse through cannot be clicked to undo it. */
  onOsPipRestoreCursor?: (streamId: string) => void;
  /** Closes a stream for this viewer (the voice room's "stop watching"). */
  onStopWatch?: (streamId: string) => void;
  /** Asks the hub to replay a stream from its last keyframe: the viewer has
   *  started a broken stream over and needs a header to play again. */
  onLiveBroken?: (streamId: string) => void;
  /** "rtc" on a hub that carries streams over WebRTC: the app hands each
   *  stream over with `attachStream` and no chunk player is set up. */
  transport?: "chunks" | "rtc";
}

type MediaSourceCtor = typeof MediaSource;

/** The MSE constructor this browser offers. iPhone Safari has no
 *  `MediaSource`, only `ManagedMediaSource` (iOS 17.1+); calling the missing
 *  one threw inside an effect and took the whole app down with it. */
export function pickMediaSource(scope: object = globalThis): MediaSourceCtor | null {
  const g = scope as { MediaSource?: MediaSourceCtor; ManagedMediaSource?: MediaSourceCtor };
  return g.MediaSource ?? g.ManagedMediaSource ?? null;
}

interface StreamState {
  mediaSource: MediaSource;
  sourceBuffer: SourceBuffer | null;
  queue: ArrayBuffer[];
  busy: boolean;
  objectUrl: string;
  mime: string;
  /** A header has arrived for this media source. */
  started: boolean;
  /** Where the buffered media ended, and when it last grew. */
  bufferedEnd: number;
  grewAt: number;
}

/** How long appended chunks may go without adding media before the viewer
 *  starts the stream over. */
const STALL_MS = 6000;

const ScreenShareViewer = forwardRef<ScreenShareViewerRef, Props>(
  (
    {
      streams,
      mediaOutputDeviceId,
      onOpenOsPipWindow,
      onCloseOsPipWindow,
      onOsPipChunk,
      onOsPipStop,
      onListenOsPipClose,
      onOsPipRestoreCursor,
      onStopWatch,
      onLiveBroken,
      transport = "chunks",
    },
    ref,
  ) => {
    const { t } = useTranslation();
    const streamStates = useRef<Map<string, StreamState>>(new Map());
    const videoRefs = useRef<Map<string, HTMLVideoElement | null>>(new Map());
    const webrtcStreams = useRef<Map<string, MediaStream>>(new Map());
    const [volumes, setVolumes] = useState<Record<string, number>>({});
    // Stream ids with a pop-out window open; the ref is what the chunk path
    // reads, the state what renders.
    const [osPipOpen, setOsPipOpen] = useState<ReadonlySet<string>>(new Set());
    const osPipOpenRef = useRef<Set<string>>(new Set());
    const unlistenOsPipClose = useRef<Map<string, () => void>>(new Map());
    // A window opened mid-stream needs the init segment before any chunk
    // after it will decode.
    const initChunks = useRef<Map<string, ArrayBuffer>>(new Map());
    const MediaSourceImpl = pickMediaSource();
    // attachStream fills a ref; this re-renders so a WebRTC stream replaces
    // the "can't play" notice on a browser without MSE.
    const [, setRtcVersion] = useState(0);

    const osPipSupported = !!onOpenOsPipWindow && !!onCloseOsPipWindow;
    const markOsPipClosed = useCallback((streamId: string) => {
      osPipOpenRef.current.delete(streamId);
      setOsPipOpen(new Set(osPipOpenRef.current));
      unlistenOsPipClose.current.get(streamId)?.();
      unlistenOsPipClose.current.delete(streamId);
    }, []);

    const toggleOsPip = useCallback(async (streamId: string) => {
      if (osPipOpenRef.current.has(streamId)) {
        await onCloseOsPipWindow?.(streamId).catch(() => {});
        markOsPipClosed(streamId);
        return;
      }

      try {
        await onOpenOsPipWindow?.(streamId);
      } catch {
        return;
      }
      osPipOpenRef.current.add(streamId);
      setOsPipOpen(new Set(osPipOpenRef.current));
      const init = initChunks.current.get(streamId);
      if (init) onOsPipChunk?.(streamId, init);

      unlistenOsPipClose.current.get(streamId)?.();
      const unlisten = onListenOsPipClose?.(streamId, () => markOsPipClosed(streamId));
      if (unlisten) unlistenOsPipClose.current.set(streamId, unlisten);
    }, [onOpenOsPipWindow, onCloseOsPipWindow, onListenOsPipClose, onOsPipChunk, markOsPipClosed]);

    useEffect(() => {
      const listeners = unlistenOsPipClose.current;
      return () => { for (const u of listeners.values()) u(); };
    }, []);

    // A late viewer holds the first chunk and then a gap up to the next
    // keyframe; the player stalls at the gap. Jump to the newest buffered
    // range, and stay near its end so a live does not drift behind.
    function catchUpToLive(el: HTMLVideoElement | null | undefined) {
      if (!el || el.buffered.length === 0) return;
      const last = el.buffered.length - 1;
      const start = el.buffered.start(last);
      const end = el.buffered.end(last);
      if (el.currentTime < start || end - el.currentTime > 3) {
        el.currentTime = Math.max(start, end - 0.5);
      }
    }

    const onLiveBrokenRef = useRef(onLiveBroken);
    onLiveBrokenRef.current = onLiveBroken;
    const lastRestart = useRef<Map<string, number>>(new Map());

    function openSource(streamId: string, mime: string) {
      if (!MediaSourceImpl) return;
      const ms = new MediaSourceImpl();
      const objectUrl = URL.createObjectURL(ms);
      const state: StreamState = {
        mediaSource: ms,
        sourceBuffer: null,
        queue: [],
        busy: false,
        objectUrl,
        mime,
        started: false,
        bufferedEnd: 0,
        grewAt: 0,
      };
      streamStates.current.set(streamId, state);

      ms.addEventListener("sourceopen", () => {
        try {
          const sb = ms.addSourceBuffer(MediaSourceImpl.isTypeSupported(mime) ? mime : "video/webm");
          state.sourceBuffer = sb;
          sb.addEventListener("updateend", () => {
            state.busy = false;
            // A chunk that lands out of place (a cut element, bytes the parser
            // cannot place) does not always fail: the parser can take it as
            // the start of an element and swallow every chunk after it, with
            // no error and a picture that never moves again (#761). Appends
            // that stop adding media are that state.
            const end = sb.buffered.length > 0 ? sb.buffered.end(sb.buffered.length - 1) : 0;
            if (end > state.bufferedEnd) {
              state.bufferedEnd = end;
              state.grewAt = Date.now();
            } else if (state.started && Date.now() - state.grewAt > STALL_MS) {
              restartSource(streamId, ms, "chunks stopped adding media");
              return;
            }
            catchUpToLive(videoRefs.current.get(streamId));
            drainQueue(streamId);
          });
          sb.addEventListener("error", () => restartSource(streamId, ms, "a chunk failed to append"));
          drainQueue(streamId);
        } catch {}
      });

      const videoEl = videoRefs.current.get(streamId);
      if (videoEl) {
        videoEl.src = objectUrl;
        videoEl.play().catch(() => {});
      }
    }

    // A failed append ends the media source, and nothing after it decodes:
    // the picture froze for good while chunks kept arriving (#761). Start the
    // stream over on a fresh source and ask the hub for a replay, which
    // brings the header a fresh source needs. A source that keeps failing
    // starts over at most every two seconds.
    function restartSource(streamId: string, broken: MediaSource, reason: string) {
      const s = streamStates.current.get(streamId);
      if (!s || s.mediaSource !== broken) return;
      const wait = 2000 - (Date.now() - (lastRestart.current.get(streamId) ?? 0));
      if (wait > 0) {
        setTimeout(() => restartSource(streamId, broken, reason), wait);
        return;
      }
      lastRestart.current.set(streamId, Date.now());
      console.warn(`[live] ${streamId}: ${reason}; starting over`);
      try { if (s.mediaSource.readyState === "open") s.mediaSource.endOfStream(); } catch {}
      URL.revokeObjectURL(s.objectUrl);
      streamStates.current.delete(streamId);
      openSource(streamId, s.mime);
      onLiveBrokenRef.current?.(streamId);
    }

    function drainQueue(streamId: string) {
      const s = streamStates.current.get(streamId);
      if (!s || !s.sourceBuffer || s.busy || s.queue.length === 0) return;
      const chunk = s.queue.shift()!;
      s.busy = true;
      try {
        s.sourceBuffer.appendBuffer(chunk);
      } catch {
        s.busy = false;
        drainQueue(streamId);
      }
    }

    // Read through a ref so the handle below can be built once: a handle
    // rebuilt every render detaches and reattaches the ref on every commit,
    // which the app reads as the viewer mounting again (and resubscribes).
    const osPip = useRef({ onOsPipChunk, onOsPipStop });
    osPip.current = { onOsPipChunk, onOsPipStop };

    useImperativeHandle(ref, () => ({
      appendChunk(streamId, isInit, data) {
        const s = streamStates.current.get(streamId);
        if (!s) return;

        if (isInit) initChunks.current.set(streamId, data);
        if (osPipOpenRef.current.has(streamId)) osPip.current.onOsPipChunk?.(streamId, data);

        if (!isInit && !s.started) {
          // Every live chunk of the channel reaches us, opened or not, and a
          // fresh media source can see some before the replay's header.
          // Appended without it they fail, and the media source ends: the
          // picture never came back (#761).
          return;
        }
        if (isInit) {
          s.started = true;
          s.grewAt = Date.now();
          // A header is a replay starting over (a stream opened again, a
          // second subscribe, a viewer remount): what is queued and what the
          // parser holds belong to the replay before it. Queued behind it
          // instead, before the source buffer existed, two replays ran into
          // each other and the picture froze for good.
          s.queue = [data];
          if (s.sourceBuffer) {
            try { if (s.sourceBuffer.updating) s.sourceBuffer.abort(); } catch { /* source buffer gone */ }
            s.busy = false;
          }
          drainQueue(streamId);
          return;
        }

        s.queue.push(data);
        drainQueue(streamId);
      },

      stopStream(streamId) {
        const s = streamStates.current.get(streamId);
        if (s) {
          try {
            if (s.mediaSource.readyState === "open") s.mediaSource.endOfStream();
          } catch {}
          URL.revokeObjectURL(s.objectUrl);
          streamStates.current.delete(streamId);
        }
        webrtcStreams.current.delete(streamId);
        const el = videoRefs.current.get(streamId);
        if (el) { el.srcObject = null; }

        initChunks.current.delete(streamId);
        if (osPipOpenRef.current.has(streamId)) osPip.current.onOsPipStop?.(streamId);
      },

      attachStream(streamId, stream) {
        webrtcStreams.current.set(streamId, stream);
        setRtcVersion((v) => v + 1);
        const el = videoRefs.current.get(streamId);
        if (el) {
          el.srcObject = stream;
          el.play().catch(() => {});
        }
      },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- built once; see osPip
    }), []);

    useEffect(() => {
      const currentIds = new Set(streams.map((s) => s.stream_id));

      for (const [id, state] of streamStates.current) {
        if (!currentIds.has(id)) {
          try {
            if (state.mediaSource.readyState === "open") state.mediaSource.endOfStream();
          } catch {}
          URL.revokeObjectURL(state.objectUrl);
          streamStates.current.delete(id);
        }
      }

      for (const stream of streams) {
        if (streamStates.current.has(stream.stream_id)) continue;
        if (!MediaSourceImpl || transport === "rtc") continue;

        openSource(stream.stream_id, stream.mime);
      }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- openSource reads refs only
    }, [streams, MediaSourceImpl, transport]);

    // Apply the selected audio output device to all video elements whenever it changes.
    useEffect(() => {
      if (!mediaOutputDeviceId) return;
      for (const [, el] of videoRefs.current) {
        if (el && "setSinkId" in el) {
          // setSinkId is a non-standard extension; cast to any to avoid TS complaints.
          (el as HTMLVideoElement & { setSinkId(id: string): Promise<void> })
            .setSinkId(mediaOutputDeviceId)
            .catch(() => {});
        }
      }
    }, [mediaOutputDeviceId, streams]);

    // Group streams by sharer so each concurrent sharer gets their own panel.
    const sharerMap = new Map<string, { screen: ActiveStream | null; webcam: ActiveStream | null }>();
    for (const s of streams) {
      const entry = sharerMap.get(s.sharer_pubkey) ?? { screen: null, webcam: null };
      if (s.kind === "screen" && !entry.screen) entry.screen = s;
      else if (s.kind === "webcam" && !entry.webcam) entry.webcam = s;
      else if (s.kind !== "webcam" && !entry.screen) entry.screen = s;
      sharerMap.set(s.sharer_pubkey, entry);
    }
    const sharers = [...sharerMap.entries()];

    function renderVideo(stream: ActiveStream, className: string) {
      if (transport !== "rtc" && !MediaSourceImpl && !webrtcStreams.current.has(stream.stream_id)) {
        return (
          <p key={stream.stream_id} className={`muted ${className}`}>
            {t("voice.share.unsupported")}
          </p>
        );
      }
      return (
        <video
          key={stream.stream_id}
          className={className}
          autoPlay
          muted
          playsInline
          // ManagedMediaSource plays only when remote playback (AirPlay) is
          // off or explicitly wired up; a screen share has no use for it.
          disableRemotePlayback
          onError={(e) => {
            const s = streamStates.current.get(stream.stream_id);
            if (s && e.currentTarget.src === s.objectUrl) {
              restartSource(stream.stream_id, s.mediaSource, `the player failed (${e.currentTarget.error?.message || e.currentTarget.error?.code})`);
            }
          }}
          ref={(el) => {
            videoRefs.current.set(stream.stream_id, el);
            if (el) {
              const rtcStream = webrtcStreams.current.get(stream.stream_id);
              if (rtcStream) {
                if (el.srcObject !== rtcStream) { el.srcObject = rtcStream; el.play().catch(() => {}); }
              } else {
                const s = streamStates.current.get(stream.stream_id);
                if (s && el.src !== s.objectUrl) { el.src = s.objectUrl; el.play().catch(() => {}); }
              }
            }
          }}
        />
      );
    }

    return (
      <div className="screen-share-panel">
        {sharers.map(([sharerPubkey, { screen: screenStream, webcam: webcamStream }]) => {
          // A camera opened without the screen it came with (small rooms
          // open cameras by themselves) is the picture, not an overlay.
          const mainStream = screenStream ?? webcamStream;
          const overlayStream = screenStream ? webcamStream : null;
          if (!mainStream) return null;
          const audioStream = streams.find(
            (s) => s.sharer_pubkey === sharerPubkey && s.has_audio
          );
          return (
            <div key={sharerPubkey} className="screen-share-main-wrap">
              <div className="screen-share-tile-actions">
                <button
                  type="button"
                  className="btn-small"
                  onClick={(e) => { void (e.currentTarget.closest(".screen-share-main-wrap") as HTMLElement | null)?.requestFullscreen?.(); }}
                >
                  {t("voice.share.fullscreen")}
                </button>
                {onStopWatch && (
                  <button
                    type="button"
                    className="btn-small btn-secondary"
                    onClick={() => { onStopWatch(mainStream.stream_id); if (overlayStream) onStopWatch(overlayStream.stream_id); }}
                  >
                    {t("voice.share.stop_watching")}
                  </button>
                )}
              </div>
              {renderVideo(mainStream, "main-stream")}
              {overlayStream && renderVideo(overlayStream, "webcam-overlay")}
              {osPipSupported && (
                <button
                  className="pip-btn pip-btn--os"
                  style={{
                    right: "var(--space-2)",
                    opacity: osPipOpen.has(mainStream.stream_id) ? 1 : undefined,
                  }}
                  title={osPipOpen.has(mainStream.stream_id) ? t("voice.share.window_exit") : t("voice.share.window_enter")}
                  onClick={() => toggleOsPip(mainStream.stream_id)}
                >
                  {osPipOpen.has(mainStream.stream_id) ? "⬇" : "⬆"}
                </button>
              )}
              {onOsPipRestoreCursor && osPipOpen.has(mainStream.stream_id) && (
                <button
                  className="pip-btn pip-btn--os"
                  style={{ right: "calc(var(--space-2) + 34px)" }}
                  title={t("voice.share.window_restore_cursor")}
                  aria-label={t("voice.share.window_restore_cursor")}
                  onClick={() => onOsPipRestoreCursor(mainStream.stream_id)}
                >
                  ↖
                </button>
              )}
              {audioStream && (
                <div className="screen-share-volume">
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    title={t("voice.share.volume")}
                    value={volumes[audioStream.stream_id] ?? 1}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setVolumes((prev) => ({ ...prev, [audioStream.stream_id]: v }));
                      const el = videoRefs.current.get(audioStream.stream_id);
                      if (el) { el.volume = v; el.muted = v === 0; }
                    }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  }
);

ScreenShareViewer.displayName = "ScreenShareViewer";

export { ScreenShareViewer };
