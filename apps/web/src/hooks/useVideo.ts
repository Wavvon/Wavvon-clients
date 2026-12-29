import { useState, useEffect, useRef } from "react";
import type { RefObject } from "react";
import { hubLink } from "../platform/allianceVisit";
import { CameraMesh } from "@wavvon/sdk";
import { BackgroundProcessor, loadBgMode, loadBgSource } from "@wavvon/ui";

// Bounds the messages held before the session exists: a roster, a few
// enables and one offer's ICE candidates fit with room to spare.
const MAX_EARLY_MESSAGES = 64;

export interface UseVideoParams {
  showHubError: (msg: string) => void;
  publicKeyRef: RefObject<string | null>;
}

// Camera video (full-mesh WebRTC over the voice hub's WebSocket). The
// session itself is created by useVoice at voice-join time (createVideoSession)
// so it catches the hub's video_participants roster; this hook only owns the
// camera on/off toggle, the local/remote streams, and background-effect wiring.
export function useVideo({ showHubError, publicKeyRef }: UseVideoParams) {
  // The room stays on the hub it was joined on while the member looks at others.
  const videoSessionRef = useRef<{ mesh: CameraMesh; linkId: string } | null>(null);
  // The hub pushes `video_participants` right after `voice_joined`, while the
  // session is only created once the voice transport is up. That roster was
  // dropped on every join, so a newcomer whose key sorts first, and is
  // therefore the one to offer, never offered to anyone already on camera
  // (Wavvon-clients#771). Messages wait here until the session exists.
  const earlyMessagesRef = useRef<Record<string, unknown>[]>([]);
  const backgroundProcessorRef = useRef<BackgroundProcessor | null>(null);
  // Goes up with every start and stop, so a camera that was still starting
  // when the member left or turned it off is released instead of shown.
  const attemptRef = useRef(0);
  const [videoEnabled, setVideoEnabled] = useState(false);
  const [localVideoStream, setLocalVideoStream] = useState<MediaStream | null>(null);
  const [remoteVideoStreams, setRemoteVideoStreams] = useState<Map<string, MediaStream>>(new Map());
  // Whose camera is on. Media is peer to peer and shows both sides' address,
  // so one opens only when the member asks for it.
  const [camerasOn, setCamerasOn] = useState<ReadonlySet<string>>(new Set());

  // Per-instance teardown on unmount (key-remounted account switch etc.);
  // module-level WS sessions are reset separately by AccountRoot.
  useEffect(() => {
    return () => {
      attemptRef.current++;
      videoSessionRef.current?.mesh.dispose();
      backgroundProcessorRef.current?.stop();
    };
  }, []);

  // Created on voice-join (camera off) so it catches the hub's
  // video_participants roster pushed at join time.
  function createVideoSession(channelId: string, linkId: string) {
    const myPk = publicKeyRef.current;
    if (!myPk) return;
    const mesh = new CameraMesh((m) => hubLink(linkId)?.send(m), channelId, {
      publicKey: myPk,
      onCameras: (keys) => setCamerasOn(new Set(keys)),
      onStream: (pk, s) => setRemoteVideoStreams((prev) => new Map(prev).set(pk, s)),
      onGone: (pk) => setRemoteVideoStreams((prev) => { const n = new Map(prev); n.delete(pk); return n; }),
      onRefused: (message) => {
        cameraOff();
        showHubError("Camera: " + message);
      },
    });
    videoSessionRef.current = { mesh, linkId };
    for (const m of earlyMessagesRef.current.splice(0)) handleVideoMessage(m);
  }

  function cameraOff() {
    attemptRef.current++;
    backgroundProcessorRef.current?.stop();
    backgroundProcessorRef.current = null;
    setLocalVideoStream(null);
    setVideoEnabled(false);
  }

  function watchCamera(publicKey: string, open: boolean) {
    const mesh = videoSessionRef.current?.mesh;
    if (open) mesh?.watch(publicKey);
    else mesh?.unwatch(publicKey);
  }

  // The camera belongs to the room: leaving it, or changing it, turns it off.
  function disposeVideo() {
    earlyMessagesRef.current = [];
    videoSessionRef.current?.mesh.dispose();
    videoSessionRef.current = null;
    setRemoteVideoStreams(new Map());
    setCamerasOn(new Set());
    cameraOff();
  }

  function handleVideoMessage(raw: Record<string, unknown>) {
    const session = videoSessionRef.current;
    if (session) {
      if (raw._hub_id === session.linkId) void session.mesh.handle(raw);
      return;
    }
    const held = earlyMessagesRef.current;
    held.push(raw);
    if (held.length > MAX_EARLY_MESSAGES) held.splice(0, held.length - MAX_EARLY_MESSAGES);
  }

  async function startCamera(deviceId?: string) {
    // Video is scoped to the voice channel you're in; the session was created
    // on voice-join so it already knows the participant roster.
    const session = videoSessionRef.current;
    if (!session) {
      showHubError("Join voice first to turn on your camera.");
      return;
    }
    const attempt = ++attemptRef.current;
    const superseded = () => attemptRef.current !== attempt || videoSessionRef.current !== session;
    try {
      // A device passed by the caller (e.g. the sidebar's quick-toggle,
      // which auto-picks a camera) wins over the one saved in Settings.
      let camId: string | null = deviceId ?? null;
      if (!camId) { try { camId = localStorage.getItem("wavvon.videoInputDevice"); } catch { /* ignore */ } }
      const raw = await navigator.mediaDevices.getUserMedia({
        video: camId ? { deviceId: { exact: camId } } : true,
        audio: false,
      });
      // Apply the chosen background effect (blur/image/video), if any, by
      // routing the raw camera through the segmentation compositor and sending
      // its processed stream instead.
      let stream = raw;
      let processor: BackgroundProcessor | null = null;
      const mode = superseded() ? "none" : loadBgMode();
      if (mode !== "none") {
        try {
          processor = new BackgroundProcessor(raw);
          stream = await processor.start(mode, loadBgSource());
        } catch {
          processor = null;
          stream = raw; // effect failed to init — fall back to the plain camera
        }
      }
      if (superseded()) {
        processor?.stop();
        for (const track of raw.getTracks()) track.stop();
        return;
      }
      backgroundProcessorRef.current = processor;
      setLocalVideoStream(stream);
      setVideoEnabled(true);
      session.mesh.enable(stream);
    } catch (e) {
      if (superseded()) return;
      const msg = e instanceof Error ? e.message : String(e);
      if (!/denied|not allowed|dismiss/i.test(msg)) showHubError("Camera: " + msg);
    }
  }

  async function handleToggleVideo(deviceId?: string) {
    if (videoEnabled) handleStopVideo();
    else await startCamera(deviceId);
  }

  function handleStopVideo() {
    // Keep the session alive (it tracks the roster) — just turn the camera off.
    videoSessionRef.current?.mesh.disable();
    cameraOff();
  }

  // Live background-effect changes from Settings while the camera is on:
  // re-run the capture pipeline so the new effect (or none) takes hold.
  const restartRef = useRef(() => {});
  restartRef.current = () => {
    if (!videoEnabled) return;
    handleStopVideo();
    void startCamera();
  };
  useEffect(() => {
    const onChange = () => restartRef.current();
    window.addEventListener("wavvon:bgchange", onChange);
    return () => window.removeEventListener("wavvon:bgchange", onChange);
  }, []);

  return {
    videoEnabled,
    localVideoStream,
    remoteVideoStreams,
    camerasOn,
    watchCamera,
    handleToggleVideo,
    handleStopVideo,
    handleVideoMessage,
    createVideoSession,
    disposeVideo,
  };
}
