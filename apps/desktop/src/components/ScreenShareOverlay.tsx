import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { ScreenShareViewer } from "@wavvon/ui";
import type { RawClientMessage } from "@wavvon/sdk";
import { openHubStream } from "../utils/hubStream";
import type { ScreenShareViewerRef } from "@wavvon/ui";
import type { ActiveStream } from "../types";

// One native pop-out window per stream, keyed by stream id: the window and
// its events carry the key, so several float over a game at once.
function openOsPipWindow(key: string) {
  return invoke<void>("open_pip_window", { key });
}
function closeOsPipWindow(key: string) {
  return invoke<void>("close_pip_window", { key });
}
function stopOsPipStream(key: string) {
  emit(`pip-stream-stop-${key}`, null).catch(() => {});
}
function restoreOsPipCursor(key: string) {
  invoke<void>("set_pip_click_through", { key, on: false }).catch(() => {});
}
function listenOsPipClose(key: string, onClosed: () => void) {
  let unlisten: (() => void) | null = null;
  let cancelled = false;
  listen(`pip-close-${key}`, onClosed).then((u) => {
    if (cancelled) u();
    else unlisten = u;
  });
  return () => {
    cancelled = true;
    unlisten?.();
  };
}

/** A pop-out plays its own receive-only connection: a MediaStream cannot cross windows. Its
 *  signalling travels through this window over a socket opened for it alone,
 *  so the pop-out holds no session token and the hub sees a session of its
 *  own (one viewer per stream per session: sharing this window's socket
 *  would replace the in-app viewer). Returns the teardown. */
function startPipRelay(hubId: string, key: string, hasAudio: boolean): () => void {
  const events = openHubStream(hubId);
  let ready = false;
  const start = () => {
    if (ready && events.state === "open") void emit(`pip-rtc-${key}`, { hasAudio }).catch(() => {});
  };
  // Again after a reconnect: the new socket does not hold the old view.
  events.onStateChange(start);
  const answer = (m: { stream_id: string }) => {
    if (m.stream_id === key) void emit(`pip-rtc-in-${key}`, m).catch(() => {});
  };
  events.on("stream_view_answer", answer);
  events.on("stream_rtc_error", answer);
  const unlisteners = [
    listen<RawClientMessage>(`pip-rtc-out-${key}`, (e) => {
      if (events.state === "open") events.sendRaw(e.payload);
    }),
    listen(`pip-ready-${key}`, () => { ready = true; start(); }),
  ];
  return () => {
    events.close();
    for (const u of unlisteners) void u.then((f) => f());
  };
}

interface Props {
  streams: ActiveStream[];
  mediaOutputDeviceId?: string;
  hubId?: string | null;
  /** The sharer's name for the tile's title. */
  nameFor: (pubkey: string) => string;
}

const TILE = { w: 420, h: 260 };

/** Where a tile first opens: the top right of the content area, under its
 *  header, so the room's control bar at the bottom stays clear (#927). Each
 *  further sharer steps down and left. */
function initialTilePos(index: number) {
  const area = document.querySelector("main.content")?.getBoundingClientRect();
  const right = area ? area.right : window.innerWidth;
  const top = area ? area.top : 0;
  return {
    x: Math.max(16, right - TILE.w - 16 - index * 30),
    y: top + 64 + index * 30,
  };
}

