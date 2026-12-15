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
  stopStream: (streamId: string) => void;
  /** Attaches the MediaStream a stream's WebRTC connection delivered. */
  attachStream: (streamId: string, stream: MediaStream) => void;
}

interface Props {
  streams: ActiveStream[];
  /** Routes playback through a non-default audio output device. */
  mediaOutputDeviceId?: string;
  /** Native OS pop-out windows, one per stream — a Tauri-only capability.
   *  The four are supplied together or not at all; omit to hide the
   *  affordance entirely (the browser's Picture-in-Picture still works). */
  onOpenOsPipWindow?: (streamId: string) => Promise<void>;
  onCloseOsPipWindow?: (streamId: string) => Promise<void>;
  onOsPipStop?: (streamId: string) => void;
  onListenOsPipClose?: (streamId: string, onClosed: () => void) => () => void;
  /** Turns click-through off on a stream's pop-out: a window that lets the
   *  mouse through cannot be clicked to undo it. */
  onOsPipRestoreCursor?: (streamId: string) => void;
  /** Closes a stream for this viewer (the voice room's "stop watching"). */
  onStopWatch?: (streamId: string) => void;
}

const ScreenShareViewer = forwardRef<ScreenShareViewerRef, Props>(
  (
    {
      streams,
      mediaOutputDeviceId,
      onOpenOsPipWindow,
      onCloseOsPipWindow,
      onOsPipStop,
      onListenOsPipClose,
      onOsPipRestoreCursor,
      onStopWatch,
    },
    ref,
  ) => {
    const { t } = useTranslation();
    const videoRefs = useRef<Map<string, HTMLVideoElement | null>>(new Map());
    const webrtcStreams = useRef<Map<string, MediaStream>>(new Map());
    const [volumes, setVolumes] = useState<Record<string, number>>({});
    const [osPipOpen, setOsPipOpen] = useState<ReadonlySet<string>>(new Set());
    const osPipOpenRef = useRef<Set<string>>(new Set());
    const unlistenOsPipClose = useRef<Map<string, () => void>>(new Map());
    // attachStream fills a ref; this re-renders so the stream gets its element.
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

      unlistenOsPipClose.current.get(streamId)?.();
      const unlisten = onListenOsPipClose?.(streamId, () => markOsPipClosed(streamId));
      if (unlisten) unlistenOsPipClose.current.set(streamId, unlisten);
    }, [onOpenOsPipWindow, onCloseOsPipWindow, onListenOsPipClose, markOsPipClosed]);

    useEffect(() => {
      const listeners = unlistenOsPipClose.current;
      return () => { for (const u of listeners.values()) u(); };
    }, []);

    // Read through a ref so the handle below can be built once: a handle
    // rebuilt every render detaches and reattaches the ref on every commit,
    // which the app reads as the viewer mounting again (and reattaches streams).
    const onOsPipStopRef = useRef(onOsPipStop);
    onOsPipStopRef.current = onOsPipStop;

    useImperativeHandle(ref, () => ({
      stopStream(streamId) {
        webrtcStreams.current.delete(streamId);
        const el = videoRefs.current.get(streamId);
        if (el) { el.srcObject = null; }

        if (osPipOpenRef.current.has(streamId)) onOsPipStopRef.current?.(streamId);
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
    }), []);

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
      return (
        <video
          key={stream.stream_id}
          className={className}
          autoPlay
          muted
          playsInline
          ref={(el) => {
            videoRefs.current.set(stream.stream_id, el);
            if (el) {
              const rtcStream = webrtcStreams.current.get(stream.stream_id);
              if (rtcStream && el.srcObject !== rtcStream) { el.srcObject = rtcStream; el.play().catch(() => {}); }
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
