import { useState, useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { CameraMesh } from "@wavvon/sdk";
import { BackgroundProcessor, loadBgMode, loadBgSource } from "@wavvon/ui";
import { listenerScope } from "../utils/listenerScope";

const CAMERA_DEVICE_KEY = "wavvon.videoInputDevice";

// Bounds the messages held before the room's mesh exists.
const MAX_EARLY_MESSAGES = 64;

// The shell's event name for each message of the hub socket the cameras follow:
// `voice-joined` comes again after a reconnect, `hub-error` carries a refusal.
const CAMERA_EVENTS = [
  "voice-joined",
  "hub-error",
  "video-participants",
  "video-participant-enabled",
  "video-participant-disabled",
  "video-offer-in",
  "video-answer-in",
  "video-ice-in",
  "video-request-in",
  "voice-participant-left",
];

type CameraMessage = { type: string; hub_id: string; channel_id: string } & Record<string, unknown>;

interface UseVideoParams {
  /** The hub the room is on, or the visit to it. */
  linkId: string | null;
  voiceChannelId: string | null;
  publicKey: string | null;
}

// Camera video in the voice room: the SDK's CameraMesh holds the connections,
// this hook the capture, the background effect and what the UI shows.
export function useVideo({ linkId, voiceChannelId, publicKey }: UseVideoParams) {
  const [videoEnabled, setVideoEnabled] = useState(false);
  const [processedStream, setProcessedStream] = useState<MediaStream | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<Map<string, MediaStream>>(new Map());
  // Whose camera is on. Media is peer to peer and shows both sides' address,
  // so one opens only when the member asks for it.
  const [camerasOn, setCamerasOn] = useState<ReadonlySet<string>>(new Set());
  const rawStream = useRef<MediaStream | null>(null);
  const bgProcessor = useRef<BackgroundProcessor | null>(null);
  const mesh = useRef<{ room: CameraMesh; linkId: string } | null>(null);
  // The hub lists the open cameras right at the join, before the render that
  // creates the mesh: messages wait here until it exists.
  const early = useRef<CameraMessage[]>([]);

  useEffect(() => {
    const scope = listenerScope();
    for (const name of CAMERA_EVENTS) {
      scope.add(listen<Omit<CameraMessage, "type">>(name, (e) => {
        const msg = { ...e.payload, type: name === "hub-error" ? "error" : name.replace(/-/g, "_") } as CameraMessage;
        if (mesh.current) {
          if (msg.hub_id === mesh.current.linkId) void mesh.current.room.handle(msg);
          return;
        }
        early.current.push(msg);
        if (early.current.length > MAX_EARLY_MESSAGES) early.current.shift();
      }));
    }
    return scope.close;
  }, []);

  useEffect(() => {
    if (!voiceChannelId || !publicKey || !linkId) return;
    const current = new CameraMesh(
      (msg) => { invoke("send_hub_ws_raw_to", { hubId: linkId, payload: JSON.stringify(msg) }).catch(console.warn); },
      voiceChannelId,
      {
        publicKey,
        onCameras: (keys) => setCamerasOn(new Set(keys)),
        onStream: (pk, stream) => setRemoteStreams((prev) => new Map(prev).set(pk, stream)),
        onGone: (pk) => setRemoteStreams((prev) => {
          const next = new Map(prev);
          next.delete(pk);
          return next;
        }),
        onRefused: releaseCamera,
      },
    );
    mesh.current = { room: current, linkId };
    for (const msg of early.current.splice(0)) if (msg.hub_id === linkId) void current.handle(msg);
    return () => {
      mesh.current = null;
      current.dispose();
      releaseCamera();
      setRemoteStreams(new Map());
      setCamerasOn(new Set());
    };
  }, [voiceChannelId, linkId, publicKey]);

  function watchCamera(pubkey: string, open: boolean) {
    if (open) mesh.current?.room.watch(pubkey);
    else mesh.current?.room.unwatch(pubkey);
  }

  function releaseCamera() {
    rawStream.current?.getTracks().forEach((t) => t.stop());
    rawStream.current = null;
    bgProcessor.current?.stop();
    bgProcessor.current = null;
    setProcessedStream(null);
    setVideoEnabled(false);
  }

  async function enableVideo(deviceId?: string) {
    const room = mesh.current?.room;
    if (!room) return;
    const targetDevice = deviceId ?? (localStorage.getItem(CAMERA_DEVICE_KEY) || undefined);
    try {
      const videoConstraint = targetDevice ? { deviceId: { exact: targetDevice } } : true;
      const stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraint, audio: false });
      rawStream.current = stream;
      const proc = new BackgroundProcessor(stream);
      bgProcessor.current = proc;
      const out = await proc.start(loadBgMode(), loadBgSource());
      // The member may have left the room, or pressed again, while the camera was starting.
      if (mesh.current?.room !== room || rawStream.current !== stream) {
        stream.getTracks().forEach((t) => t.stop());
        proc.stop();
        return;
      }
      setProcessedStream(out);
      setVideoEnabled(true);
      room.enable(out);
    } catch (e) {
      if (mesh.current?.room === room) releaseCamera();
      console.error("Camera access denied:", e);
    }
  }

  async function disableVideo() {
    mesh.current?.room.disable();
    releaseCamera();
  }

  // Settings → Camera changes the device or background effect through
  // localStorage and this event; restart the capture so a live call picks it up.
  const restartRef = useRef<() => Promise<void>>(async () => {});
  restartRef.current = async () => {
    if (!videoEnabled) return;
    await disableVideo();
    await enableVideo();
  };
  useEffect(() => {
    const onChange = () => { void restartRef.current(); };
    window.addEventListener("wavvon:bgchange", onChange);
    return () => window.removeEventListener("wavvon:bgchange", onChange);
  }, []);

  return { videoEnabled, processedStream, remoteStreams, camerasOn, watchCamera, enableVideo, disableVideo };
}
