import type { VoiceChannelNameHint } from "@wavvon/ui";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useState, useEffect, useMemo, useRef } from "react";
import type { Channel, VoiceParticipant, VoiceMuteInfo, ScreenShareOpts } from "../types";
import { useScreenShare } from "./useScreenShare";
import { VOICE_SOUNDS_KEY } from "./useSyncedLocal";
import { useHubStreams } from "./useHubStreams";
import { listenerScope } from "../utils/listenerScope";
import type { VisitLease } from "../utils/allianceVisit";

function voiceSoundsOn(): boolean {
  try { return localStorage.getItem(VOICE_SOUNDS_KEY) !== "0"; } catch { return true; }
}
import { playSound, playVoiceTone, INITIAL_SUB_GATE_STATE, nextSubGateState, createPositionCoalescer, isVoiceJoinNotGranted, type PositionCoalescer } from "@wavvon/core";
import i18n from "@wavvon/i18n";
import type { ScreenShareViewerRef, StoredVoiceValues } from "@wavvon/ui";
import { identityErrorText, voiceTransportFailure, ROOM_MAP_ATTENUATION, heardSpeakers, withOwnRow } from "@wavvon/ui";

interface UseVoiceParams {
  activeHubId: string | null;
  selectedChannel: Channel | null;
  setError: (msg: string) => void;
  setToast: (msg: string) => void;
  /** Our key in the room's positions, to find where the hub last placed us. */
  publicKey: string | null;
  /** The member's name on the open hub. */
  ownName: string | null;
  /** Blocked people: you hear nothing from them. */
  silencedUsers: ReadonlySet<string>;
  /** The open hub's channels and its allies'. */
  channelsRef: React.RefObject<Channel[]>;
  /** See useHubStreams: how an ally's room is reached. */
  visitRoom: (channel: Channel) => Promise<VisitLease | "here" | null>;
}