function SharerWindow({
  sharerPubkey,
  sharerName,
  streams,
  mediaOutputDeviceId,
  viewerRef,
  defaultIndex,
  hubId,
}: {
  sharerPubkey: string;
  sharerName: string;
  streams: ActiveStream[];
  mediaOutputDeviceId?: string;
  hubId?: string | null;
  viewerRef: React.RefObject<ScreenShareViewerRef | null>;
  defaultIndex: number;
}) {
  const { t } = useTranslation();
  const [pos, setPos] = useState(() => initialTilePos(defaultIndex));
  const [size, setSize] = useState(TILE);
  const [minimized, setMinimized] = useState(false);

  const dragOffset = useRef({ x: 0, y: 0 });
  const resizeStart = useRef({ x: 0, y: 0, w: 0, h: 0 });

  const relays = useRef<Map<string, () => void>>(new Map());
  const stopRelay = useCallback((key: string) => {
    relays.current.get(key)?.();
    relays.current.delete(key);
  }, []);
  useEffect(() => {
    const open = relays.current;
    return () => { for (const stop of open.values()) stop(); open.clear(); };
  }, []);
  const openPip = useCallback(async (key: string) => {
    if (hubId) {
      stopRelay(key);
      const hasAudio = streams.find((s) => s.stream_id === key)?.has_audio ?? false;
      relays.current.set(key, startPipRelay(hubId, key, hasAudio));
    }
    await openOsPipWindow(key);
  }, [hubId, streams, stopRelay]);
  const closePip = useCallback((key: string) => {
    stopRelay(key);
    return closeOsPipWindow(key);
  }, [stopRelay]);
  const listenPipClose = useCallback((key: string, onClosed: () => void) =>
    listenOsPipClose(key, () => { stopRelay(key); onClosed(); }), [stopRelay]);

  function onHeaderPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragOffset.current = { x: e.clientX - pos.x, y: e.clientY - pos.y };
  }

  function onHeaderPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    setPos({ x: e.clientX - dragOffset.current.x, y: e.clientY - dragOffset.current.y });
  }

  function onHeaderPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    e.currentTarget.releasePointerCapture(e.pointerId);
  }

  function onResizePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeStart.current = { x: e.clientX, y: e.clientY, w: size.w, h: size.h };
  }

  function onResizePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const dx = e.clientX - resizeStart.current.x;
    const dy = e.clientY - resizeStart.current.y;
    setSize({
      w: Math.max(240, resizeStart.current.w + dx),
      h: Math.max(135, resizeStart.current.h + dy),
    });
  }

  function onResizePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    e.currentTarget.releasePointerCapture(e.pointerId);
  }

  return (
    <div
      className="ss-overlay"
      style={{ left: pos.x, top: pos.y, width: size.w, height: minimized ? undefined : size.h }}
    >
      <div
        className="ss-overlay__header"
        onPointerDown={onHeaderPointerDown}
        onPointerMove={onHeaderPointerMove}
        onPointerUp={onHeaderPointerUp}
      >
        <span className="ss-overlay__drag-icon">⠿</span>
        <span className="ss-overlay__title" title={sharerPubkey}>{sharerName}</span>
        <div className="ss-overlay__spacer" />
        <button
          className="ss-overlay__btn"
          title={minimized
            ? t("voice.screen_share.overlay.expand")
            : t("voice.screen_share.overlay.minimize")}
          onClick={() => setMinimized((v) => !v)}
        >
          {minimized ? "▴" : "▾"}
        </button>
      </div>
      <div className="ss-overlay__body" style={{ display: minimized ? "none" : undefined }}>
        <ScreenShareViewer
          ref={viewerRef}
          streams={streams}
          mediaOutputDeviceId={mediaOutputDeviceId}
          onOpenOsPipWindow={openPip}
          onCloseOsPipWindow={closePip}
          onOsPipStop={stopOsPipStream}
          onListenOsPipClose={listenPipClose}
          onOsPipRestoreCursor={restoreOsPipCursor}
        />
      </div>
      {!minimized && (
        <div
          className="ss-overlay__resize"
          onPointerDown={onResizePointerDown}
          onPointerMove={onResizePointerMove}
          onPointerUp={onResizePointerUp}
        />
      )}
    </div>
  );
}

export const ScreenShareOverlay = forwardRef<ScreenShareViewerRef, Props>(
  ({ streams, mediaOutputDeviceId, hubId, nameFor }, ref) => {
    const viewerRefsMap = useRef<Map<string, React.RefObject<ScreenShareViewerRef | null>>>(new Map());

    // Group streams by sharer.
    const sharerMap = new Map<string, ActiveStream[]>();
    for (const s of streams) {
      const arr = sharerMap.get(s.sharer_pubkey) ?? [];
      arr.push(s);
      sharerMap.set(s.sharer_pubkey, arr);
    }
    const sharerEntries = [...sharerMap.entries()];

    // Create a stable ref for each sharer on first encounter; clean up gone sharers.
    for (const [pubkey] of sharerEntries) {
      if (!viewerRefsMap.current.has(pubkey)) {
        viewerRefsMap.current.set(pubkey, React.createRef<ScreenShareViewerRef | null>());
      }
    }
    for (const [pubkey] of viewerRefsMap.current) {
      if (!sharerMap.has(pubkey)) viewerRefsMap.current.delete(pubkey);
    }

    // Composite ref: route each call to the viewer that owns that stream_id.
    useImperativeHandle(ref, () => ({
      stopStream(streamId) {
        const sharer = streams.find((s) => s.stream_id === streamId)?.sharer_pubkey;
        if (sharer) viewerRefsMap.current.get(sharer)?.current?.stopStream(streamId);
      },
      attachStream(streamId, stream) {
        const sharer = streams.find((s) => s.stream_id === streamId)?.sharer_pubkey;
        if (sharer) viewerRefsMap.current.get(sharer)?.current?.attachStream(streamId, stream);
      },
    }), [streams]);

    if (streams.length === 0) return null;

    return (
      <>
        {sharerEntries.map(([sharerPubkey, sharerStreams], i) => {
          const viewerRef = viewerRefsMap.current.get(sharerPubkey);
          if (!viewerRef) return null;
          return (
            <SharerWindow
              key={sharerPubkey}
              sharerPubkey={sharerPubkey}
              sharerName={nameFor(sharerPubkey)}
              streams={sharerStreams}
              mediaOutputDeviceId={mediaOutputDeviceId}
              viewerRef={viewerRef}
              defaultIndex={i}
              hubId={hubId}
            />
          );
        })}
      </>
    );
  }
);

ScreenShareOverlay.displayName = "ScreenShareOverlay";
