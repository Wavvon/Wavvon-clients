import { useCallback, useRef, useState } from "react";
import { shareVideoConstraints, shareRecorderOptions, declaredQuality, type StreamLimits } from "@wavvon/ui";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { invoke } from "@tauri-apps/api/core";
import type { ScreenShareOpts } from "../types";
import i18n from "@wavvon/i18n";
import { StreamRtc } from "@wavvon/core";

interface WsInfo {
  hub_url: string;
  token: string;
}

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

function buildWsUrl(hubUrl: string, token: string): string {
  return `${hubUrl.replace(/^http/, "ws")}/ws?token=${encodeURIComponent(token)}`;
}

// On a hub with `streams.webrtc` each stream goes to the hub over WebRTC
// (screen-share-sfu.md), as web sends it; otherwise over the chunk relay.
export function useScreenShare(hubId: string | null, channelId: string | null) {
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kbps, setKbps] = useState(0);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const recordersRef = useRef<MediaRecorder[]>([]);
  const streamsRef = useRef<MediaStream[]>([]);
  const streamIdsRef = useRef<string[]>([]);
  const bytesInWindowRef = useRef(0);
  const kbpsIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rtcRef = useRef<StreamRtc | null>(null);

  // Stable per hub, so the dialog fetches once per opening.
  // Read with the limits from the same /info: whether the hub takes an
  // audience for a share (`screenshare.audience`).
  const [audienceChoice, setAudienceChoice] = useState(false);
  const loadStreamLimits = useCallback(async (): Promise<StreamLimits | undefined> => {
    if (!hubId) return undefined;
    const info = await invoke<WsInfo>("get_hub_ws_info", { hubId });
    const res = await fetchWithTimeout(`${info.hub_url.replace(/\/+$/, "")}/info`);
    const body = (await res.json()) as { stream_limits?: StreamLimits; capabilities?: string[] };
    setAudienceChoice(!!body.capabilities?.includes("screenshare.audience"));
    return body.stream_limits;
  }, [hubId]);

  async function startShare(opts: ScreenShareOpts) {
    if (!hubId || !channelId) return;
    setError(null);

    let wsInfo: WsInfo;
    try {
      wsInfo = await invoke<WsInfo>("get_hub_ws_info", { hubId });
    } catch (e) {
      setError(String(e));
      return;
    }

    const caps = await fetchWithTimeout(`${wsInfo.hub_url.replace(/\/+$/, "")}/info`)
      .then((r) => r.json() as Promise<{ capabilities?: string[] }>)
      .then((i) => i.capabilities ?? [])
      .catch(() => [] as string[]);
    const ws = new WebSocket(buildWsUrl(wsInfo.hub_url, wsInfo.token));
    wsRef.current = ws;
    const rtc = caps.includes("streams.webrtc")
      ? new StreamRtc((m) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); }, {
        onFailed: () => {
          setError(i18n.t("errors.screen_share_connection"));
          stopShare();
        },
      })
      : null;
    rtcRef.current = rtc;
    ws.onmessage = (event) => {
      if (!rtc || typeof event.data !== "string") return;
      try { rtc.handle(JSON.parse(event.data)); } catch { /* not JSON */ }
    };
    const opened = new Promise<void>((resolve) => {
      if (ws.readyState === WebSocket.OPEN) resolve();
      else ws.addEventListener("open", () => resolve(), { once: true });
    });
    const publish = (stream: MediaStream, streamId: string, kbps: number) => {
      const video = stream.getVideoTracks()[0];
      if (video) video.contentHint = streamId === streamIdsRef.current[0] ? "detail" : "motion";
      void opened
        .then(() => rtc!.publish(streamId, stream, kbps))
        .catch((e: unknown) => {
          setError(String(e instanceof Error ? e.message : e));
          stopShare();
        });
    };

    ws.onerror = () => setError(i18n.t("errors.screen_share_connection"));

    let displayStream: MediaStream;
    try {
      displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: shareVideoConstraints(opts.quality),
        audio: opts.quality.audio,
      });
    } catch (e) {
      ws.close();
      wsRef.current = null;
      setError(i18n.t("errors.screen_capture", { error: String(e) }));
      return;
    }

    const hasAudio = displayStream.getAudioTracks().length > 0;
    const mime = pickMime(hasAudio);
    const screenStreamId = crypto.randomUUID();
    streamIdsRef.current = [screenStreamId];
    streamsRef.current = [displayStream];
    const declared = declaredQuality(opts.quality, displayStream.getVideoTracks()[0]);
    const announce = () => {
      ws.send(JSON.stringify({ type: "subscribe", channel_id: channelId }));
      ws.send(JSON.stringify({
        type: "screen_share_start",
        channel_id: channelId,
        stream_id: screenStreamId,
        kind: "screen",
        mime: rtc ? "video/vp8" : mime,
        has_audio: hasAudio,
        ...(rtc ? {} : { transport: "chunks" }),
        ...declared,
      }));
    };
    ws.onopen = announce;
    if (ws.readyState === WebSocket.OPEN) announce();

    if (rtc) publish(displayStream, screenStreamId, opts.quality.kbps);
    else startRecorder(ws, displayStream, channelId, screenStreamId, mime, opts.quality.kbps * 1000);

    if (opts.includeWebcam) {
      try {
        const webcamStream = await navigator.mediaDevices.getUserMedia({
          video: opts.webcamDeviceId ? { deviceId: opts.webcamDeviceId } : true,
          audio: false,
        });
        const webcamStreamId = crypto.randomUUID();
        streamIdsRef.current.push(webcamStreamId);
        streamsRef.current.push(webcamStream);

        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            type: "screen_share_start",
            channel_id: channelId,
            stream_id: webcamStreamId,
            kind: "webcam",
            mime: rtc ? "video/vp8" : pickMime(false),
            has_audio: false,
            ...(rtc ? {} : { transport: "chunks" }),
          }));
        }

        if (rtc) publish(webcamStream, webcamStreamId, 2500);
        else startRecorder(ws, webcamStream, channelId, webcamStreamId, pickMime(false), 2_500_000);
      } catch {
        // webcam optional — screen share continues without it
      }
    }

    displayStream.getVideoTracks()[0]?.addEventListener("ended", () => {
      stopShare();
    });

    bytesInWindowRef.current = 0;
    let sentBefore = 0;
    kbpsIntervalRef.current = setInterval(() => {
      if (rtc) {
        void Promise.all(streamIdsRef.current.map((id) => rtc.bytesSent(id))).then((all) => {
          const total = all.reduce((a, b) => a + b, 0);
          setKbps(Math.max(0, Math.round(((total - sentBefore) * 8) / 1000)));
          sentBefore = total;
        });
        return;
      }
      const bytes = bytesInWindowRef.current;
      bytesInWindowRef.current = 0;
      setKbps(Math.round((bytes * 8) / 1000));
    }, 1000);

    setLocalStream(displayStream);
    setSharing(true);
  }

  function startRecorder(
    ws: WebSocket,
    stream: MediaStream,
    cid: string,
    streamId: string,
    mime: string,
    bitsPerSecond: number
  ) {
    const recorder = new MediaRecorder(stream, shareRecorderOptions(mime, bitsPerSecond));

    let seq = 0;
    let isFirstChunk = true;

    recorder.ondataavailable = async (e) => {
      if (e.data.size === 0 || ws.readyState !== WebSocket.OPEN) return;
      const buf = await e.data.arrayBuffer();
      bytesInWindowRef.current += buf.byteLength;
      ws.send(JSON.stringify({
        type: "screen_share_chunk",
        channel_id: cid,
        stream_id: streamId,
        seq: seq++,
        is_init: isFirstChunk,
      }));
      ws.send(buf);
      isFirstChunk = false;
    };

    recorder.start(250);
    recordersRef.current.push(recorder);
  }

  function stopShare() {
    const ws = wsRef.current;
    const ids = streamIdsRef.current;
    const channel = channelId;

    rtcRef.current?.closeAll();
    rtcRef.current = null;
    for (const recorder of recordersRef.current) {
      try { recorder.stop(); } catch {}
    }
    for (const stream of streamsRef.current) {
      for (const track of stream.getTracks()) track.stop();
    }

    if (ws && ws.readyState === WebSocket.OPEN && channel) {
      for (const id of ids) {
        ws.send(JSON.stringify({
          type: "screen_share_stop",
          channel_id: channel,
          stream_id: id,
        }));
      }
      ws.close();
    }

    if (kbpsIntervalRef.current !== null) {
      clearInterval(kbpsIntervalRef.current);
      kbpsIntervalRef.current = null;
    }
    bytesInWindowRef.current = 0;
    wsRef.current = null;
    recordersRef.current = [];
    streamsRef.current = [];
    setLocalStream(null);
    streamIdsRef.current = [];
    setSharing(false);
    setKbps(0);
  }

  return { sharing, startShare, stopShare, error, kbps, loadStreamLimits, audienceChoice, localStream };
}