export function useVoice({ activeHubId, selectedChannel, setError, setToast, publicKey, ownName, silencedUsers, channelsRef, visitRoom }: UseVoiceParams) {
  useEffect(() => {
    invoke("voice_set_silenced", { pubkeys: [...silencedUsers] }).catch(() => {});
  }, [silencedUsers]);
  const publicKeyRef = useRef(publicKey);
  publicKeyRef.current = publicKey;
  const [voiceChannelId, setVoiceChannelId] = useState<string | null>(null);
  // The hub carrying the call, or the visit to an ally's.
  const [voiceHubId, setVoiceHubId] = useState<string | null>(null);
  const [selfMuted, setSelfMuted] = useState(false);
  const [selfDeafened, setSelfDeafened] = useState(false);
  const [speakingPubkeys, setSpeakingPubkeys] = useState<Set<string>>(new Set());
  const [voicePartByChannel, setVoicePartByChannel] = useState<Record<string, VoiceParticipant[]>>({});
  const voicePartByChannelRef = useRef(voicePartByChannel);
  voicePartByChannelRef.current = voicePartByChannel;
  const shownRooms = useMemo(
    () => withOwnRow(voicePartByChannel, voiceChannelId, publicKey ? { public_key: publicKey, display_name: ownName } : null),
    [voicePartByChannel, voiceChannelId, publicKey, ownName],
  );
  // Names stay after the roster has dropped someone, for the announcement that they left.
  const seenRef = useRef(new Map<string, VoiceParticipant>());
  useEffect(() => {
    for (const p of Object.values(voicePartByChannel).flat()) seenRef.current.set(p.public_key, p);
  }, [voicePartByChannel]);
  // The floor (`voice.hands`): whether the relay carries what we send in the
  // room we are in, and who there has a hand up. Keyed by channel because
  // voice-hands can arrive before voice-joined.
  const [maySpeak, setMaySpeak] = useState(true);
  const [voiceHands, setVoiceHands] = useState<{ channelId: string; keys: string[] } | null>(null);
  // The room's stage (`voice.pins`), held by the hub like the hands.
  const [voicePins, setVoicePins] = useState<{ channelId: string; keys: string[] } | null>(null);
  // Your own `voice.stage` in the room you are in, as the hub resolved it.
  const [canPinIn, setCanPinIn] = useState<string | null>(null);
  useEffect(() => {
    if (voiceChannelId) return;
    setMaySpeak(true);
    setVoiceHands(null);
    setVoicePins(null);
  }, [voiceChannelId]);
  const [voiceInputDevice, setVoiceInputDevice] = useState<string>("");
  const [voiceOutputDevice, setVoiceOutputDevice] = useState<string>("");
  const [vadThreshold, setVadThreshold] = useState<number>(0.02);
  const [voiceMode, setVoiceMode] = useState<"vad" | "ptt">("vad");
  const [pttKey, setPttKey] = useState<string>("Space");
  const [audioProfile, setAudioProfile] = useState<"standard" | "music" | "custom">("standard");
  const [customBitrate, setCustomBitrate] = useState<number | null>(null);
  const [customApp, setCustomApp] = useState<"voip" | "audio" | "lowdelay">("voip");
  const [customNoiseSuppress, setCustomNoiseSuppress] = useState(true);
  const [customVad, setCustomVad] = useState(true);
  const [customVadThreshold, setCustomVadThreshold] = useState(0.02);
  const [customChannels, setCustomChannels] = useState<1 | 2>(1);
  const [customComplexity, setCustomComplexity] = useState(5);
  const [micTesting, setMicTesting] = useState(false);
  const [micLevel, setMicLevel] = useState<number>(0);
  const [micBelowGate, setMicBelowGate] = useState(false);
  const subGateRef = useRef(INITIAL_SUB_GATE_STATE);
  const gateCfgRef = useRef({ vadEnabled: true, threshold: 0.02, muted: false, inCall: false });
  const [audioInputs, setAudioInputs] = useState<string[]>([]);
  const [audioOutputs, setAudioOutputs] = useState<string[]>([]);
  // Browser-enumerated audio output devices (for setSinkId on <video> elements).
  const [mediaOutputDevices, setMediaOutputDevices] = useState<{ deviceId: string; label: string }[]>([]);
  const [mediaOutputDeviceId, setMediaOutputDeviceIdState] = useState<string>(
    () => localStorage.getItem("wavvon.mediaOutputDeviceId") ?? ""
  );
  const [adminVoiceMutes, setAdminVoiceMutes] = useState<VoiceMuteInfo[]>([]);
  const voiceMutedKeys = useMemo(
    () => new Set(adminVoiceMutes.map((v) => v.target_public_key)),
    [adminVoiceMutes],
  );
  const [showSharePicker, setShowSharePicker] = useState(false);
  // Held while in an ally's room, and the room's name, which the open hub's
  // list no longer has once another hub is opened.
  const visitRef = useRef<VisitLease | null>(null);
  /** The hub of ours a visited room was entered from. */
  const [voiceVisitFrom, setVoiceVisitFrom] = useState<string | null>(null);
  const [visitedRoomName, setVisitedRoomName] = useState<VoiceChannelNameHint | null>(null);
  const endVisit = () => {
    visitRef.current?.release();
    visitRef.current = null;
    setVisitedRoomName(null);
    setVoiceVisitFrom(null);
  };
  // The channel a join is under way for: a repeated click must not send a
  // second `voice_join`, which makes the hub drop the first join's token.
  const joiningVoiceRef = useRef<string | null>(null);
  // Sent to the hub, not yet answered (see joinVoiceNow).
  const awaitingJoinRef = useRef<string | null>(null);
  // The join in flight, so the next one waits for it (#773): a queued event
  // move is pushed right after the hub accepts a join, while it is still running.
  const joinChainRef = useRef<Promise<void>>(Promise.resolve());
  // Current on every render, for handlers that outlive the render they came from.
  const voiceChannelIdRef = useRef(voiceChannelId);
  // Counts the joins: the hub forgets our mute state with the old session.
  const [joins, setJoins] = useState(0);
  voiceChannelIdRef.current = voiceChannelId;

  const [voiceGains, setVoiceGainsState] = useState<Record<string, number>>(() => {
    try {
      const stored = localStorage.getItem("wavvon.voiceGains");
      return stored ? JSON.parse(stored) : {};
    } catch {
      return {};
    }
  });

  async function setVoiceGain(publicKey: string, gainPct: number) {
    const gain = Math.max(0, Math.min(200, gainPct)) / 100;
    const next = { ...voiceGains, [publicKey]: gainPct };
    if (gainPct === 100) delete next[publicKey];
    setVoiceGainsState(next);
    try {
      localStorage.setItem("wavvon.voiceGains", JSON.stringify(next));
      await invoke("set_voice_gain", { publicKey, gain });
    } catch (e) {
      console.error("set_voice_gain failed:", e);
    }
  }

  const { sharing, startShare, stopShare, kbps: shareKbps, error: shareError, loadStreamLimits, audienceChoice: shareAudienceChoice, localStream: shareLocalStream } = useScreenShare(voiceHubId ?? activeHubId, voiceChannelId);
  const screenShareViewerRef = useRef<ScreenShareViewerRef | null>(null);
  const { hubStreams, openedStreams, openedIds, openStream, closeStream, streamsWebrtc } =
    useHubStreams({
      activeHubId,
      roomLinkId: voiceChannelId ? voiceHubId : null,
      viewerRef: screenShareViewerRef,
      channelById: (id) => channelsRef.current.find((c) => c.id === id),
      visitRoom,
      onError: setError,
    });
  // A hub without WebRTC streams cannot show its lives: say so rather than
  // let the click do nothing.
  const openStreamOrSay = useCallback((channelId: string, streamId: string) => {
    if (streamsWebrtc === false) setToast(i18n.t("voice.share.hub_too_old"));
    else void openStream(channelId, streamId);
  }, [streamsWebrtc, openStream, setToast]);

  useEffect(() => {
    if (!activeHubId) {
      setVoicePartByChannel({});
      return;
    }
    let cancelled = false;
    async function tick() {
      try {
        const parts = await invoke<Record<string, VoiceParticipant[]>>("voice_channel_participants");
        if (!cancelled) setVoicePartByChannel(parts);
      } catch {}
    }
    tick();
    const handle = setInterval(tick, 1500);
    const scope = listenerScope();
    scope.add(listen("voice-roster-update", () => { if (!cancelled) tick(); }));
    scope.add(listen<{ url: string; elapsed_ms: number; detail: string }>("voice-transport-failed", (e) => {
      if (cancelled) return;
      console.warn("[voice]", e.payload.detail);
      const { key, params } = voiceTransportFailure(e.payload.url, e.payload.elapsed_ms);
      setError(i18n.t(key, params));
    }));
    scope.add(listen<{ channel_id: string; public_keys: string[] }>("voice-hands", (e) => {
      if (!cancelled) setVoiceHands({ channelId: e.payload.channel_id, keys: e.payload.public_keys });
    }));
    scope.add(listen<{ channel_id: string; public_keys: string[] }>("voice-pins", (e) => {
      if (!cancelled) setVoicePins({ channelId: e.payload.channel_id, keys: e.payload.public_keys });
    }));
    scope.add(listen("voice-talk-granted", () => { if (!cancelled) setMaySpeak(true); }));

    const setSpeaking = (publicKey: string, speaking: boolean) => {
      setSpeakingPubkeys(prev => {
        if (speaking === prev.has(publicKey)) return prev;
        const next = new Set(prev);
        if (speaking) next.add(publicKey);
        else next.delete(publicKey);
        return next;
      });
    };
    scope.add(listen<{ channel_id: string; public_key: string; muted: boolean; deafened: boolean; camera?: boolean | null }>("voice-participant-self-state", (e) => {
      if (cancelled) return;
      const { channel_id, public_key, muted, deafened, camera } = e.payload;
      setVoicePartByChannel((prev) => {
        const list = prev[channel_id];
        if (!list) return prev;
        return { ...prev, [channel_id]: list.map((p) => (p.public_key === public_key ? { ...p, muted, deafened, camera: camera ?? p.camera } : p)) };
      });
    }));
    scope.add(listen<{ public_key: string; speaking: boolean }>("voice-participant-speaking", (e) => {
      if (cancelled) return;
      setSpeaking(e.payload.public_key, e.payload.speaking);
    }));
    // Our own ring follows the local detector: waiting for the hub's echo made
    // it light up a round trip late, which reads as a microphone problem.
    // Keyed as this hub knows us, so it matches our row in the roster.
    let me: string | null = null;
    invoke<string>("get_my_public_key").then((k) => { me = k; }).catch(() => {});
    scope.add(listen<{ speaking: boolean }>("voice-self-speaking", (e) => {
      if (cancelled || !me) return;
      setSpeaking(me, e.payload.speaking);
    }));

    return () => {
      cancelled = true;
      clearInterval(handle);
      scope.close();
    };
  }, [activeHubId]);

  // The room map: the first voice zone in the room we are in. The shell
  // keeps its own copy for the attenuation; this one is for drawing.
  const [roomZone, setRoomZone] = useState<{ zoneId: string; positions: Record<string, number[]> } | null>(null);
  const [roomMover, setRoomMover] = useState<string | null>(null);
  const [positionRefusals, setPositionRefusals] = useState(0);
  const [positionRefused, setPositionRefused] = useState(false);
  useEffect(() => {
    if (!positionRefused) return;
    const timer = setTimeout(() => setPositionRefused(false), 5000);
    return () => clearTimeout(timer);
  }, [positionRefused, positionRefusals]);
  useEffect(() => { if (voiceChannelId === null) { setRoomZone(null); setRoomMover(null); } }, [voiceChannelId]);
  // Always listening: the zone state arrives with the join, before
  // voiceChannelId is set.
  useEffect(() => {
    const scope = listenerScope();
    scope.add(listen<{ zones: { zone_id: string; positions: Record<string, number[]> }[] }>("voice-zone-state", (e) => {
      const z = e.payload.zones[0];
      setRoomZone(z ? { zoneId: z.zone_id, positions: { ...z.positions } } : null);
    }));
    scope.add(listen<{ zone_id: string }>("voice-zone-created", (e) => {
      setRoomZone((cur) => cur ?? { zoneId: e.payload.zone_id, positions: {} });
    }));
    scope.add(listen<{ zone_id: string }>("voice-zone-destroyed", (e) => {
      setRoomZone((cur) => (cur?.zoneId === e.payload.zone_id ? null : cur));
    }));
    scope.add(listen<{ zone_id: string; pubkey: string; position: number[] }>("voice-position-updated", (e) => {
      const { zone_id, pubkey, position } = e.payload;
      setRoomZone((cur) => (cur?.zoneId === zone_id ? { ...cur, positions: { ...cur.positions, [pubkey]: position } } : cur));
    }));
    // The hub refused a move (an `error` frame, context voice_position_update).
    // The drawn dot only ever moves on the hub's broadcast, so it is already
    // where everyone else hears us; the shell's own attenuation moved ahead
    // and goes back to it.
    scope.add(listen<{ context: string }>("hub-error", (e) => {
      if (e.payload.context !== "voice_position_update") return;
      setRoomZone((cur) => {
        const me = publicKeyRef.current;
        if (cur && me) {
          invoke("voice_room_map_restore", { zoneId: cur.zoneId, position: cur.positions[me] ?? null }).catch(() => {});
        }
        return cur;
      });
      setPositionRefused(true);
      setPositionRefusals((n) => n + 1);
    }));
    return () => scope.close();
  }, []);

  function enableRoomMap() {
    invoke("voice_room_map_enable", { attenuation: ROOM_MAP_ATTENUATION }).catch((e) => setError(String(e)));
  }
  function disableRoomMap() {
    if (roomZone) invoke("voice_room_map_disable", { zoneId: roomZone.zoneId }).catch((e) => setError(String(e)));
  }
  // One coalescer for the map and for a mini-app: the hub drops updates closer
  // than 30 ms, so clicks and arrow keys must not outrun it either.
  const sendPositionRef = useRef<(zoneId: string, position: number[]) => void>(() => {});
  sendPositionRef.current = (zoneId, position) => {
    invoke("voice_room_map_move", { zoneId, position }).catch((e) => setError(String(e)));
  };
  const positionCoalescerRef = useRef<PositionCoalescer | null>(null);
  positionCoalescerRef.current ??= createPositionCoalescer((z, p) => sendPositionRef.current(z, p));
  useEffect(() => () => positionCoalescerRef.current?.cancel(), []);

  function moveInRoom(position: number[], zoneId?: string) {
    if (!roomZone || (zoneId !== undefined && zoneId !== roomZone.zoneId)) return;
    positionCoalescerRef.current?.push(roomZone.zoneId, position);
  }

  function moveInRoomForApp(appTitle: string, zoneId: string, position: number[]) {
    setRoomMover(appTitle);
    moveInRoom(position, zoneId);
  }

  useEffect(() => {
    if (voiceMode !== "ptt" || voiceChannelId === null) return;

    function isInputTarget(t: EventTarget | null): boolean {
      if (!(t instanceof HTMLElement)) return false;
      const tag = t.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || t.isContentEditable;
    }

    function down(e: KeyboardEvent) {
      if (e.code !== pttKey || e.repeat || isInputTarget(e.target)) return;
      e.preventDefault();
      invoke("voice_set_muted", { muted: false }).catch(() => {});
      setSelfMuted(false);
    }
    function up(e: KeyboardEvent) {
      if (e.code !== pttKey || isInputTarget(e.target)) return;
      e.preventDefault();
      invoke("voice_set_muted", { muted: true }).catch(() => {});
      setSelfMuted(true);
    }

    invoke("voice_set_muted", { muted: true }).catch(() => {});
    setSelfMuted(true);

    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [voiceMode, voiceChannelId, pttKey]);

  async function loadVoiceSettings() {
    try {
      const devices = await invoke<{ inputs: string[]; outputs: string[] }>(
        "list_audio_devices",
      );
      setAudioInputs(devices.inputs);
      setAudioOutputs(devices.outputs);

      const saved = await invoke<{
        input_device?: string;
        output_device?: string;
        vad_threshold?: number;
        voice_mode?: string;
        ptt_key?: string;
        audio_profile?: string;
        custom_bitrate?: number | null;
        custom_app?: string;
        custom_noise_suppress?: boolean;
        custom_vad?: boolean;
        custom_vad_threshold?: number;
        custom_channels?: number;
        custom_complexity?: number;
      }>("get_voice_settings");
      setVoiceInputDevice(saved.input_device || "");
      setVoiceOutputDevice(saved.output_device || "");
      setVadThreshold(saved.vad_threshold ?? 0.02);
      setVoiceMode(saved.voice_mode === "ptt" ? "ptt" : "vad");
      setPttKey(saved.ptt_key || "Space");
      const prof = saved.audio_profile;
      setAudioProfile(prof === "music" ? "music" : prof === "custom" ? "custom" : "standard");
      setCustomBitrate(saved.custom_bitrate ?? null);
      setCustomApp(saved.custom_app === "audio" ? "audio" : saved.custom_app === "lowdelay" ? "lowdelay" : "voip");
      setCustomNoiseSuppress(saved.custom_noise_suppress ?? true);
      setCustomVad(saved.custom_vad ?? true);
      setCustomVadThreshold(saved.custom_vad_threshold ?? 0.02);
      setCustomChannels(saved.custom_channels === 2 ? 2 : 1);
      setCustomComplexity(saved.custom_complexity ?? 5);
    } catch (e) {
      console.error("Failed to load voice settings:", e);
    }

    // Enumerate browser audio output devices for screen share audio routing.
    try {
      if (navigator.mediaDevices?.enumerateDevices) {
        const all = await navigator.mediaDevices.enumerateDevices();
        const outputs = all
          .filter((d) => d.kind === "audiooutput" && d.deviceId !== "")
          .map((d) => ({ deviceId: d.deviceId, label: d.label || d.deviceId }));
        setMediaOutputDevices(outputs);
      }
    } catch {
      // enumerateDevices not available — silently skip
    }
  }

  function setMediaOutputDeviceId(id: string) {
    setMediaOutputDeviceIdState(id);
    localStorage.setItem("wavvon.mediaOutputDeviceId", id);
  }

  // Settings saves everything it edited at once. One write, from the values
  // being saved: writing field by field from this render would put back the
  // ones the previous call had just changed.
  async function saveVoiceValues(v: StoredVoiceValues) {
    setVoiceInputDevice(v.inputDevice);
    setVoiceOutputDevice(v.outputDevice);
    setVadThreshold(v.vadThreshold);
    setVoiceMode(v.mode);
    setPttKey(v.pttKey);
    setAudioProfile(v.profile);
    setCustomBitrate(v.customBitrate);
    setCustomApp(v.customApp);
    setCustomNoiseSuppress(v.customNoiseSuppress);
    setCustomVad(v.customVad);
    // The settings page has one sensitivity, so the custom profile uses it too.
    setCustomVadThreshold(v.vadThreshold);
    setCustomComplexity(v.customComplexity);
    setMediaOutputDeviceId(v.mediaOutputDevice);
    try {
      await invoke("save_voice_settings", {
        settings: {
          input_device: v.inputDevice || null,
          output_device: v.outputDevice || null,
          vad_threshold: v.vadThreshold,
          voice_mode: v.mode,
          ptt_key: v.pttKey,
          audio_profile: v.profile,
          custom_bitrate: v.customBitrate,
          custom_app: v.customApp,
          custom_noise_suppress: v.customNoiseSuppress,
          custom_vad: v.customVad,
          custom_vad_threshold: v.vadThreshold,
          custom_channels: customChannels,
          custom_complexity: v.customComplexity,
        },
      });
    } catch (e) {
      setError(identityErrorText(e));
      throw e;
    }
  }

  async function toggleMicTest() {
    try {
      if (micTesting) {
        await invoke("mic_test_stop");
        setMicTesting(false);
      } else {
        await invoke("mic_test_start");
        setMicTesting(true);
      }
    } catch (e) {
      setError(String(e));
    }
  }

  async function toggleSelfMute() {
    const next = !selfMuted;
    setSelfMuted(next);
    playSound(next ? "mute" : "unmute");
    try {
      await invoke("voice_set_muted", { muted: next });
    } catch (e) {
      setError(String(e));
      setSelfMuted(!next);
    }
  }

  async function toggleSelfDeafen() {
    const next = !selfDeafened;
    setSelfDeafened(next);
    if (next && !selfMuted) setSelfMuted(true);
    playSound(next ? "deafen" : "undeafen");
    try {
      await invoke("voice_set_deafened", { deafened: next });
    } catch (e) {
      setError(String(e));
      setSelfDeafened(!next);
    }
  }

  async function handleVoiceLeave() {
    awaitingJoinRef.current = null;
    try {
      await invoke("voice_leave");
      endVisit();
      setVoiceChannelId(null);
      setVoiceHubId(null);
      setSelfMuted(false);
      setSelfDeafened(false);
      if (voiceSoundsOn()) playVoiceTone("down");
    } catch (e) {
      setError(String(e));
    }
  }

  // Accepts a bare channel id too — a voice_move push's destination (events.md
  // §7.1) may not be in the local channel list (voice-only presence), so the
  // mover's target can't always be resolved to a full Channel object.
  async function handleVoiceJoin(channel?: Channel | string) {
    const target = typeof channel === "string" ? { id: channel, is_category: false } : (channel ?? selectedChannel);
    if (!target || target.is_category) return;
    if (voiceChannelIdRef.current === target.id || joiningVoiceRef.current === target.id) return;
    joiningVoiceRef.current = target.id;
    const run = joinChainRef.current.then(() => joinVoiceNow(target.id));
    joinChainRef.current = run;
    await run;
  }

  // Never rejects: a failed join must not block the ones queued behind it.
  async function joinVoiceNow(channelId: string) {
    // A join that was superseded while it waited has nothing left to do.
    if (joiningVoiceRef.current !== channelId) return;
    const channel = channelsRef.current.find((c) => c.id === channelId);
    let lease: VisitLease | null = null;
    const from = activeHubId;
    try {
      if (channel?.allied) {
        // Before the old room goes: refused, the member stays where they are.
        const got = await visitRoom(channel);
        if (!got) return;
        if (got !== "here") lease = got;
      }
      // Unconditional: the shell refuses a second join while in voice, and
      // voiceChannelIdRef lags a join that has only just landed. Leaving when
      // not in voice is a no-op.
      await invoke("voice_leave");
      endVisit();
      visitRef.current = lease;
      setVoiceVisitFrom(lease ? from : null);
      if (lease) setVisitedRoomName({ channelId, name: channel!.name });
      await invoke("voice_join", { channelId, visitId: lease?.linkId ?? null });
      if (voiceSoundsOn()) playVoiceTone("up");
      // The pipeline reads the saved threshold itself; the sub-threshold warning
      // needs the same value here, and nothing else loads it before Settings opens.
      void loadVoiceSettings();
      // voice_join returns once the shell has sent the join, before the hub
      // answers. A queued event move is pushed right after the hub accepts,
      // ahead of voice_joined: read as "not in voice" it became a prompt
      // instead of the move (#784). voice_joined or a refusal clears this.
      awaitingJoinRef.current = channelId;
    } catch (e) {
      if (lease && visitRef.current === lease) endVisit();
      setError(
        String(e) === "owner_hub_no_alliance_voice"
          ? i18n.t("voice.error.alliance_unsupported")
          : !lease && channel?.allied && isVoiceJoinNotGranted(e)
            ? i18n.t("voice.error.alliance_not_granted")
            : String(e),
      );
    } finally {
      if (joiningVoiceRef.current === channelId) joiningVoiceRef.current = null;
    }
  }

  async function refreshVoiceMutes() {
    try {
      const v = await invoke<VoiceMuteInfo[]>("list_voice_mutes");
      setAdminVoiceMutes(v);
    } catch (e) {
      setError(String(e));
    }
  }

  async function handleVoiceMuteMember(publicKey: string) {
    const reason = prompt(i18n.t("hub.admin.members.reason_prompt"));
    if (reason === null) return false;
    await invoke("voice_mute_user_cmd", {
      targetPublicKey: publicKey,
      reason: reason.trim() || null,
    });
    await refreshVoiceMutes();
  }

  async function handleVoiceUnmuteMember(publicKey: string) {
    await invoke("voice_unmute_user_cmd", { targetPublicKey: publicKey });
    await refreshVoiceMutes();
  }

  function handleScreenShare() {
    if (sharing) {
      stopShare();
    } else {
      setShowSharePicker(true);
    }
  }

  async function handleShareStart(opts: ScreenShareOpts) {
    setShowSharePicker(false);
    await startShare(opts);
  }

  function onVoiceJoined(channelId: string, participants: VoiceParticipant[], maySpeak: boolean, hubId: string) {
    // Now, not on the next render: a push handled before it must see us in voice.
    voiceChannelIdRef.current = channelId;
    awaitingJoinRef.current = null;
    setVoiceChannelId(channelId);
    setJoins((n) => n + 1);
    setVoiceHubId(hubId);
    setVoicePartByChannel((prev) => ({ ...prev, [channelId]: participants }));
    setMaySpeak(maySpeak);
    // Hands raised before we arrived: the push only covers what changes.
    invoke<string[]>("voice_floor", { channelId, action: "list" })
      .then((keys) => setVoiceHands((prev) => prev?.channelId === channelId ? prev : { channelId, keys }))
      .catch(() => { /* the next voice-hands corrects it */ });
    setVoicePins(null);
    invoke<{ public_keys: string[]; can_pin: boolean }>("voice_pins", { channelId, action: "list" })
      .then((r) => {
        setVoicePins((prev) => prev?.channelId === channelId ? prev : { channelId, keys: r.public_keys });
        setCanPinIn(r.can_pin ? channelId : null);
      })
      .catch(() => { /* an older hub has no stage; otherwise the next voice-pins corrects it */ });
  }

  function onParticipantJoined(channelId: string, participant: VoiceParticipant) {
    setVoicePartByChannel((prev) => {
      const existing = prev[channelId] ?? [];
      if (existing.some((p) => p.public_key === participant.public_key)) return prev;
      return { ...prev, [channelId]: [...existing, participant] };
    });
  }

  /** Answers with who left, for the announcement: an ally's guest is in no member list here. */
  function onParticipantLeft(channelId: string, publicKey: string): VoiceParticipant | undefined {
    const left = voicePartByChannelRef.current[channelId]?.find((p) => p.public_key === publicKey) ?? seenRef.current.get(publicKey);
    setVoicePartByChannel((prev) => {
      const existing = prev[channelId];
      if (!existing) return prev;
      const next = existing.filter((p) => p.public_key !== publicKey);
      if (next.length === 0) {
        const { [channelId]: _, ...rest } = prev;
        return rest;
      }
      return { ...prev, [channelId]: next };
    });
    return left;
  }

  // Mirrors effective_config in crates/voice/src/pipeline.rs.
  useEffect(() => {
    gateCfgRef.current = {
      vadEnabled: audioProfile === "custom" ? customVad : audioProfile !== "music",
      threshold: audioProfile === "custom" ? customVadThreshold : vadThreshold,
      muted: selfMuted,
      inCall: voiceChannelId !== null,
    };
    subGateRef.current = INITIAL_SUB_GATE_STATE;
  }, [audioProfile, customVad, customVadThreshold, vadThreshold, selfMuted, voiceChannelId]);

  function onMicLevel(level: number) {
    setMicLevel(level);
    const cfg = gateCfgRef.current;
    const next = nextSubGateState(subGateRef.current, { ...cfg, muted: cfg.muted || !cfg.inCall, energy: level, now: Date.now() });
    subGateRef.current = next;
    setMicBelowGate(next.warning);
  }

  async function onHubErrorVoiceJoin() {
    awaitingJoinRef.current = null;
    try {
      await invoke("voice_leave");
    } catch {}
    endVisit();
    setVoiceChannelId(null);
    setVoiceHubId(null);
  }

  // Errors surface and change nothing locally: the hub's next voice-hands is
  // the truth either way.
  function floorCall(action: string, publicKey?: string) {
    if (!voiceChannelId) return;
    invoke("voice_floor", { channelId: voiceChannelId, action, publicKey }).catch((e) => setError(String(e)));
  }
  const floor = voiceChannelId ? {
    maySpeak,
    hands: voiceHands?.channelId === voiceChannelId ? voiceHands.keys : [],
    onRaise: () => floorCall("raise"),
    onGrant: (pk: string) => floorCall("grant", pk),
    onDismiss: (pk: string) => floorCall("lower", pk),
  } : null;
  function pinCall(action: "pin" | "unpin", publicKey: string) {
    if (!voiceChannelId) return;
    invoke("voice_pins", { channelId: voiceChannelId, action, publicKey }).catch((e) => setError(String(e)));
  }
  const stagePins = voiceChannelId ? {
    pins: voicePins?.channelId === voiceChannelId ? voicePins.keys : [],
    canPin: canPinIn === voiceChannelId,
    onPin: (pk: string) => pinCall("pin", pk),
    onUnpin: (pk: string) => pinCall("unpin", pk),
  } : null;

  return {
    voiceChannelId,
    voiceHubId,
    voiceVisitFrom,
    joins,
    roomZone,
    enableRoomMap,
    disableRoomMap,
    moveInRoom,
    moveInRoomForApp,
    roomMover,
    clearRoomMover: () => setRoomMover(null),
    positionRefused,
    positionRefusals,
    isInOrJoiningVoice: () =>
      !!voiceChannelIdRef.current || !!joiningVoiceRef.current || !!awaitingJoinRef.current,
    getVoiceChannelId: () => voiceChannelIdRef.current,
    floor,
    stagePins,
    selfMuted,
    selfDeafened,
    // Deafened you hear nobody, and blocked you hear not them:
    // whoever you cannot hear does not light up as speaking.
    speakingPubkeys: heardSpeakers(speakingPubkeys, selfDeafened, silencedUsers),
    voicePartByChannel: shownRooms,
    voiceInputDevice,
    voiceOutputDevice,
    vadThreshold,
    voiceMode,
    pttKey,
    audioInputs,
    audioOutputs,
    mediaOutputDevices,
    mediaOutputDeviceId,
    setMediaOutputDeviceId,
    micTesting,
    micLevel,
    micBelowGate: micBelowGate && voiceChannelId !== null && !selfMuted,
    adminVoiceMutes,
    voiceMutedKeys,
    showSharePicker,
    setShowSharePicker,
    sharing,
    startShare,
    loadStreamLimits,
    stopShare,
    shareKbps,
    shareAudienceChoice,
    shareLocalStream,
    shareError,
    screenShareViewerRef,
    hubStreams,
    openedStreams,
    openedIds,
    openStream: openStreamOrSay,
    closeStream,
    streamsWebrtc,
    audioProfile,
    setAudioProfile,
    customBitrate,
    setCustomBitrate,
    customApp,
    setCustomApp,
    customNoiseSuppress,
    setCustomNoiseSuppress,
    customVad,
    setCustomVad,
    customVadThreshold,
    setCustomVadThreshold,
    customChannels,
    setCustomChannels,
    customComplexity,
    setCustomComplexity,
    loadVoiceSettings,
    saveVoiceValues,
    toggleMicTest,
    toggleSelfMute,
    toggleSelfDeafen,
    handleVoiceJoin,
    visitedRoomName,
    handleVoiceLeave,
    refreshVoiceMutes,
    handleVoiceMuteMember,
    handleVoiceUnmuteMember,
    handleScreenShare,
    handleShareStart,
    setVoiceInputDevice,
    setVoiceOutputDevice,
    setVadThreshold,
    setVoiceMode,
    setPttKey,
    setMicTesting,
    onVoiceJoined,
    onParticipantJoined,
    onParticipantLeft,
    onMicLevel,
    onHubErrorVoiceJoin,
    voiceGains,
    setVoiceGain,
  };
}
