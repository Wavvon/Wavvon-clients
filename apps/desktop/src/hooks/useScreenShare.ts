import { useCallback, useEffect, useRef, useState } from "react";
import { shareVideoConstraints, declaredQuality, type StreamLimits } from "@wavvon/ui";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { invoke } from "@tauri-apps/api/core";
import type { ScreenShareOpts } from "../types";
import i18n from "@wavvon/i18n";
import { StreamRtc, type EventStream, type SharedStream } from "@wavvon/sdk";
import { openHubStream } from "../utils/hubStream";

interface WsInfo {
  hub_url: string;
  token: string;
}

// Each stream goes to the hub over WebRTC (screen-share-sfu.md), as web sends it.
export function useScreenShare(hubId: string | null, channelId: string | null) {
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kbps, setKbps] = useState(0);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);

  const eventsRef = useRef<EventStream | null>(null);
  const sharesRef = useRef<SharedStream[]>([]);
  const rtcRef = useRef<StreamRtc | null>(null);
  // Goes up with every start and stop, so a capture chosen after the member
  // left the room is released instead of shared.
  const attemptRef = useRef(0);

  // A share ends with the room it was started in.
  const stopRef = useRef(() => {});
  stopRef.current = stopShare;
  useEffect(() => () => stopRef.current(), [channelId]);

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
    const attempt = ++attemptRef.current;
    const left = () => attemptRef.current !== attempt;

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
    if (!caps.includes("streams.webrtc")) {
      setError(i18n.t("voice.share.hub_too_old"));
      return;
    }
    if (left()) return;
    const events = openHubStream(hubId);
    eventsRef.current = events;
    const lost = () => {
      setError(i18n.t("errors.screen_share_connection"));
      stopShare();
    };
    const rtc = new StreamRtc(events, { onFailed: lost });
    rtcRef.current = rtc;

    let displayStream: MediaStream;
    try {
      displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: shareVideoConstraints(opts.quality),
        audio: opts.quality.audio,
      });
    } catch (e) {
      if (left()) return;
      stopShare();
      setError(i18n.t("errors.screen_capture", { error: String(e) }));
      return;
    }

    const fail = (e: unknown) => {
      setError(e instanceof Error ? e.message : String(e));
      stopShare();
    };
    const opened = left() ? false : await events.whenOpen().then(() => true, () => false);
    if (!opened || left()) {
      for (const track of displayStream.getTracks()) track.stop();
      if (!left()) lost();
      return;
    }
    // The hub ended the share with the socket that announced it.
    events.onStateChange((state) => { if (state === "reconnecting") lost(); });

    const rates = { screen: 0, webcam: 0 };
    const measure = (kind: keyof typeof rates) => (value: number) => {
      rates[kind] = value;
      setKbps(rates.screen + rates.webcam);
    };
    const screen = rtc.share(channelId, displayStream, {
      maxKbps: opts.quality.kbps,
      declared: declaredQuality(opts.quality, displayStream.getVideoTracks()[0]),
      onBitrate: measure("screen"),
      onEnded: stopShare,
    });
    sharesRef.current = [screen];
    screen.ready.catch(fail);
    setLocalStream(displayStream);
    setSharing(true);

    if (opts.includeWebcam) {
      let webcamStream: MediaStream;
      try {
        webcamStream = await navigator.mediaDevices.getUserMedia({
          video: opts.webcamDeviceId ? { deviceId: opts.webcamDeviceId } : true,
          audio: false,
        });
      } catch {
        // webcam optional — screen share continues without it
        return;
      }
      // The share may have stopped while the camera was starting.
      if (sharesRef.current[0] !== screen) {
        for (const track of webcamStream.getTracks()) track.stop();
        return;
      }
      const webcam = rtc.share(channelId, webcamStream, {
        kind: "webcam",
        maxKbps: 2500,
        onBitrate: measure("webcam"),
        onEnded: () => measure("webcam")(0),
      });
      sharesRef.current.push(webcam);
      webcam.ready.catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    }
  }

  function stopShare() {
    attemptRef.current++;
    // Emptied first: ending the screen calls back here.
    for (const share of sharesRef.current.splice(0)) share.stop();
    rtcRef.current?.dispose();
    rtcRef.current = null;
    eventsRef.current?.close();
    eventsRef.current = null;
    setLocalStream(null);
    setSharing(false);
    setKbps(0);
  }

  return { sharing, startShare, stopShare, error, kbps, loadStreamLimits, audienceChoice, localStream };
}
