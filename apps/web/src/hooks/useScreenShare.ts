import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ScreenShareOpts, ScreenShareViewerRef, StreamLimits } from "@wavvon/ui";
import { shareVideoConstraints, declaredQuality } from "@wavvon/ui";
import { StreamRtc, type SharedStream } from "@wavvon/sdk";
import i18n from "@wavvon/i18n";
import { activeSession, readInfo } from "@platform";
import { hubLink, linkSupports, type VisitLease } from "../platform/allianceVisit";
import type { Channel } from "@shared/types";
import type { ActiveStream, HubStreamInfo } from "../types";

interface UseScreenShareParams {
  activeHubIdRef: React.MutableRefObject<string | null>;
  showHubError: (msg: string) => void;
  /** The voice room we are in, on whichever hub: what a share is sent into. */
  room: { channelId: string; hubUrl: string; linkId: string } | null;
  /** The visit to an ally's room; "here" once the channel is open on a hub the
   *  member is in, null when it was refused. */
  visitRoom: (channel: Channel) => Promise<VisitLease | "here" | null>;
  channelById: (id: string) => Channel | undefined;
}

interface Watched {
  linkId: string;
  /** Goes up once its picture arrived. */
  shown: boolean;
  lease?: VisitLease;
}

// Outbound screen share, the lives announced to us, and which of them we
// opened. A stream travels over WebRTC through the hub (screen-share-sfu.md):
// opening one is a receive-only connection and the viewer plays its
// MediaStream. Nothing opens by itself (#259). A hub without `streams.webrtc`
// can be neither shared to nor watched.
export function useScreenShare({ activeHubIdRef, showHubError, room, visitRoom, channelById }: UseScreenShareParams) {
  const roomRef = useRef(room);
  roomRef.current = room;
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
  const [liveStreams, setLiveStreams] = useState<(ActiveStream & { channel_id: string; from?: string })[]>([]);
  const [openedIds, setOpenedIds] = useState<Set<string>>(new Set());
  // Opened, by stream id. A live keeps playing while another hub is open.
  const requested = useRef<Map<string, Watched>>(new Map());
  const screenShareSessionRef = useRef<SharedStream | null>(null);
  const cameraSessionRef = useRef<SharedStream | null>(null);
  const shareLinkRef = useRef<string | null>(null);
  // Goes up with every start and stop, so a capture chosen after the member
  // left the room is released instead of shared.
  const attemptRef = useRef(0);
  const [sharing, setSharing] = useState(false);
  const [shareKbps, setShareKbps] = useState(0);
  const [shareLocalStream, setShareLocalStream] = useState<MediaStream | null>(null);
  const [hubStreams, setHubStreams] = useState<HubStreamInfo[]>([]);
  const [showHubStreams, setShowHubStreams] = useState(false);
  // The share dialog is open; the share starts once it closes.
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const liveRef = useRef(liveStreams);
  liveRef.current = liveStreams;
  // One StreamRtc per hub or visit, replaced with its socket: the hub closes its side
  // of every connection with the socket that asked for it.
  const rtcs = useRef<Map<string, { link: unknown; rtc: StreamRtc }>>(new Map());
  const rtcMedia = useRef<Map<string, MediaStream>>(new Map());
  const onRtcFailed = useRef<(streamId: string, role: "publish" | "view") => void>(() => {});
  function streamRtc(linkId: string): StreamRtc | null {
    if (!linkSupports(linkId, "streams.webrtc")) return null;
    const link = hubLink(linkId);
    if (!link) return null;
    const held = rtcs.current.get(linkId);
    if (held?.link === link) return held.rtc;
    held?.rtc.closeAll();
    const rtc = new StreamRtc((m) => link.send(m), { onFailed: (id, role) => onRtcFailed.current(id, role) });
    rtcs.current.set(linkId, { link, rtc });
    return rtc;
  }

  function openRtc(streamId: string) {
    const watched = requested.current.get(streamId);
    // While the socket is down nothing can be asked; its return opens it again.
    if (!watched || !hubLink(watched.linkId)?.isOpen()) return;
    const rtc = streamRtc(watched.linkId);
    if (!rtc) return;
    const hasAudio = liveRef.current.find((s) => s.stream_id === streamId)?.has_audio ?? false;
    rtc.view(streamId, hasAudio).then((media) => {
      if (requested.current.get(streamId) !== watched) return;
      watched.shown = true;
      rtcMedia.current.set(streamId, media);
      screenShareViewerRef.current?.attachStream(streamId, media);
    }).catch((e: unknown) => {
      if (requested.current.get(streamId) !== watched) return;
      const msg = e instanceof Error ? e.message : String(e);
      if (msg === "closed" || !hubLink(watched.linkId)?.isOpen()) return;
      // A live that ended while the hub was away was never announced as over.
      if (msg.startsWith("No active stream")) forget(streamId);
      else handleStopWatchStream("", streamId);
      if (!watched.shown) showHubError("Live: " + msg);
    });
  }

  // Per-instance teardown on unmount (key-remounted account switch etc.);
  // module-level WS sessions are reset separately by AccountRoot.
  useEffect(() => {
    return () => {
      attemptRef.current++;
      screenShareSessionRef.current?.stop();
      for (const { rtc } of rtcs.current.values()) rtc.closeAll();
      for (const { lease } of requested.current.values()) lease?.release();
    };
  }, []);

  function handleStartShare() {
    if (!sharing) setShareDialogOpen(true);
  }

  // Stable, so the dialog fetches once per opening.
  const loadStreamLimits = useCallback(async (): Promise<StreamLimits | undefined> => {
    const hubUrl = roomRef.current?.hubUrl ?? activeSession().hub_url;
    return (await readInfo<{ stream_limits?: StreamLimits }>(hubUrl)).stream_limits;
  }, []);

  async function handleShareChosen({ quality, includeWebcam, webcamDeviceId }: ScreenShareOpts) {
    setShareDialogOpen(false);
    if (sharing || !room) return;
    const { channelId, linkId } = room;
    if (!hubLink(linkId)?.isOpen()) { showHubError("Not connected"); return; }
    const rtc = streamRtc(linkId);
    if (!rtc) { showHubError("Screen share: " + i18n.t("voice.share.hub_too_old")); return; }
    const attempt = ++attemptRef.current;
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
    if (attemptRef.current !== attempt) {
      for (const track of screen.getTracks()) track.stop();
      return;
    }
    shareLinkRef.current = linkId;
    const share = rtc.share(channelId, screen, {
      maxKbps: quality.kbps,
      declared: declaredQuality(quality, screen.getVideoTracks()[0]),
      onBitrate: setShareKbps,
      onEnded: () => {
        cameraSessionRef.current?.stop();
        cameraSessionRef.current = null;
        screenShareSessionRef.current = null;
        shareLinkRef.current = null;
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

  // Also what leaving or changing the room does: a share ends with its room.
  function handleStopShare() {
    attemptRef.current++;
    setShareDialogOpen(false);
    screenShareSessionRef.current?.stop();
  }

  function handleOpenHubStreams() {
    try { activeSession().ws?.requestStreamList(); } catch { /* ws not ready */ }
    setShowHubStreams(true);
  }
  async function handleWatchStream(channelId: string, streamId: string) {
    // A live from another channel may not have been announced here.
    const listed = hubStreams.find((s) => s.stream_id === streamId);
    const channel = channelById(channelId);
    let linkId = activeHubIdRef.current;
    let lease: VisitLease | undefined;
    if (channel?.allied && !requested.current.has(streamId)) {
      try {
        const got = await visitRoom(channel);
        if (!got) return;
        if (got !== "here") { lease = got; linkId = got.visit.linkId; }
        else linkId = activeHubIdRef.current;
      } catch (e) {
        showHubError("Live: " + (e instanceof Error ? e.message : String(e)));
        return;
      }
      // Asked twice while it was connecting, or over by now.
      if (requested.current.has(streamId)) { lease?.release(); return; }
    }
    if (!linkId || !streamRtc(linkId)) {
      lease?.release();
      showHubError("Live: " + i18n.t("voice.share.hub_too_old"));
      return;
    }
    if (!requested.current.has(streamId)) requested.current.set(streamId, { linkId, shown: false, lease });
    if (listed) {
      setLiveStreams((prev) => prev.some((s) => s.stream_id === streamId) ? prev : [...prev, { ...listed, channel_id: channelId }]);
    }
    setOpenedIds((prev) => new Set(prev).add(streamId));
  }
  function closeView(streamId: string) {
    const watched = requested.current.get(streamId);
    if (watched) rtcs.current.get(watched.linkId)?.rtc.closeView(streamId);
    watched?.lease?.release();
    requested.current.delete(streamId);
    rtcMedia.current.delete(streamId);
  }
  function handleStopWatchStream(_channelId: string, streamId: string) {
    closeView(streamId);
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
      showHubError(i18n.t("errors.screen_share_connection"));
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

  /** A hub's socket, or a visit's, came up or went down. The hub ended a share with the
   *  socket that announced it, and a new socket holds none of the lives open. */
  function onStreamSocket(linkId: string, connected: boolean) {
    if (!connected) {
      if (shareLinkRef.current !== linkId) return;
      showHubError(i18n.t("errors.screen_share_connection"));
      handleStopShare();
      return;
    }
    for (const [id, watched] of [...requested.current]) if (watched.linkId === linkId) openRtc(id);
  }

  function forget(streamId: string) {
    closeView(streamId);
    setOpenedIds((prev) => { if (!prev.has(streamId)) return prev; const next = new Set(prev); next.delete(streamId); return next; });
    setLiveStreams((prev) => prev.filter((s) => s.stream_id !== streamId));
    screenShareViewerRef.current?.stopStream(streamId);
  }

  const activeScreenShares = useMemo(
    () => liveStreams.filter((s) => openedIds.has(s.stream_id)),
    [liveStreams, openedIds],
  );

  // WS arm — plugged into App's handler registry. True when the message was
  // the answer to a share or a view of ours.
  function onScreenShare(raw: unknown): boolean {
    const m = raw as Record<string, unknown>;
    if (rtcs.current.get(m._hub_id as string)?.rtc.handle(m)) return true;
    // The lives of every hub are followed, so a room is right when the member
    // comes back to its hub; the discovery list is the open hub's.
    const here = m._hub_id === activeHubIdRef.current;
    if (m.type === "screen_share_started") {
      const ev = m as unknown as ActiveStream & { channel_id: string; _hub_id: string };
      setLiveStreams((prev) => {
        if (prev.some((s) => s.stream_id === ev.stream_id)) return prev;
        return [...prev, { channel_id: ev.channel_id, stream_id: ev.stream_id, sharer_pubkey: ev.sharer_pubkey, kind: ev.kind, mime: ev.mime, has_audio: ev.has_audio, from: ev._hub_id }];
      });
      // Keep the cross-channel discovery list live.
      if (here) setHubStreams((prev) => prev.some((s) => s.stream_id === ev.stream_id) ? prev : [...prev, {
        channel_id: ev.channel_id, stream_id: ev.stream_id, sharer_pubkey: ev.sharer_pubkey, kind: ev.kind, mime: ev.mime, has_audio: ev.has_audio,
      }]);
    } else if (m.type === "screen_share_stopped") {
      const streamId = m.stream_id as string;
      forget(streamId);
      setHubStreams((prev) => prev.filter((s) => s.stream_id !== streamId));
    } else if (m.type === "hub_streams") {
      const listed = new Set(((m.streams as HubStreamInfo[]) ?? []).map((s) => s.stream_id));
      // One that ended while this hub was away was never announced as over. One
      // being watched may come from another hub, which says so itself.
      setLiveStreams((prev) => prev.filter((s) => s.from !== m._hub_id || listed.has(s.stream_id) || requested.current.has(s.stream_id)));
      if (here) setHubStreams((m.streams as HubStreamInfo[]) ?? []);
    }
    return false;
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
    shareDialogOpen,
    setShareDialogOpen,
    loadStreamLimits,
    handleShareChosen,
    handleStopShare,
    handleOpenHubStreams,
    handleWatchStream,
    handleStopWatchStream,
    onScreenShare,
    onStreamSocket,
  };
}
