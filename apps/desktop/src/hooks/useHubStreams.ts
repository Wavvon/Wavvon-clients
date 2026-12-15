import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { ActiveStream, HubStreamInfo, WsHubStreams } from "../types";
import type { ScreenShareViewerRef } from "@wavvon/ui";
import { StreamRtc } from "@wavvon/core";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";

interface WsInfo {
  hub_url: string;
  token: string;
}

/**
 * Every live on the active hub, and the ones this viewer opened. Nothing opens
 * by itself (#259): opening a live is a receive-only WebRTC connection through
 * the hub (screen-share-sfu.md), and the viewer plays its MediaStream. A hub
 * without `streams.webrtc` cannot be watched: `streamsWebrtc` is false (null
 * until the hub answered) and
 * `openStream` does nothing (useVoice says why).
 */
export function useHubStreams(
  activeHubId: string | null,
  viewerRef: React.RefObject<ScreenShareViewerRef | null>
) {
  const [hubStreams, setHubStreams] = useState<HubStreamInfo[]>([]);
  const [opened, setOpened] = useState<HubStreamInfo[]>([]);
  const sent = useRef<Set<string>>(new Set());
  const rtcRef = useRef<StreamRtc | null>(null);
  const rtcMedia = useRef<Map<string, MediaStream>>(new Map());
  const [streamsWebrtc, setStreamsWebrtc] = useState<boolean | null>(null);
  const openedRef = useRef<HubStreamInfo[]>([]);

  const openRtc = useCallback((s: HubStreamInfo) => {
    const rtc = rtcRef.current;
    if (!rtc) return;
    rtc.view(s.stream_id, s.has_audio).then((media) => {
      if (!openedRef.current.some((o) => o.stream_id === s.stream_id)) return;
      rtcMedia.current.set(s.stream_id, media);
      viewerRef.current?.attachStream(s.stream_id, media);
    }).catch(() => { /* closed, or refused: the live stays dark until opened again */ });
  }, [viewerRef]);

  useEffect(() => {
    setHubStreams([]);
    setOpened([]);
    setStreamsWebrtc(null);
    sent.current.clear();
    rtcMedia.current.clear();
    if (!activeHubId) return;

    let cancelled = false;
    let ws: WebSocket | null = null;

    (async () => {
      const info = await invoke<WsInfo>("get_hub_ws_info", { hubId: activeHubId });
      const caps = await fetchWithTimeout(`${info.hub_url.replace(/\/+$/, "")}/info`)
        .then((r) => r.json() as Promise<{ capabilities?: string[] }>)
        .then((i) => i.capabilities ?? [])
        .catch(() => [] as string[]);
      if (cancelled) return;
      const socket = new WebSocket(`${info.hub_url.replace(/^http/, "ws")}/ws?token=${encodeURIComponent(info.token)}`);
      ws = socket;
      const rtc = caps.includes("streams.webrtc")
        ? new StreamRtc((m) => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(m)); }, {
          onFailed: (id) => {
            rtcMedia.current.delete(id);
            const s = openedRef.current.find((o) => o.stream_id === id);
            if (s) setTimeout(() => { if (openedRef.current.includes(s)) openRtc(s); }, 1000);
          },
        })
        : null;
      rtcRef.current = rtc;
      setStreamsWebrtc(!!rtc);

      ws.onopen = () => {
        ws!.send(JSON.stringify({ type: "stream_list" }));
        // A new socket holds none of the lives we had open.
        sent.current.clear();
        setOpened((prev) => [...prev]);
      };

      ws.onmessage = (event) => {
        if (typeof event.data !== "string") return;
        let msg: { type: string; [k: string]: unknown };
        try {
          msg = JSON.parse(event.data as string);
        } catch {
          return;
        }

        if (rtc?.handle(msg)) return;
        if (msg.type === "hub_streams") {
          setHubStreams((msg as unknown as WsHubStreams).streams);
        } else if (msg.type === "screen_share_started") {
          const ev = msg as unknown as HubStreamInfo;
          setHubStreams((prev) => prev.some((s) => s.stream_id === ev.stream_id) ? prev : [...prev, {
            channel_id: ev.channel_id,
            stream_id: ev.stream_id,
            sharer_pubkey: ev.sharer_pubkey,
            kind: ev.kind === "webcam" ? "webcam" : "screen",
            mime: ev.mime,
            has_audio: ev.has_audio,
          }]);
        } else if (msg.type === "screen_share_stopped") {
          const id = msg.stream_id as string;
          setHubStreams((prev) => prev.filter((s) => s.stream_id !== id));
          setOpened((prev) => prev.filter((s) => s.stream_id !== id));
          rtcMedia.current.delete(id);
          rtc?.closeView(id);
          viewerRef.current?.stopStream(id);
        }
      };

    })().catch(() => {});

    return () => {
      cancelled = true;
      rtcRef.current?.closeAll();
      rtcRef.current = null;
      ws?.close();
    };
  }, [activeHubId, viewerRef, openRtc]);

  useEffect(() => {
    openedRef.current = opened;
    for (const s of opened) {
      if (sent.current.has(s.stream_id)) continue;
      sent.current.add(s.stream_id);
      openRtc(s);
    }
    const ids = new Set(opened.map((s) => s.stream_id));
    for (const id of sent.current) if (!ids.has(id)) sent.current.delete(id);
  }, [opened, openRtc]);

  const openStream = useCallback((channelId: string, streamId: string) => {
    if (!streamsWebrtc) return;
    setOpened((prev) => {
      if (prev.some((s) => s.stream_id === streamId)) return prev;
      const info = hubStreams.find((s) => s.stream_id === streamId);
      return info ? [...prev, { ...info, channel_id: channelId }] : prev;
    });
  }, [hubStreams, streamsWebrtc]);

  const closeStream = useCallback((_channelId: string, streamId: string) => {
    setOpened((prev) => prev.filter((s) => s.stream_id !== streamId));
    viewerRef.current?.stopStream(streamId);
    rtcMedia.current.delete(streamId);
    rtcRef.current?.closeView(streamId);
  }, [viewerRef]);

  const openedStreams: ActiveStream[] = opened;
  const openedIds = useMemo(() => new Set(opened.map((s) => s.stream_id)), [opened]);

  return { hubStreams, openedStreams, openedIds, openStream, closeStream, streamsWebrtc };
}
