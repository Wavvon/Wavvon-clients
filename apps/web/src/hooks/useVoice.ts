import type { VoiceChannelNameHint } from "@wavvon/ui";
import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import type { RefObject } from "react";
import type { VoiceEvent } from "@wavvon/sdk";
import { activeSession, activeHubSupports, getActiveHubId, getMyChannelPermissions, fetchSoundboardAudioBytes, markSoundboardPlayed, fetchVoiceRoster, HubApiError } from "@platform";
import type { MyChannelPermissions } from "@platform";
import { playSound, playVoiceTone, formatPubkey, isVoiceJoinNotGranted } from "@wavvon/core";
import { CHANNEL_ACCESS_CHANGED, useBatchedAnnouncement, ROOM_MAP_ATTENUATION, heardSpeakers, withOwnRow } from "@wavvon/ui";
import i18n from "@wavvon/i18n";
import type { Channel, VoiceParticipant, MeInfo, SoundboardClip } from "@shared/types";
import { mergeRoster } from "../utils/voiceRoster";
import { getScoped, setScoped } from "../utils/accountScope";
import { loadPttConfig } from "../utils/pttConfig";
import { VoiceSession, type AudioProfileConfig } from "../platform/voice";
import { voiceErrorMessage } from "../platform/voiceErrors";
import { currentRoom, joinHubRoom, joinVisitRoom, roomCall, setCurrentRoom, type ChannelSink, type JoinedRoom } from "../platform/voiceRoom";
import { OwnerHubUnsupportedError } from "../platform/commands/allianceVoice";
import { hubLink, linkSupports, type VisitLease } from "../platform/allianceVisit";
import type { VoiceZone, VoiceZoneAttenuation } from "../platform/voice";

// The voice audio profile is persisted by SettingsPage under this key; read
// it here so the saved profile is actually applied to the live session.
function loadVoiceAudioProfile(): AudioProfileConfig | undefined {
  try {
    const raw = localStorage.getItem("wavvon.audio_profile");
    if (raw) return JSON.parse(raw) as AudioProfileConfig;
  } catch { /* fall back to session defaults */ }
  return undefined;
}

// Voice join/leave sound cues, gated by a preference (default on). Per
// account — it's a notification-style preference, like the mention ping.
function voiceSoundsOn(): boolean {
  try { return getScoped("wavvon.voiceSounds") !== "0"; } catch { return true; }
}

// Filled in by App once useVideo/useWhisper/useVoiceMoveUx have run, so this
// hook can dispose the camera session, stop an in-progress whisper, and clear
// the voice-move name hint without owning any of those states itself. Read
// through a ref (updated every render) so handleVoiceJoin/handleVoiceLeave —
// called from the frozen WS handler registry via onVoiceMovePush — always see
// the current implementations.
export interface VoiceExtDeps {
  createVideoSession: (channelId: string, linkId: string) => void;
  disposeVideo: () => void;
  stopShare: () => void;
  stopWhisperIfActive: () => void;
  receiveWhisper: (senderPubkey: string, active: boolean) => void;
  whisperOptout: () => boolean;
  /** The hub took us out of the room: leave it and say so. */
  onKicked: (channelId: string) => void;
  /** Name the voice bar shows for a channel the open hub's list does not hold:
   *  a voice move's destination, or an ally's room once another hub is open. */
  setVoiceChannelNameHint: (hint: VoiceChannelNameHint | null) => void;
}

export interface UseVoiceParams {
  publicKey: string | null;
  publicKeyRef: RefObject<string | null>;
  meInfoRef: RefObject<MeInfo | null>;
  showHubError: (msg: string) => void;
  // The listChannels() -> setChannels resync used when a spawner join
  // lands in a sibling room not yet in the local channel list.
  refetchChannels: () => void;
  extRef: RefObject<VoiceExtDeps>;
  /** The open hub's channels and its allies', read when a join starts. */
  channelsRef: RefObject<Channel[]>;
  /** See useScreenShare: how an ally's room is reached. */
  visitRoom: (channel: Channel) => Promise<VisitLease | "here" | null>;
  /** Blocked people: you hear nothing from them. */
  silencedUsers: ReadonlySet<string>;
}

