import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Channel, HubStreamInfo, WsHubStreams } from "../types";
import type { ScreenShareViewerRef } from "@wavvon/ui";
import { StreamRtc, type EventStream } from "@wavvon/sdk";
import { openHubStream } from "../utils/hubStream";
import { readInfo } from "../utils/publicHub";
import { listenerScope } from "../utils/listenerScope";
import { isVisit, type VisitLease } from "../utils/allianceVisit";

/** A socket lives are watched over: the open hub's, or a visit's. */
interface Link {
  events: EventStream;
  rtc: StreamRtc | null;
  lease?: VisitLease;
}

export type Opened = HubStreamInfo & { linkId: string };

type Started = Omit<HubStreamInfo, "kind"> & { kind?: string };

function withShare(prev: HubStreamInfo[], { channel_id, stream_id, sharer_pubkey, kind, mime, has_audio }: Started): HubStreamInfo[] {
  if (prev.some((s) => s.stream_id === stream_id)) return prev;
  return [...prev, { channel_id, stream_id, sharer_pubkey, kind: kind === "webcam" ? "webcam" : "screen", mime, has_audio }];
}

interface HubStreamsParams {
  activeHubId: string | null;
  /** The hub, or the visit, of the voice room the member is in. */
  roomLinkId: string | null;
  viewerRef: React.RefObject<ScreenShareViewerRef | null>;
  channelById: (id: string) => Channel | undefined;
  /** The visit to an ally's room; "here" once the channel is open on a hub the
   *  member is in, null when it was refused. */
  visitRoom: (channel: Channel) => Promise<VisitLease | "here" | null>;
  onError: (message: string) => void;
}

/**
 * Every live on the active hub, and the ones this viewer opened. Nothing opens
 * by itself (#259): opening a live is a receive-only WebRTC connection through
 * the hub (screen-share-sfu.md), and the viewer plays its MediaStream. One in
 * an ally's room is watched on the hub that owns it, over a visit. A hub
 * without `streams.webrtc` cannot be watched: `streamsWebrtc` is false (null
 * until the hub answered) and
 * `openStream` does nothing (useVoice says why).
 */
