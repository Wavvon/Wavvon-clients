import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ScreenShareOpts, ScreenShareViewerRef, StreamLimits } from "@wavvon/ui";
import { shareVideoConstraints, declaredQuality } from "@wavvon/ui";
import { StreamRtc, type SharedStream } from "@wavvon/sdk";
import i18n from "@wavvon/i18n";
import { activeHubSupports, activeSession, get_hub_ws_info } from "@platform";
import type { ActiveStream, HubStreamInfo } from "../types";

interface UseScreenShareParams {
  activeHubIdRef: React.MutableRefObject<string | null>;
  showHubError: (msg: string) => void;
}

// Outbound screen share, the lives announced to us, and which of them we
// opened. A stream travels over WebRTC through the hub (screen-share-sfu.md):
// opening one is a receive-only connection and the viewer plays its
// MediaStream. Nothing opens by itself (#259). A hub without `streams.webrtc`
// can be neither shared to nor watched.
export function useScreenShare({ activeHubIdRef, showHubError }: UseScreenShareParams) {
  // A viewer that mounts again (the stage switching layout, the member coming
  // back to the room) holds no MediaStream and shows black: hand it the open ones.
  const screenShareViewerRef = useMemo(() => {
    let current: ScreenShareViewerRef | null = null;
    let mountedBefore = false;
    return {
      get current() { return current; },
      set current(next: ScreenShareViewerRef | null) {
        const remount = next !== null && current === null && mountedBefore;
        current = next;
        if (next) mountedBefore = true;
        if (remount) queueMicrotask(() => resyncRef.current());
      },
    };
  }, []);
  const resyncRef = useRef<() => void>(() => {});
  const [liveStreams, setLiveStreams] = useState<(ActiveStream & { channel_id: string })[]>([]);
  const [openedIds, setOpenedIds] = useState<Set<string>>(new Set());
  // Opened, by stream id, with the channel the subscribe names.
  const requested = useRef<Map<string, string>>(new Map());
  const screenShareSessionRef = useRef<SharedStream | null>(null);
  const cameraSessionRef = useRef<SharedStream | null>(null);
  const [sharing, setSharing] = useState(false);
  const [shareKbps, setShareKbps] = useState(0);
  const [shareLocalStream, setShareLocalStream] = useState<MediaStream | null>(null);
  const [hubStreams, setHubStreams] = useState<HubStreamInfo[]>([]);
  const [showHubStreams, setShowHubStreams] = useState(false);
  // The channel the share dialog is open for; the share starts once it closes.
  const [shareDialogFor, setShareDialogFor] = useState<string | null>(null);
  const liveRef = useRef(liveStreams);
  liveRef.current = liveStreams;
  // One StreamRtc per hub socket: a reconnect closes the hub side of every
  // connection, so a new socket starts over.
  const rtcRef = useRef<{ ws: unknown; rtc: StreamRtc } | null>(null);
  const rtcMedia = useRef<Map<string, MediaStream>>(new Map());
  const onRtcFailed = useRef<(streamId: string, role: "publish" | "view") => void>(() => {});
  function streamRtc(): StreamRtc | null {
    if (!activeHubSupports("streams.webrtc")) return null;
    const ws = activeSession().ws;
    if (!ws) return null;
    if (rtcRef.current?.ws !== ws) {
      rtcRef.current?.rtc.closeAll();
      rtcRef.current = {
        ws,
        rtc: new StreamRtc((m) => ws.send(m), { onFailed: (id, role) => onRtcFailed.current(id, role) }),
      };
    }
    return rtcRef.current.rtc;
  }

  function openRtc(streamId: string) {
    const rtc = streamRtc();
    if (!rtc) return;
    const hasAudio = liveRef.current.find((s) => s.stream_id === streamId)?.has_audio ?? false;
    rtc.view(streamId, hasAudio).then((media) => {
      if (!requested.current.has(streamId)) return;
      rtcMedia.current.set(streamId, media);
      screenShareViewerRef.current?.attachStream(streamId, media);
    }).catch((e: unknown) => {
      if (!requested.current.has(streamId)) return;
      const msg = e instanceof Error ? e.message : String(e);
      if (msg !== "closed") showHubError("Live: " + msg);
    });
  }

  // Per-instance teardown on unmount (key-remounted account switch etc.);
  // module-level WS sessions are reset separately by AccountRoot.
  useEffect(() => {
    return () => {
      screenShareSessionRef.current?.stop();
      rtcRef.current?.rtc.closeAll();
    };
  }, []);

  function handleStartShare(channelId: string) {
    if (!sharing) setShareDialogFor(channelId);
  }

  // Stable, so the dialog fetches once per opening.
  const loadStreamLimits = useCallback(async (): Promise<StreamLimits | undefined> => {
    const res = await fetch(`${get_hub_ws_info().hub_url.replace(/\/+$/, "")}/info`);
    return ((await res.json()) as { stream_limits?: StreamLimits }).stream_limits;
  }, []);

  async function handleShareChosen({ quality, includeWebcam, webcamDeviceId }: ScreenShareOpts) {
    const channelId = shareDialogFor;
    setShareDialogFor(null);
    if (sharing || !channelId) return;
    const ws = activeSession().ws;
    if (!ws) { showHubError("Not connected"); return; }
    const rtc = streamRtc();
    if (!rtc) { showHubError("Screen share: " + i18n.t("voice.share.hub_too_old")); return; }
    const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));
    let screen: MediaStream;
    try {
      screen = await navigator.mediaDevices.getDisplayMedia({
        video: shareVideoConstraints(quality),
        audio: quality.audio,
      });
    } catch (e) {
      // getDisplayMedia rejects when the user cancels the picker — not an error.
      const msg = reason(e);
      if (!/denied|cancel|aborted|not allowed/i.test(msg)) showHubError("Screen share: " + msg);
      return;
    }
    const share = rtc.share(channelId, screen, {
      maxKbps: quality.kbps,
      declared: declaredQuality(quality, screen.getVideoTracks()[0]),
      onBitrate: setShareKbps,
      onEnded: () => {
        cameraSessionRef.current?.stop();
        cameraSessionRef.current = null;
        screenShareSessionRef.current = null;
        setSharing(false);
        setShareKbps(0);
        setShareLocalStream(null);
      },
    });
    screenShareSessionRef.current = share;
    setSharing(true);
    setShareLocalStream(screen);
    try {
      await share.ready;
    } catch (e) {
      showHubError("Screen share: " + reason(e));
      return;
    }
    if (!includeWebcam || screenShareSessionRef.current !== share) return;
    let camera: MediaStream;
    try {
      camera = await navigator.mediaDevices.getUserMedia({
        video: webcamDeviceId ? { deviceId: webcamDeviceId } : true,
        audio: false,
      });
    } catch (e) {
      // The camera is optional: the screen share goes on without it, but
      // the member asked for it and is told why it is missing.
      showHubError("Camera: " + reason(e));
      return;
    }
    // The share may have stopped while the browser asked for the camera.
    if (screenShareSessionRef.current !== share) {
      for (const track of camera.getTracks()) track.stop();
      return;
    }
    const webcam = rtc.share(channelId, camera, { kind: "webcam", maxKbps: 2500 });
    cameraSessionRef.current = webcam;
    webcam.ready.catch((e: unknown) => showHubError("Screen share: " + reason(e)));
  }

  function handleStopShare() {
    screenShareSessionRef.current?.stop();
  }

  function handleOpenHubStreams() {
    try { activeSession().ws?.requestStreamList(); } catch { /* ws not ready */ }
    setShowHubStreams(true);
  }
  function handleWatchStream(channelId: string, streamId: string) {
    if (!streamRtc()) { showHubError("Live: " + i18n.t("voice.share.hub_too_old")); return; }
    requested.current.set(streamId, channelId);
    // A live from another channel may not have been announced here.
    const listed = hubStreams.find((s) => s.stream_id === streamId);
    if (listed) {
      setLiveStreams((prev) => prev.some((s) => s.stream_id === streamId) ? prev : [...prev, { ...listed, channel_id: channelId }]);
    }
    setOpenedIds((prev) => new Set(prev).add(streamId));
  }
  function handleStopWatchStream(_channelId: string, streamId: string) {
    requested.current.delete(streamId);
    rtcMedia.current.delete(streamId);
    rtcRef.current?.rtc.closeView(streamId);
    setOpenedIds((prev) => { const next = new Set(prev); next.delete(streamId); return next; });
    screenShareViewerRef.current?.stopStream(streamId);
  }

  const openRtcRef = useRef(openRtc);
  openRtcRef.current = openRtc;
  const sent = useRef<Set<string>>(new Set());
  useEffect(() => {
    for (const id of openedIds) {
      if (sent.current.has(id)) continue;
      if (!requested.current.has(id)) continue;
      sent.current.add(id);
      openRtcRef.current(id);
    }
    for (const id of sent.current) if (!openedIds.has(id)) sent.current.delete(id);
  }, [openedIds]);

  onRtcFailed.current = (streamId, role) => {
    if (role === "publish") {
      showHubError("Screen share: the connection to the hub was lost");
      handleStopShare();
    } else if (requested.current.has(streamId)) {
      rtcMedia.current.delete(streamId);
      setTimeout(() => { if (requested.current.has(streamId)) openRtc(streamId); }, 1000);
    }
  };

  resyncRef.current = () => {
    // A viewer mounted again holds no MediaStream: hand it the ones open.
    for (const [id, media] of rtcMedia.current) screenShareViewerRef.current?.attachStream(id, media);
  };

  function resubscribeStreams() {
    for (const id of requested.current.keys()) openRtc(id);
  }

  function forget(streamId: string) {
    requested.current.delete(streamId);
    rtcMedia.current.delete(streamId);
    rtcRef.current?.rtc.closeView(streamId);
    setOpenedIds((prev) => { if (!prev.has(streamId)) return prev; const next = new Set(prev); next.delete(streamId); return next; });
    setLiveStreams((prev) => prev.filter((s) => s.stream_id !== streamId));
    screenShareViewerRef.current?.stopStream(streamId);
  }

  const activeScreenShares = useMemo(
    () => liveStreams.filter((s) => openedIds.has(s.stream_id)),
    [liveStreams, openedIds],
  );

  // WS arm — plugged into App's handler registry.
  function onScreenShare(raw: unknown) {
    const m = raw as Record<string, unknown>;
    if (rtcRef.current?.rtc.handle(m)) return;
    if (m._hub_id !== activeHubIdRef.current) return;
    if (m.type === "screen_share_started") {
      const ev = m as unknown as ActiveStream & { channel_id: string; _hub_id: string };
      setLiveStreams((prev) => {
        if (prev.some((s) => s.stream_id === ev.stream_id)) return prev;
        return [...prev, { channel_id: ev.channel_id, stream_id: ev.stream_id, sharer_pubkey: ev.sharer_pubkey, kind: ev.kind, mime: ev.mime, has_audio: ev.has_audio }];
      });
      // Keep the cross-channel discovery list live.
      setHubStreams((prev) => prev.some((s) => s.stream_id === ev.stream_id) ? prev : [...prev, {
        channel_id: ev.channel_id, stream_id: ev.stream_id, sharer_pubkey: ev.sharer_pubkey, kind: ev.kind, mime: ev.mime, has_audio: ev.has_audio,
      }]);
    } else if (m.type === "screen_share_stopped") {
      const streamId = m.stream_id as string;
      forget(streamId);
      setHubStreams((prev) => prev.filter((s) => s.stream_id !== streamId));
    } else if (m.type === "hub_streams") {
      setHubStreams((m.streams as HubStreamInfo[]) ?? []);
    }
  }

  return {
    screenShareViewerRef,
    activeScreenShares,
    liveStreams,
    openedIds,
    sharing,
    shareKbps,
    shareLocalStream,
    hubStreams,
    showHubStreams,
    setShowHubStreams,
    handleStartShare,
    shareDialogFor,
    setShareDialogFor,
    loadStreamLimits,
    handleShareChosen,
    handleStopShare,
    handleOpenHubStreams,
    handleWatchStream,
    handleStopWatchStream,
    onScreenShare,
    resubscribeStreams,
  };
}