// Voice session lifecycle (join/leave/mute/deafen), the roster + zone WS
// handlers, push-to-talk, per-user gain, and the soundboard trigger. Camera
// video and whisper are separate hooks/app state, wired in via `extRef` —
// see the CRITICAL correctness constraint on handleVoiceJoin below.
export function useVoice({ publicKey, publicKeyRef, meInfoRef, showHubError, refetchChannels, extRef, channelsRef, visitRoom, silencedUsers }: UseVoiceParams) {
  const silencedRef = useRef(silencedUsers);
  silencedRef.current = silencedUsers;
  const [voiceChannelId, setVoiceChannelId] = useState<string | null>(null);
  // The hub carrying the call: the owning hub on an alliance visit.
  const [voiceHubUrl, setVoiceHubUrl] = useState<string | null>(null);
  const [voiceLinkId, setVoiceLinkId] = useState<string | null>(null);
  const [selfMuted, setSelfMuted] = useState(false);
  const [selfDeafened, setSelfDeafened] = useState(false);
  const [micBelowGate, setMicBelowGate] = useState(false);
  const voiceSessionRef = useRef<VoiceSession | null>(null);
  useEffect(() => { voiceSessionRef.current?.setSilenced(silencedUsers); }, [silencedUsers]);
  // The channel a join is under way for. Each `voice_join` makes the hub mint
  // a new single-use token and drop the previous one, so a second click while
  // the first join is still waiting cancels it: thirteen clicks after a slow
  // join meant thirteen refused sessions and no voice at all (#257).
  const joiningVoiceRef = useRef<string | null>(null);
  // The join in flight, so the next one waits for it (#773): a queued event
  // move arrives right after voice_joined, mid-join.
  const joinChainRef = useRef<Promise<void>>(Promise.resolve());
  const [voiceGains, setVoiceGains] = useState<Record<string, number>>(() => {
    try { return JSON.parse(getScoped("wavvon.voice_gains") || "{}") as Record<string, number>; }
    catch { return {}; }
  });
  const [voicePartByChannel, setVoicePartByChannel] = useState<Record<string, VoiceParticipant[]>>({});
  // onVoiceState runs from a frozen handler registry, so it reads the roster
  // through a ref to name whoever just left.
  const voicePartByChannelRef = useRef(voicePartByChannel);
  voicePartByChannelRef.current = voicePartByChannel;
  const shownRooms = useMemo(() => withOwnRow(voicePartByChannel, voiceChannelId, meInfoRef.current), [voicePartByChannel, voiceChannelId, meInfoRef]);
  const { announcement: voicePoliteAnnouncement, announce: announceVoice } = useBatchedAnnouncement();
  // The room map: the first voice zone in the room we are in, as the UI draws
  // it. VoiceSession keeps its own copy for the attenuation.
  const [roomZone, setRoomZone] = useState<{ zoneId: string; positions: Record<string, number[]> } | null>(null);
  const [roomMover, setRoomMover] = useState<string | null>(null);
  useEffect(() => { if (!voiceChannelId) { setRoomZone(null); setRoomMover(null); } }, [voiceChannelId]);
  // Our own place as the hub last confirmed it (its broadcast, or the zone
  // state on join): what a move the hub refuses snaps back to.
  const confirmedSelfRef = useRef<Record<string, number[]>>({});
  // Counts refusals, for the mini-app that caused one; the map shows the
  // latest for a few seconds.
  const [positionRefusals, setPositionRefusals] = useState(0);
  const [positionRefused, setPositionRefused] = useState(false);
  useEffect(() => {
    if (!positionRefused) return;
    const timer = setTimeout(() => setPositionRefused(false), 5000);
    return () => clearTimeout(timer);
  }, [positionRefused, positionRefusals]);
  const [voiceActiveUsers, setVoiceActiveUsers] = useState<Set<string>>(new Set());
  const [soundboardPlayingClipId, setSoundboardPlayingClipId] = useState<string | null>(null);
  const [pttConfig, setPttConfig] = useState(loadPttConfig);
  // The floor (`voice.hands`): whether the relay carries what we send in the
  // room we are in, and who there has a hand up. Keyed by channel because
  // `voice_hands` can arrive before the session reports itself ready.
  const [maySpeak, setMaySpeak] = useState(true);
  const [voiceHands, setVoiceHands] = useState<{ channelId: string; keys: string[] } | null>(null);
  // The room's stage (`voice.pins`), held by the hub like the hands.
  const [voicePins, setVoicePins] = useState<{ channelId: string; keys: string[] } | null>(null);
  // Your own `voice.stage` in the room you are in, as the hub resolved it.
  const [canPinIn, setCanPinIn] = useState<string | null>(null);

  // handleVoiceJoin's "already there" guard is called both from JSX (fresh
  // voiceChannelId) and from the frozen onVoiceMove WS handler (via
  // onVoiceMovePush) — the ref keeps that guard correct from either call site.
  const voiceChannelIdRef = useRef<string | null>(null);
  // Counts the joins: the hub forgets our mute state with the old session.
  const [joins, setJoins] = useState(0);
  useEffect(() => { voiceChannelIdRef.current = voiceChannelId; }, [voiceChannelId]);

  // Per-instance teardown on unmount (key-remounted account switch etc.);
  // module-level WS sessions are reset separately by AccountRoot.
  useEffect(() => {
    return () => {
      voiceSessionRef.current?.stop();
    };
  }, []);

  // Reload PTT config when the settings screen changes it.
  useEffect(() => {
    const reload = () => setPttConfig(loadPttConfig());
    window.addEventListener("wavvon:ptt", reload);
    return () => window.removeEventListener("wavvon:ptt", reload);
  }, []);

  // Push-to-talk: only active when enabled AND in voice. Start muted; the
  // bound key unmutes while held. When disabled, this effect does nothing,
  // so non-PTT users are entirely unaffected.
  useEffect(() => {
    if (!pttConfig.enabled || !voiceChannelId) return;
    setSelfMuted(true);
    voiceSessionRef.current?.setMuted(true);
    const isTyping = (t: EventTarget | null) => {
      const el = t as HTMLElement | null;
      return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
    };
    const down = (e: KeyboardEvent) => {
      if (e.code !== pttConfig.key || e.repeat || isTyping(e.target)) return;
      e.preventDefault();
      setSelfMuted(false);
      voiceSessionRef.current?.setMuted(false);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== pttConfig.key) return;
      setSelfMuted(true);
      voiceSessionRef.current?.setMuted(true);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [pttConfig.enabled, pttConfig.key, voiceChannelId]);

  // Sound cue when someone else joins/leaves the voice channel you're in.
  // Counts OTHERS only, so it never double-fires with the self join/leave tone.
  const prevVoiceOthersRef = useRef(0);
  useEffect(() => {
    if (!voiceChannelId) { prevVoiceOthersRef.current = 0; return; }
    const others = (voicePartByChannel[voiceChannelId] ?? []).filter((p) => p.public_key !== publicKey).length;
    const prev = prevVoiceOthersRef.current;
    if (voiceSoundsOn() && others !== prev) {
      try { playVoiceTone(others > prev ? "up" : "down"); } catch { /* audio not ready */ }
    }
    prevVoiceOthersRef.current = others;
  }, [voicePartByChannel, voiceChannelId, publicKey]);

  // Channel-scoped effective permissions for the joined voice channel, from
  // GET /channels/:id/my-permissions (self-service, no manage_roles needed).
  // Null while unjoined, loading, or on fetch failure — callers fall back to
  // the hub-wide role baseline then; the server check stays authoritative.
  const [myVoicePerms, setMyVoicePerms] = useState<MyChannelPermissions | null>(null);
  useEffect(() => {
    if (!voiceChannelId) { setMyVoicePerms(null); return; }
    let seq = 0;
    const read = () => {
      const mine = ++seq;
      getMyChannelPermissions(voiceChannelId)
        .then((p) => { if (mine === seq) setMyVoicePerms(p); })
        .catch(() => { if (mine === seq) setMyVoicePerms(null); });
    };
    read();
    window.addEventListener(CHANNEL_ACCESS_CHANGED, read);
    return () => { seq = -1; window.removeEventListener(CHANNEL_ACCESS_CHANGED, read); };
  }, [voiceChannelId]);

  // An ally's room lives on the owning hub, over a visit's socket: what the
  // room itself reports is applied to the screen here, ahead of the member's
  // own hub, which brings the same news over the link between the two.
  const voiceVisitRef = useRef<VisitLease | null>(null);
  /** The hub of ours a visited room was entered from. */
  const [voiceVisitFrom, setVoiceVisitFrom] = useState<string | null>(null);
  const endVisit = () => {
    voiceVisitRef.current?.release();
    voiceVisitRef.current = null;
    setVoiceVisitFrom(null);
  };
  const latestRef = useRef<{ onVoiceState: (raw: unknown) => void } | null>(null);

  // Tear the current room down before opening another. Without this, repeated
  // joins stack independent VoiceSessions (joining several rooms at once)
  // and only the last is tracked, so leaving leaves the earlier ones connected
  // as stale roster entries that block temp-channel cleanup. stop() sets
  // closed=true before the room leaves, so the old session's onClose does not
  // fire and cannot clobber the new session's state.
  function teardownCurrentVoice() {
    // The hub says that someone left, but not who is invisible.
    const left = voiceChannelIdRef.current;
    const me = publicKeyRef.current;
    if (left) {
      setVoicePartByChannel((prev) => (prev[left] ? { ...prev, [left]: prev[left].filter((p) => p.public_key !== me) } : prev));
    }
    extRef.current.disposeVideo();
    extRef.current.stopShare();
    if (voiceSessionRef.current) {
      voiceSessionRef.current.stop();
      voiceSessionRef.current = null;
    }
    setCurrentRoom(null);
    endVisit();
  }

  // Everything around the room is the same whether it is on our hub or on an
  // allied one; only `join` differs. The mic is opened first, so a permission
  // prompt cannot leave a joined room silent, and the room is joined by the
  // SDK, which listens to the socket from the moment it asks for the room: keys,
  // roster and zones the hub pushes right after `voice_joined` wait in its queue
  // until the session reads them (Wavvon-clients#771).
  async function startVoiceSession(targetChannelId: string, join: (onChannel: ChannelSink) => Promise<JoinedRoom>) {
    const myPk = publicKeyRef.current ?? "";
    const visit = voiceVisitRef.current !== null;
    setVoiceVisitFrom(visit ? activeSession().hub_id : null);
    const session: VoiceSession = new VoiceSession(
      {
        onClose: () => {
          if (voiceSessionRef.current !== session) return;
          voiceSessionRef.current = null;
          session.stop();
          setCurrentRoom(null);
          extRef.current.disposeVideo();
          extRef.current.stopShare();
          endVisit();
          setVoiceChannelId(null);
          setVoiceHubUrl(null);
          setVoiceLinkId(null);
          setMaySpeak(true);
          setVoiceHands(null);
          setVoicePins(null);
          setMicBelowGate(false);
          extRef.current.setVoiceChannelNameHint(null);
          setSelfMuted(false);
          setSelfDeafened(false);
          showHubError(i18n.t("voice.connection_lost"));
        },
        onSpeaking: (speaking) => {
          // The hub tells everyone else; your own row lights from the local
          // detector, which is also the only signal while you are invisible.
          const me = publicKeyRef.current;
          if (me) {
            setVoiceActiveUsers((prev) => {
              if (speaking === prev.has(me)) return prev;
              const next = new Set(prev);
              if (speaking) next.add(me); else next.delete(me);
              return next;
            });
          }
        },
        onGateWarning: setMicBelowGate,
        onRoomEvent: (ev) => { if (voiceVisitRef.current) applyVisitEvent(ev); },
      },
      loadVoiceAudioProfile(),
      myPk,
    );
    voiceSessionRef.current = session;
    session.setSilenced(silencedRef.current);
    setVoiceHands(null);
    setVoicePins(null);
    let joined: JoinedRoom | null = null;
    try {
      await session.prepare();
      joined = await join((channel) => session.adoptChannel(channel));
      if (voiceSessionRef.current !== session) {
        void joined.room.leave().catch(() => {});
        return;
      }
      setCurrentRoom(joined);
      await session.run(joined.room);
    } catch (e) {
      if (voiceSessionRef.current === session) {
        voiceSessionRef.current = null;
        // The room we came from is already closed.
        setVoiceChannelId(null);
        setVoiceHubUrl(null);
        setVoiceLinkId(null);
      }
      setCurrentRoom(null);
      session.stop();
      void joined?.room.leave().catch(() => {});
      // The hub may already hold us in the roster when the transport failed.
      if (!joined && !visit) { try { activeSession().ws?.leaveVoice(targetChannelId); } catch { /* socket gone */ } }
      throw e;
    }

    const room = joined.room;
    const channelId = room.channelId;
    setVoiceChannelId(channelId);
    setVoiceHubUrl(joined.hubUrl);
    setVoiceLinkId(joined.linkId);
    if (voiceSoundsOn()) { try { playVoiceTone("up"); } catch { /* audio not ready */ } }
    setSelfMuted(false);
    setSelfDeafened(false);
    const me = meInfoRef.current;
    if (me) {
      setVoicePartByChannel((prev) => {
        const existing = prev[channelId] ?? [];
        if (existing.some((p) => p.public_key === me.public_key)) return prev;
        return { ...prev, [channelId]: [...existing, { public_key: me.public_key, display_name: me.display_name }] };
      });
    }
    if (!visit) { try { activeSession().ws?.watchVoice(channelId); } catch { /* ws not ready */ } }
    else room.setWhisperOptout(extRef.current.whisperOptout());
    // Spin up the video session now (camera off) so it catches the
    // hub's video_participants roster pushed at voice-join.
    extRef.current.createVideoSession(channelId, joined.linkId);
    if (channelId !== targetChannelId) refetchChannels();

    // An older hub never sends may_speak; the room reads a missing field as "may speak".
    setMaySpeak(room.maySpeak);
    // Hands raised and pins set before we arrived: the pushes only cover what changes.
    if (visit || activeHubSupports("voice.hands")) {
      room.raisedHands()
        .then((keys) => setVoiceHands((prev) => prev?.channelId === channelId ? prev : { channelId, keys }))
        .catch(() => { /* the next voice_hands corrects it */ });
    }
    if (visit || activeHubSupports("voice.pins")) {
      room.listPins()
        .then((r) => {
          setVoicePins((prev) => prev?.channelId === channelId ? prev : { channelId, keys: r.publicKeys });
          setCanPinIn(r.canPin ? channelId : null);
        })
        .catch(() => { /* the next voice_pins corrects the stage; no pin button meanwhile */ });
    }
  }

  // What a visited room reports, as the screen already takes it from the
  // handler registry on our own hub.
  function applyVisitEvent(ev: VoiceEvent) {
    const channel_id = currentRoom()?.channelId;
    if (!channel_id) return;
    const { onVoiceState: apply } = latestRef.current!;
    switch (ev.type) {
      case "roster":
        apply({
          type: "voice_roster_update",
          channel_id,
          participants: ev.participants.map((p) => ({ sender_id: p.senderId, public_key: p.publicKey, display_name: p.displayName })),
        });
        break;
      case "speaking":
        apply({ type: "voice_participant_speaking", channel_id, public_key: ev.publicKey, speaking: ev.speaking });
        break;
      case "self_state":
        apply({ type: "voice_participant_self_state", channel_id, public_key: ev.publicKey, muted: ev.muted, deafened: ev.deafened });
        break;
      case "hands":
        apply({ type: "voice_hands", channel_id, public_keys: ev.publicKeys });
        break;
      case "pins":
        apply({ type: "voice_pins", channel_id, public_keys: ev.publicKeys });
        break;
      case "whisper":
        extRef.current.receiveWhisper(ev.publicKey, ev.active);
        break;
      case "talk_granted":
        apply({ type: "voice_talk_granted", channel_id, public_key: publicKeyRef.current });
        break;
      case "kicked":
        extRef.current.onKicked(channel_id);
        break;
    }
  }

  // Accepts a bare channel id too — a voice_move push's destination (events.md
  // §7.1) may not be in the local channel list (voice-only presence), so the
  // mover's target can't always be resolved to a full Channel object.
  //
  // CRITICAL: called both from JSX and from the frozen onVoiceMove WS handler
  // (stableHandlers memo, via onVoiceMovePush) — must read only refs, stable
  // setters, extRef.current (updated every render, read at call time), and
  // module-level functions. Never read non-ref state/props here.
  async function handleVoiceJoin(targetChannelId: string) {
    if (voiceChannelIdRef.current === targetChannelId) return;
    if (!voiceTransportAvailable()) { showHubError(i18n.t("voice.error.unsupported_browser")); return; }
    if (joiningVoiceRef.current === targetChannelId) return;
    joiningVoiceRef.current = targetChannelId;
    const run = joinChainRef.current.then(() => joinVoiceNow(targetChannelId));
    joinChainRef.current = run;
    await run;
  }

  // Never rejects: a failed join must not block the ones queued behind it.
  async function joinVoiceNow(targetChannelId: string) {
    // A join that was superseded while it waited has nothing left to do.
    if (joiningVoiceRef.current !== targetChannelId) return;
    const channel = channelsRef.current.find((c) => c.id === targetChannelId);
    let lease: VisitLease | null = null;
    try {
      if (channel?.allied) {
        // Before the old room goes: refused, the member stays where they are.
        const got = await visitRoom(channel);
        if (!got) return;
        if (got !== "here") lease = got;
      }
      teardownCurrentVoice();
      if (!lease) {
        await startVoiceSession(targetChannelId, (onChannel) => joinHubRoom(targetChannelId, onChannel));
        return;
      }
      const { visit } = lease;
      voiceVisitRef.current = lease;
      extRef.current.setVoiceChannelNameHint({ channelId: targetChannelId, name: channel!.name });
      await startVoiceSession(targetChannelId, (onChannel) => joinVisitRoom(visit, targetChannelId, onChannel));
    } catch (e) {
      if (lease && voiceVisitRef.current === lease) { endVisit(); extRef.current.setVoiceChannelNameHint(null); }
      if (e instanceof OwnerHubUnsupportedError) showHubError(i18n.t("voice.error.alliance_unsupported"));
      else if (lease === null && channel?.allied && isVoiceJoinNotGranted(e)) showHubError(i18n.t("voice.error.alliance_not_granted"));
      else showHubError(voiceErrorMessage(e));
    } finally {
      if (joiningVoiceRef.current === targetChannelId) joiningVoiceRef.current = null;
    }
  }

  function handleVoiceLeave() {
    if (voiceChannelId && voiceSoundsOn()) { try { playVoiceTone("down"); } catch { /* audio not ready */ } }
    const channelId = voiceChannelId;
    // Camera, share and whisper are scoped to the voice session — tear them down too.
    extRef.current.disposeVideo();
    extRef.current.stopShare();
    extRef.current.stopWhisperIfActive();
    voiceSessionRef.current?.stop();
    voiceSessionRef.current = null;
    setCurrentRoom(null);
    endVisit();
    setVoiceChannelId(null);
    setVoiceHubUrl(null);
    setVoiceLinkId(null);
    setMaySpeak(true);
    setVoiceHands(null);
    setVoicePins(null);
    setMicBelowGate(false);
    extRef.current.setVoiceChannelNameHint(null);
    setSelfMuted(false);
    setSelfDeafened(false);
    const me = meInfoRef.current;
    if (me && channelId) {
      setVoicePartByChannel((prev) => {
        const existing = prev[channelId];
        if (!existing) return prev;
        const next = existing.filter((p) => p.public_key !== me.public_key);
        if (next.length === 0) {
          const { [channelId]: _, ...rest } = prev;
          return rest;
        }
        return { ...prev, [channelId]: next };
      });
    }
  }

  // Tell the room our mute and deafen state (hubs with voice.mute.state).
  // Push-to-talk mutes between key presses, which is not being muted, so a
  // push-to-talk member reports only a deafen.
  useEffect(() => {
    // The room's hub, which need not be the open one.
    if (!voiceChannelId || !voiceLinkId || !linkSupports(voiceLinkId, "voice.mute.state")) return;
    hubLink(voiceLinkId)?.send({ type: "voice_self_state", channel_id: voiceChannelId, muted: !pttConfig.enabled && selfMuted, deafened: selfDeafened });
  }, [joins, voiceChannelId, voiceLinkId, selfMuted, selfDeafened, pttConfig.enabled]);

  function handleToggleMute() {
    const next = !selfMuted;
    setSelfMuted(next);
    voiceSessionRef.current?.setMuted(next);
    if (voiceSoundsOn()) playSound(next ? "mute" : "unmute");
  }

  function handleToggleDeafen() {
    const next = !selfDeafened;
    setSelfDeafened(next);
    if (next) setSelfMuted(true);
    voiceSessionRef.current?.setDeafened(next);
    if (voiceSoundsOn()) playSound(next ? "deafen" : "undeafen");
  }

  const handleSetVoiceGain = useCallback((pk: string, gainPct: number) => {
    setVoiceGains((prev) => {
      const next = { ...prev, [pk]: gainPct };
      try { setScoped("wavvon.voice_gains", JSON.stringify(next)); } catch {}
      return next;
    });
    voiceSessionRef.current?.setSenderGain(pk, gainPct);
  }, []);

  // Triggers a soundboard clip (soundboard.md §1): decode it via the same
  // browser Opus decoder used for playback, mix it into the outgoing voice
  // stream ahead of Opus encoding, then POST the attribution event. The
  // session itself is the "one clip at a time" enforcement (playClip
  // refuses while one is already queued); soundboardPlayingClipId only
  // drives the popover's disabled state.
  async function handleTriggerSoundboardClip(clip: SoundboardClip) {
    const session = voiceSessionRef.current;
    if (!session || !voiceChannelId) return;
    if (session.getPlayingClipId()) return;
    try {
      const bytes = await fetchSoundboardAudioBytes(clip.id);
      const pcm = await session.decodeClipPcm(bytes);
      if (!session.playClip(clip.id, pcm)) return;
      setSoundboardPlayingClipId(clip.id);
      const durationMs = (pcm.length / 48000) * 1000;
      setTimeout(() => {
        setSoundboardPlayingClipId((cur) => (cur === clip.id ? null : cur));
      }, durationMs + 200);
      await markSoundboardPlayed(clip.id, voiceChannelId);
    } catch (e) {
      showHubError(e instanceof HubApiError ? e.message : String(e));
    }
  }

  // Counts who came and went. A roster asked for before the last of them would
  // bring back whoever left while it was on its way, so it is asked again.
  const movesRef = useRef(0);
  async function loadRoster() {
    const hub = getActiveHubId();
    for (;;) {
      const moves = movesRef.current;
      const roster = await fetchVoiceRoster();
      if (hub !== getActiveHubId()) return;
      if (moves === movesRef.current) { setVoicePartByChannel(roster); return; }
    }
  }

  // The room open on screen without being in it: its hub tells who speaks, is
  // muted or has a camera on only to who watches it.
  const viewedRoomRef = useRef<string | null>(null);
  function watchViewedRoom() {
    const viewed = viewedRoomRef.current;
    if (!viewed) return;
    activeSession().ws?.watchVoice(viewed);
    // How they were before we looked.
    loadRoster().catch(() => {});
  }
  function viewRoom(channelId: string | null) {
    const was = viewedRoomRef.current;
    if (was === channelId) return;
    viewedRoomRef.current = channelId;
    if (was) {
      // Whoever was speaking there is no longer followed.
      const gone = new Set((voicePartByChannel[was] ?? []).map((p) => p.public_key));
      if (was !== voiceChannelIdRef.current) setVoiceActiveUsers((prev) => new Set([...prev].filter((pk) => !gone.has(pk))));
      if (!channelId) {
        const own = voiceVisitRef.current === null ? voiceChannelIdRef.current : null;
        try { if (own) activeSession().ws?.watchVoice(own); else activeSession().ws?.unwatchVoice(); } catch { /* ws not ready */ }
      }
    }
    try { watchViewedRoom(); } catch { /* the reconnect asks again */ }
  }

  // WS arms — plugged into App's handler registry after its own hub-id filter.
  function onVoiceState(raw: unknown) {
    const m = raw as { type?: string; channel_id?: string; participants?: VoiceParticipant[]; participant?: VoiceParticipant; public_key?: string; speaking?: boolean; may_speak?: boolean; public_keys?: string[]; muted?: boolean; deafened?: boolean; camera?: boolean };
    if (!m.channel_id) return;
    const channelId = m.channel_id;
    if (m.type === "voice_participant_left" || m.type === "voice_participant_joined") movesRef.current++;

    // The room (the SDK) answers `voice_joined`; what it says is read off it once joined.
    if (m.type === "voice_joined") {
      setJoins((n) => n + 1);
      // The room's own roster carries no mute state, so who is already muted comes from the hub.
      if (voiceVisitRef.current === null) {
        fetchVoiceRoster().then((roster) => {
          const known = new Map((roster[channelId] ?? []).map((p) => [p.public_key, p]));
          setVoicePartByChannel((prev) => {
            const list = prev[channelId];
            if (!list) return prev;
            return { ...prev, [channelId]: list.map((p) => { const k = known.get(p.public_key); return k ? { ...p, muted: k.muted, deafened: k.deafened, camera: k.camera } : p; }) };
          });
        }).catch(() => {});
      }
      return;
    }
    if (m.type === "voice_pins") {
      setVoicePins({ channelId, keys: m.public_keys ?? [] });
      return;
    }
    if (m.type === "voice_hands") {
      setVoiceHands({ channelId, keys: m.public_keys ?? [] });
      return;
    }
    if (m.type === "voice_talk_granted") {
      if (m.public_key && m.public_key === publicKeyRef.current) setMaySpeak(true);
      return;
    }

    if (m.type === "voice_participant_left") {
      if (!m.public_key) return;
      const leftKey = m.public_key;
      if (channelId === voiceChannelIdRef.current) {
        if (leftKey !== publicKeyRef.current) {
          // An ally's room is told twice, by its own hub and by ours: said once.
          const left = voicePartByChannelRef.current[channelId]?.find((p) => p.public_key === leftKey);
          if (left) announceVoice(i18n.t("voice.announce.left", { name: left.display_name || formatPubkey(leftKey) }));
        }
      }
      setVoicePartByChannel((prev) => {
        const existing = prev[channelId];
        if (!existing) return prev;
        const next = existing.filter((p) => p.public_key !== leftKey);
        if (next.length === 0) {
          const { [channelId]: _, ...rest } = prev;
          return rest;
        }
        return { ...prev, [channelId]: next };
      });
      setVoiceActiveUsers((prev) => {
        if (!prev.has(leftKey)) return prev;
        const next = new Set(prev);
        next.delete(leftKey);
        return next;
      });
    } else if (m.type === "voice_participant_joined") {
      if (!m.participant) return;
      const joined = m.participant;
      if (channelId === voiceChannelIdRef.current && joined.public_key !== publicKeyRef.current
        && !voicePartByChannelRef.current[channelId]?.some((p) => p.public_key === joined.public_key)) {
        announceVoice(i18n.t("voice.announce.joined", { name: joined.display_name || formatPubkey(joined.public_key) }));
      }
      setVoicePartByChannel((prev) => {
        const existing = prev[channelId] ?? [];
        if (existing.some((p) => p.public_key === joined.public_key)) return prev;
        return { ...prev, [channelId]: [...existing, joined] };
      });
    } else if (m.type === "voice_participant_self_state") {
      const pk = m.public_key;
      if (!pk) return;
      const muted = !!m.muted;
      const deafened = !!m.deafened;
      setVoicePartByChannel((prev) => {
        const list = prev[channelId];
        if (!list) return prev;
        return { ...prev, [channelId]: list.map((p) => (p.public_key === pk ? { ...p, muted, deafened, camera: m.camera ?? p.camera } : p)) };
      });
    } else if (m.type === "voice_participant_speaking") {
      if (!m.public_key) return;
      const speakerKey = m.public_key;
      const isSpeaking = m.speaking ?? true;
      setVoiceActiveUsers((prev) => {
        const hasSpeaker = prev.has(speakerKey);
        if (isSpeaking === hasSpeaker) return prev;
        const next = new Set(prev);
        if (isSpeaking) next.add(speakerKey); else next.delete(speakerKey);
        return next;
      });
    } else if (m.participants) {
      setVoicePartByChannel((prev) => ({ ...prev, [channelId]: mergeRoster(prev[channelId], m.participants!) }));
    }
  }

  function onVoiceZoneState(raw: unknown) {
    const m = raw as { channel_id?: string; zones?: VoiceZone[] };
    if (!m.channel_id || !m.zones) return;
    // Only sent on our own voice join, so it is the room we are in.
    const z = m.zones[0];
    const me = publicKeyRef.current;
    confirmedSelfRef.current = z && me && z.positions[me] ? { [z.zone_id]: z.positions[me] } : {};
    setRoomZone(z ? { zoneId: z.zone_id, positions: { ...z.positions } } : null);
  }

  function onVoiceZoneCreated(raw: unknown) {
    const m = raw as { zone_id?: string; name?: string; coordinate_system?: string; attenuation?: VoiceZoneAttenuation };
    if (!m.zone_id || !m.name || !m.coordinate_system || !m.attenuation) return;
    const zoneId = m.zone_id;
    setRoomZone((cur) => cur ?? { zoneId, positions: {} });
  }

  function onVoiceZoneDestroyed(raw: unknown) {
    const m = raw as { zone_id?: string };
    if (!m.zone_id) return;
    setRoomZone((cur) => (cur?.zoneId === m.zone_id ? null : cur));
  }

  // The hub names the member `pubkey` here (WsServerMessage::VoicePositionUpdated);
  // reading `public_key` meant no position from anyone ever reached the mix.
  function onVoicePositionUpdated(raw: unknown) {
    const m = raw as { zone_id?: string; pubkey?: string; position?: number[] };
    if (!m.zone_id || !m.pubkey || !m.position) return;
    const { zone_id: zoneId, pubkey, position } = m;
    if (pubkey === publicKeyRef.current) confirmedSelfRef.current[zoneId] = position;
    setRoomZone((cur) => (cur?.zoneId === zoneId ? { ...cur, positions: { ...cur.positions, [pubkey]: position } } : cur));
  }

  // The hub answered a move with an `error` frame (context
  // voice_position_update): everyone else hears us where we last were, so the
  // dot and our own attenuation go back there too.
  function onVoicePositionRefused() {
    const me = publicKeyRef.current;
    if (!me) return;
    setRoomZone((cur) => {
      if (!cur) return cur;
      const back = confirmedSelfRef.current[cur.zoneId] ?? null;
      voiceSessionRef.current?.setMyPosition(cur.zoneId, back);
      const positions = { ...cur.positions };
      if (back) positions[me] = back;
      else delete positions[me];
      return { ...cur, positions };
    });
    setPositionRefused(true);
    setPositionRefusals((n) => n + 1);
  }

  // The hub checks channels.manage for both; this only asks.
  function enableRoomMap() {
    currentRoom()?.createZone(crypto.randomUUID(), "room", "2d", ROOM_MAP_ATTENUATION, "any_channel_member");
  }

  function disableRoomMap() {
    if (roomZone) currentRoom()?.destroyZone(roomZone.zoneId);
  }

  function moveInRoom(position: number[], zoneId?: string) {
    const me = publicKeyRef.current;
    const zone = roomZone && (zoneId === undefined || zoneId === roomZone.zoneId) ? roomZone : null;
    if (!zone || !me) return;
    // One path for the map and for a mini-app: the room sends at most one
    // position every 50 ms (the hub drops closer ones), the newest of them.
    // A position it refuses to send is a refusal like the hub's own.
    try {
      currentRoom()?.setPosition(zone.zoneId, position);
    } catch {
      onVoicePositionRefused();
      return;
    }
    voiceSessionRef.current?.setMyPosition(zone.zoneId, position);
    setRoomZone((cur) => (cur?.zoneId === zone.zoneId ? { ...cur, positions: { ...cur.positions, [me]: position } } : cur));
  }

  function moveInRoomForApp(appTitle: string, zoneId: string, position: number[]) {
    setRoomMover(appTitle);
    moveInRoom(position, zoneId);
  }

  // Errors surface as a toast and change nothing locally: the hub's next
  // voice_hands is the truth either way.
  function floorCall(call: Promise<void>) {
    call.catch((e) => showHubError(e instanceof HubApiError ? e.message : String(e)));
  }
  const floor = voiceChannelId ? {
    maySpeak,
    hands: voiceHands?.channelId === voiceChannelId ? voiceHands.keys : [],
    onRaise: () => floorCall(roomCall((r) => r.raiseHand())),
    onLower: () => { const me = publicKeyRef.current; if (me) floorCall(roomCall((r) => r.lowerHand(me))); },
    onGrant: (pk: string) => floorCall(roomCall((r) => r.grantTalk(pk))),
    onDismiss: (pk: string) => floorCall(roomCall((r) => r.lowerHand(pk))),
  } : null;
  const stagePins = voiceChannelId ? {
    pins: voicePins?.channelId === voiceChannelId ? voicePins.keys : [],
    canPin: canPinIn === voiceChannelId,
    onPin: (pk: string) => floorCall(roomCall((r) => r.pin(pk))),
    onUnpin: (pk: string) => floorCall(roomCall((r) => r.unpin(pk))),
  } : null;

  latestRef.current = { onVoiceState };

  return {
    viewRoom,
    watchViewedRoom,
    voiceChannelId,
    voiceHubUrl,
    voiceLinkId,
    voiceVisitFrom,
    pttConfig,
    isInOrJoiningVoice: () => !!voiceChannelIdRef.current || !!joiningVoiceRef.current,
    getVoiceChannelId: () => voiceChannelIdRef.current,
    floor,
    stagePins,
    selfMuted,
    selfDeafened,
    micBelowGate,
    voiceSessionRef,
    voiceGains,
    handleSetVoiceGain,
    voicePartByChannel: shownRooms,
    setVoicePartByChannel,
    loadRoster,
    voicePoliteAnnouncement,
    roomZone,
    enableRoomMap,
    disableRoomMap,
    moveInRoom,
    moveInRoomForApp,
    roomMover,
    clearRoomMover: () => setRoomMover(null),
    positionRefused,
    positionRefusals,
    onVoicePositionRefused,
    // Deafened you hear nobody, and blocked you hear not them:
    // whoever you cannot hear does not light up as speaking.
    voiceActiveUsers: heardSpeakers(voiceActiveUsers, selfDeafened, silencedUsers),
    myVoicePerms,
    soundboardPlayingClipId,
    handleVoiceJoin,
    handleVoiceLeave,
    handleToggleMute,
    handleToggleDeafen,
    handleTriggerSoundboardClip,
    onVoiceState,
    onVoiceZoneState,
    onVoiceZoneCreated,
    onVoiceZoneDestroyed,
    onVoicePositionUpdated,
  };
}

/** Voice rides a WebRTC data channel. Checked before voice_join so a browser
 *  without it gets a sentence instead of a session that dies on a missing
 *  constructor. */
export function voiceTransportAvailable(): boolean {
  return typeof (globalThis as { RTCPeerConnection?: unknown }).RTCPeerConnection === "function";
}