export function useHubStreams({ activeHubId, roomLinkId, viewerRef, channelById, visitRoom, onError }: HubStreamsParams) {
  const [listed, setHubStreams] = useState<HubStreamInfo[]>([]);
  // A share may be for the people in the room alone, and only the hub that
  // owns the room tells them.
  const [inRoom, setInRoom] = useState<HubStreamInfo[]>([]);
  const hubStreams = useMemo(
    () => [...listed, ...inRoom.filter((s) => !listed.some((l) => l.stream_id === s.stream_id))],
    [listed, inRoom],
  );
  const hubStreamsRef = useRef(hubStreams);
  hubStreamsRef.current = hubStreams;
  const [opened, setOpened] = useState<Opened[]>([]);
  const sent = useRef<Set<string>>(new Set());
  const links = useRef<Map<string, Link>>(new Map());
  const rtcMedia = useRef<Map<string, MediaStream>>(new Map());
  const [streamsWebrtc, setStreamsWebrtc] = useState<boolean | null>(null);
  const openedRef = useRef<Opened[]>([]);
  // Lives being reached over a visit, and the one to open once the hub that
  // owns it, just switched to, has listed it.
  const reaching = useRef<Set<string>>(new Set());
  const wanted = useRef<string | null>(null);
  const latest = useRef({ activeHubId, roomLinkId, channelById, visitRoom, onError });
  latest.current = { activeHubId, roomLinkId, channelById, visitRoom, onError };

  const openRtc = useCallback((s: Opened) => {
    const rtc = links.current.get(s.linkId)?.rtc;
    if (!rtc) return;
    rtc.view(s.stream_id, s.has_audio).then((media) => {
      if (!openedRef.current.some((o) => o.stream_id === s.stream_id)) return;
      rtcMedia.current.set(s.stream_id, media);
      viewerRef.current?.attachStream(s.stream_id, media);
    }).catch(() => { /* closed, or refused: the live stays dark until opened again */ });
  }, [viewerRef]);

  const forget = useCallback((id: string) => {
    const linkId = openedRef.current.find((s) => s.stream_id === id)?.linkId;
    setOpened((prev) => prev.filter((s) => s.stream_id !== id));
    viewerRef.current?.stopStream(id);
    rtcMedia.current.delete(id);
    if (linkId) links.current.get(linkId)?.rtc?.closeView(id);
  }, [viewerRef]);

  const addLink = useCallback((linkId: string, webrtc: boolean, lease?: VisitLease): Link => {
    const events = openHubStream(linkId);
    const rtc = webrtc
      ? new StreamRtc(events, {
        onFailed: (id) => {
          rtcMedia.current.delete(id);
          const s = openedRef.current.find((o) => o.stream_id === id);
          if (s) setTimeout(() => { if (openedRef.current.includes(s)) openRtc(s); }, 1000);
        },
      })
      : null;
    events.onStateChange((state) => {
      if (state !== "open") return;
      // A new socket holds none of the lives we had open.
      for (const s of openedRef.current) if (s.linkId === linkId) sent.current.delete(s.stream_id);
      setOpened((prev) => [...prev]);
    });
    // Also once the member left the room and is still watching.
    events.on("screen_share_stopped", ({ stream_id: id }) => forget(id));
    const link = { events, rtc, lease };
    links.current.set(linkId, link);
    return link;
  }, [openRtc, forget]);

  const dropLink = useCallback((linkId: string) => {
    const link = links.current.get(linkId);
    if (!link) return;
    links.current.delete(linkId);
    link.rtc?.dispose();
    link.events.close();
    link.lease?.release();
  }, []);

  useEffect(() => {
    setHubStreams([]);
    setOpened([]);
    setStreamsWebrtc(null);
    sent.current.clear();
    rtcMedia.current.clear();
    if (!activeHubId) return;

    let cancelled = false;

    (async () => {
      const hubUrl = await invoke<string>("get_hub_url", { hubId: activeHubId });
      const caps = await readInfo<{ capabilities?: string[] }>(hubUrl)
        .then((i) => i.capabilities ?? [])
        .catch(() => [] as string[]);
      if (cancelled) return;
      const { events, rtc } = addLink(activeHubId, caps.includes("streams.webrtc"));
      setStreamsWebrtc(!!rtc);

      events.onStateChange((state) => {
        if (state === "open") events.send({ type: "stream_list" });
      });
      events.on("hub_streams", (ev) => {
        const live = (ev as unknown as WsHubStreams).streams;
        setHubStreams(live);
        const asked = live.find((l) => l.stream_id === wanted.current);
        if (asked) wanted.current = null;
        setOpened((prev) => {
          // Lives that ended while the socket was down were never announced.
          const kept = prev.filter((s) => live.some((l) => l.stream_id === s.stream_id));
          return asked && !kept.some((s) => s.stream_id === asked.stream_id) ? [...kept, { ...asked, linkId: activeHubId }] : kept;
        });
      });
      events.on("screen_share_started", (ev) => setHubStreams((prev) => withShare(prev, ev)));
      events.on("screen_share_stopped", ({ stream_id: id }) => {
        setHubStreams((prev) => prev.filter((s) => s.stream_id !== id));
      });
    })().catch(() => {});

    return () => {
      cancelled = true;
      for (const id of [...links.current.keys()]) dropLink(id);
    };
  }, [activeHubId, addLink, dropLink]);

  useEffect(() => {
    if (!activeHubId || !roomLinkId) return;
    if (!isVisit(roomLinkId)) {
      // Now also what was already shared with the room alone.
      links.current.get(roomLinkId)?.events.send({ type: "stream_list" });
      return;
    }
    const link = links.current.get(roomLinkId) ?? addLink(roomLinkId, true);
    const { events } = link;
    const ask = () => events.send({ type: "stream_list" });
    const off = [
      events.onStateChange((state) => { if (state === "open") ask(); }),
      events.on("hub_streams", (ev) => setInRoom((ev as unknown as WsHubStreams).streams)),
      events.on("screen_share_started", (ev) => setInRoom((prev) => withShare(prev, ev))),
      events.on("screen_share_stopped", ({ stream_id: id }) => {
        setInRoom((prev) => prev.filter((s) => s.stream_id !== id));
      }),
    ];
    if (events.state === "open") ask();
    return () => {
      for (const stop of off) stop();
      setInRoom([]);
      // Watching holds the visit on its own; the room alone does not.
      if (links.current.get(roomLinkId) === link && !link.lease) dropLink(roomLinkId);
    };
  }, [activeHubId, roomLinkId, addLink, dropLink]);

  useEffect(() => {
    openedRef.current = opened;
    for (const s of opened) {
      if (sent.current.has(s.stream_id)) continue;
      sent.current.add(s.stream_id);
      openRtc(s);
    }
    const ids = new Set(opened.map((s) => s.stream_id));
    for (const id of sent.current) if (!ids.has(id)) sent.current.delete(id);
    for (const [id, link] of [...links.current]) {
      if (!link.lease || opened.some((s) => s.linkId === id)) continue;
      if (id !== latest.current.roomLinkId) dropLink(id);
      else {
        link.lease.release();
        link.lease = undefined;
      }
    }
  }, [opened, openRtc, dropLink]);

  useEffect(() => {
    const scope = listenerScope();
    scope.add(listen<string>("visit-closed", (e) => {
      if (links.current.has(e.payload)) setOpened((prev) => prev.filter((s) => s.linkId !== e.payload));
    }));
    return scope.close;
  }, []);

  const openStream = useCallback(async (channelId: string, streamId: string) => {
    const known = () => openedRef.current.some((s) => s.stream_id === streamId);
    const add = (linkId: string) => {
      const info = hubStreamsRef.current.find((s) => s.stream_id === streamId);
      if (!info) return false;
      setOpened((prev) => (prev.some((s) => s.stream_id === streamId) ? prev : [...prev, { ...info, channel_id: channelId, linkId }]));
      return true;
    };
    const hubId = latest.current.activeHubId;
    if (!hubId || known() || reaching.current.has(streamId)) return;
    const channel = latest.current.channelById(channelId);
    if (!channel?.allied) {
      if (streamsWebrtc) add(hubId);
      return;
    }
    reaching.current.add(streamId);
    try {
      const got = await latest.current.visitRoom(channel);
      if (!got) return;
      if (got === "here") {
        const now = latest.current.activeHubId;
        if (!now || now === hubId || !add(now)) wanted.current = streamId;
        return;
      }
      // Another hub was opened, or the live ended, while it was connecting.
      if (latest.current.activeHubId !== hubId || !add(got.linkId)) {
        got.release();
        return;
      }
      const link = links.current.get(got.linkId);
      if (!link) addLink(got.linkId, true, got);
      else if (link.lease) got.release();
      else link.lease = got;
    } catch (e) {
      latest.current.onError(e instanceof Error ? e.message : String(e));
    } finally {
      reaching.current.delete(streamId);
    }
  }, [streamsWebrtc, addLink]);

  const closeStream = useCallback((_channelId: string, streamId: string) => forget(streamId), [forget]);

  const openedIds = useMemo(() => new Set(opened.map((s) => s.stream_id)), [opened]);

  return { hubStreams, openedStreams: opened, openedIds, openStream, closeStream, streamsWebrtc };
}
