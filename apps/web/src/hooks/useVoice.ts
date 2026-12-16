import { useState, useEffect, useRef, useCallback } from "react";
import type { RefObject } from "react";
import { activeSession, activeHubSupports, getMyChannelPermissions, fetchSoundboardAudioBytes, markSoundboardPlayed, fetchDhKey, HubApiError } from "@platform";
import { raiseHand, lowerHand, grantTalk, listRaisedHands, listVoicePins, pinVoice, unpinVoice } from "../platform/commands/voice";
import type { MyChannelPermissions } from "@platform";
import { playSound, playVoiceTone, formatPubkey, createPositionCoalescer, isVoiceJoinNotGranted, type PositionCoalescer } from "@wavvon/core";
import { useBatchedAnnouncement, ROOM_MAP_ATTENUATION, heardSpeakers } from "@wavvon/ui";
import i18n from "@wavvon/i18n";
import type { Channel, VoiceParticipant, MeInfo, SoundboardClip } from "@shared/types";
import { getScoped, setScoped } from "../utils/accountScope";
import { loadPttConfig } from "../utils/pttConfig";
import { loadIdentity } from "../identity/store";
import { resolveDmSendAttribution } from "../platform/commands/dhKeys";
import { VoiceSession, type AudioProfileConfig } from "../platform/voice";
import { voiceErrorMessage, VoiceTransportError, VOICE_JOIN_TIMEOUT } from "../platform/voiceErrors";
import type { HubWebSocket } from "../platform/ws";
import {
  mintAllianceVoiceGrant,
  openAllianceVoiceVisit,
  OwnerHubUnsupportedError,
  type AllianceVoiceVisit,
} from "../platform/commands/allianceVoice";
import type { VoiceZone, VoiceZoneAttenuation } from "../platform/voice";

// The `voice_joined` reply to `voice_join`: the roster, our relay id and the
// token that binds our WebRTC session (voice-transport-v3.md).
interface VoiceJoinedMsg {
  channel_id: string;
  sender_id: number;
  participants: { sender_id: number; public_key: string }[];
  voice_token: string;
}

const VOICE_JOIN_TIMEOUT_MS = 10_000;
// Keys and key requests held while no session exists; a room's worth, and a
// bound so a socket that keeps sending them cannot grow it without end.
const MAX_EARLY_KEYS = 64;

// Tell the hub we are out of the room. The hub treats the WS message as the
// sole authority for roster membership -- a closed voice data channel only
// clears the audio handle -- so skipping this left the pubkey in the channel
// participant list until the whole WS dropped: a ghost member after leaving,
// and the same identity listed in two rooms at once across two clients.
// The socket is a parameter because the room is not always on our own hub:
// voice in an alliance channel lives on the *owning* hub, over a second,
// voice-only session, and leaving has to be told to the hub that has us in
// its roster.
function sendVoiceLeave(ws: HubWebSocket | null | undefined, channelId: string | null) {
  if (!channelId) return;
  try { ws?.leaveVoice(channelId); } catch { /* socket already gone */ }
}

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
  createVideoSession: (channelId: string) => void;
  disposeVideo: () => void;
  stopVideoSessionOnly: () => void;
  stopWhisperIfActive: () => void;
  /** Name the voice bar shows for a channel the local list does not hold —
   *  a voice move's destination, or a channel on an allied hub. */
  setVoiceChannelNameHint: (name: string | null) => void;
  clearVoiceChannelNameHint: () => void;
}

export interface UseVoiceParams {
  publicKey: string | null;
  publicKeyRef: RefObject<string | null>;
  meInfoRef: RefObject<MeInfo | null>;
  showHubError: (msg: string) => void;
  // The hubFetch("/channels") -> setChannels resync used when a spawner join
  // lands in a sibling room not yet in the local channel list.
  refetchChannels: () => void;
  extRef: RefObject<VoiceExtDeps>;
  /** Blocked people: you hear nothing from them. */
  silencedUsers: ReadonlySet<string>;
}

// Voice session lifecycle (join/leave/mute/deafen), the roster + zone WS
// handlers, push-to-talk, per-user gain, and the soundboard trigger. Camera
// video and whisper are separate hooks/app state, wired in via `extRef` —
// see the CRITICAL correctness constraint on handleVoiceJoin below.
export function useVoice({ publicKey, publicKeyRef, meInfoRef, showHubError, refetchChannels, extRef, silencedUsers }: UseVoiceParams) {
  const silencedRef = useRef(silencedUsers);
  silencedRef.current = silencedUsers;
  const [voiceChannelId, setVoiceChannelId] = useState<string | null>(null);
  // The hub carrying the call: the owning hub on an alliance visit.
  const [voiceHubUrl, setVoiceHubUrl] = useState<string | null>(null);
  const [selfMuted, setSelfMuted] = useState(false);
  const [selfDeafened, setSelfDeafened] = useState(false);
  const [micBelowGate, setMicBelowGate] = useState(false);
  const voiceSessionRef = useRef<VoiceSession | null>(null);
  // The hub answers a voice join with `voice_zone_state` before the session
  // exists; it waits here and the session takes it when created.
  const earlyZonesRef = useRef<{ channelId: string; zones: VoiceZone[] } | null>(null);
  // The same for the peers' keys and key requests: the hub asks the others
  // for their keys right after `voice_joined`, and a peer whose DH key for us
  // is cached answers before the session exists. Dropping that key left the
  // sender silent for the whole session (Wavvon-clients#771).
  const earlyKeysRef = useRef<Array<
    { kind: "key"; from: string; ciphertext: string; nonce: string } | { kind: "request"; pubkey: string }
  >>([]);
  useEffect(() => { voiceSessionRef.current?.setSilenced(silencedUsers); }, [silencedUsers]);
  // A join in flight, waiting for the main WS to reply with `voice_joined`
  // (resolved from onVoiceState below — see the CRITICAL note on
  // handleVoiceJoin for why this can't be a plain local variable).
  const pendingVoiceJoinRef = useRef<{ resolve: (m: VoiceJoinedMsg) => void; reject: (e: Error) => void } | null>(null);
  // A `voice_rtc_offer` in flight (voice-transport-v3.md), settled the same way.
  const pendingRtcAnswerRef = useRef<{ resolve: (sdp: string) => void; reject: (e: Error) => void } | null>(null);
  // The channel a join is under way for. Each `voice_join` makes the hub mint
  // a new single-use token and drop the previous one, so a second click while
  // the first join is still waiting cancels it: thirteen clicks after a slow
  // join meant thirteen refused sessions and no voice at all (#257).
  const joiningVoiceRef = useRef<string | null>(null);
  // The join in flight, so the next one waits for it (#773): two joins share
  // the single-slot pendingVoiceJoinRef/pendingRtcAnswerRef, and a queued
  // event move arrives right after voice_joined, mid-join.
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
    let cancelled = false;
    getMyChannelPermissions(voiceChannelId)
      .then((p) => { if (!cancelled) setMyVoicePerms(p); })
      .catch(() => { if (!cancelled) setMyVoicePerms(null); });
    return () => { cancelled = true; };
  }, [voiceChannelId]);

  // The socket the current room lives on: our own hub normally, the owning
  // hub's voice-only session while visiting an alliance channel. Every voice
  // message — join, leave, watch, key offers, speaking — must go to the hub
  // that has us in its roster, and for a visit that is not the active hub.
  const voiceVisitRef = useRef<AllianceVoiceVisit | null>(null);
  function voiceWs(): HubWebSocket | null | undefined {
    if (voiceVisitRef.current) return voiceVisitRef.current.ws;
    try { return activeSession().ws; } catch { return null; }
  }

  // Ends a visit, if one is open. Safe to call when there is none.
  function closeVoiceVisit() {
    voiceVisitRef.current?.close();
    voiceVisitRef.current = null;
  }

  // Tear the current room down before opening another. Without this, repeated
  // joins stack independent VoiceSessions (joining several rooms at once)
  // and only the last is tracked, so leaving leaves the earlier ones connected
  // as stale roster entries that block temp-channel cleanup. stop() sets
  // closed=true before closing the transport, so the old session's onClose
  // does not fire and cannot clobber the new session's state.
  function teardownCurrentVoice() {
    earlyKeysRef.current = [];
    if (voiceSessionRef.current) {
      extRef.current.stopVideoSessionOnly();
      voiceSessionRef.current.stop();
      voiceSessionRef.current = null;
      sendVoiceLeave(voiceWs(), voiceChannelIdRef.current);
    }
    closeVoiceVisit();
  }

  // Everything after `voice_join` is answered, and it is identical whether the
  // room is on our hub or on an allied one — a visitor is an ordinary pubkey
  // in the owner's maps, dialing the owner's relay with the owner's token.
  // `ws` is read at call time so a reconnect on our own hub still lands on the
  // live socket.
  async function startVoiceSession(
    targetChannelId: string,
    joined: VoiceJoinedMsg,
    ws: () => HubWebSocket | null | undefined,
  ) {
    const identity = await loadIdentity();
    if (!identity) throw new Error("No identity");
    const myPk = publicKeyRef.current ?? "";
    // The room's hub: the owning hub on a visit. One without WebRTC voice
    // predates voice transport v3 and speaks only WebTransport, which this
    // client no longer carries.
    const visit = voiceVisitRef.current;
    const rtcCapable = visit ? visit.capabilities.includes("voice.webrtc") : activeHubSupports("voice.webrtc");
    const hubUrl = visit?.hubUrl ?? activeSession().hub_url;
    if (!rtcCapable) throw new VoiceTransportError(hubUrl, "unsupported", "the hub does not offer voice.webrtc", 0);

    const session = new VoiceSession(
      {
        channelId: joined.channel_id,
        senderId: joined.sender_id,
        participants: joined.participants,
        token: joined.voice_token,
        hubUrl,
        rtcSignal: (token, sdp) => awaitRtcAnswer(ws(), token, sdp),
      },
      {
        // `channelId` is where the join actually landed — for a spawner
        // channel the hub creates a personal sibling room and the join
        // lands there instead, never in the spawner itself.
        onReady: (_senderId, _participants, channelId) => {
          setVoiceChannelId(channelId);
          setVoiceHubUrl(hubUrl);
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
          try { ws()?.watchVoice(channelId); } catch {}
          // Spin up the video session now (camera off) so it catches the
          // hub's video_participants roster pushed at voice-join.
          extRef.current.createVideoSession(channelId);
          if (channelId !== targetChannelId) {
            refetchChannels();
          }
        },
        onClose: () => {
          voiceSessionRef.current = null;
          extRef.current.disposeVideo();
          setVoiceChannelId(null);
          setVoiceHubUrl(null);
          setMaySpeak(true);
          setVoiceHands(null);
          setVoicePins(null);
          setMicBelowGate(false);
          extRef.current.clearVoiceChannelNameHint();
          setSelfMuted(false);
          setSelfDeafened(false);
          sendVoiceLeave(ws(), voiceChannelIdRef.current);
          closeVoiceVisit();
        },
        sendKeyOffer: (channelId, bundles) => {
          try { ws()?.sendVoiceKeyOffer(channelId, bundles); } catch {}
        },
        sendSpeaking: (channelId, speaking) => {
          try { ws()?.sendVoiceSpeaking(channelId, speaking); } catch {}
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
      },
      loadVoiceAudioProfile(),
      myPk,
      identity.seed_hex,
      // Against the hub the *room* is on, not the hub we are logged into.
      // A DH key is published per hub, and in an alliance room every other
      // participant is a member of the owning hub and a stranger to ours —
      // so looking them up here answered 404, which the voice key manager
      // reads as "skip this peer". The visitor could then neither wrap its
      // key for them nor unwrap theirs, so every datagram was discarded at
      // the key lookup: roster, transport and relay all correct, and silence.
      (pk: string) => fetchDhKey(pk, voiceVisitRef.current?.hubUrl),
      // Same identity-resolution rule as the DM path (commands/dms.ts):
      // the wrap/unwrap scalar must be the one behind the DH key published
      // under our roster pubkey — on a paired device that's the unwrapped
      // canonical scalar, NOT this device's seed-derived key.
      resolveDmSendAttribution(identity).dhPriv,
    );
    // Expose the session BEFORE start(): voice_key_received / roster updates
    // for us arrive over the WS while start() is still connecting
    // the data channel, and the handlers deliver them via this ref —
    // set-after-start silently dropped every early key.
    voiceSessionRef.current = session;
    session.setSilenced(silencedRef.current);
    const early = earlyZonesRef.current;
    earlyZonesRef.current = null;
    if (early?.channelId === joined.channel_id) session.handleZoneState(early.channelId, early.zones);
    // A key meant for another room fails to unwrap (the channel is bound into
    // the wrap), so handing over everything that waited is safe.
    const earlyKeys = earlyKeysRef.current;
    earlyKeysRef.current = [];
    for (const k of earlyKeys) {
      if (k.kind === "key") session.handleKeyReceived(k.from, k.ciphertext, k.nonce);
      else session.handleKeyRequest(k.pubkey);
    }
    try {
      await session.start();
    } catch (e) {
      voiceSessionRef.current = null;
      throw e;
    }
  }

  // Sends `voice_rtc_offer` and waits for the hub's answer, or its refusal
  // (an `error` with that context), both settled by onVoiceState.
  function awaitRtcAnswer(ws: HubWebSocket | null | undefined, token: string, sdp: string) {
    return new Promise<string>((resolve, reject) => {
      pendingRtcAnswerRef.current = { resolve, reject };
      try {
        if (!ws) throw new Error("hub socket closed");
        ws.sendVoiceRtcOffer(token, sdp);
      } catch (e) {
        pendingRtcAnswerRef.current = null;
        reject(e as Error);
        return;
      }
      setTimeout(() => {
        if (pendingRtcAnswerRef.current) {
          pendingRtcAnswerRef.current = null;
          reject(new Error("no voice_rtc_answer"));
        }
      }, VOICE_JOIN_TIMEOUT_MS);
    });
  }

  // Sends `voice_join` on `ws` and waits for the hub's `voice_joined` reply,
  // which onVoiceState settles (see the CRITICAL note on handleVoiceJoin for
  // why the promise lives in a ref).
  function awaitVoiceJoined(ws: HubWebSocket | null | undefined, targetChannelId: string) {
    return new Promise<VoiceJoinedMsg>((resolve, reject) => {
      pendingVoiceJoinRef.current = { resolve, reject };
      try {
        ws?.joinVoice(targetChannelId);
      } catch (e) {
        pendingVoiceJoinRef.current = null;
        reject(e as Error);
        return;
      }
      setTimeout(() => {
        if (pendingVoiceJoinRef.current) {
          pendingVoiceJoinRef.current = null;
          reject(new Error(VOICE_JOIN_TIMEOUT));
        }
      }, VOICE_JOIN_TIMEOUT_MS);
    });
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
    teardownCurrentVoice();
    try {
      // voice-transport-v2.md "Join flow": voice_join travels over the main
      // WS; the voice_joined reply carries the token for voice_rtc_offer.
      const joined = await awaitVoiceJoined(activeSession().ws, targetChannelId);
      await startVoiceSession(targetChannelId, joined, () => {
        try { return activeSession().ws; } catch { return null; }
      });
    } catch (e) {
      showHubError(voiceErrorMessage(e));
    } finally {
      if (joiningVoiceRef.current === targetChannelId) joiningVoiceRef.current = null;
    }
  }

  // Voice in a channel another hub shares with an alliance (alliances.md).
  // Our hub signs a grant, the owning hub redeems it into a voice-only
  // session, and from `voice_join` onward this is the ordinary flow against a
  // different socket.
  //
  // `confirmJoin` is asked before anything is minted: the visitor's IP reaches
  // the owning hub, so the hub being dialed is named to the user first. It
  // returns false to abort.
  async function handleAllianceVoiceJoin(
    allianceId: string,
    channelId: string,
    confirmJoin: (ownerHubUrl: string, channelName: string) => boolean | Promise<boolean>,
  ) {
    if (voiceChannelIdRef.current === channelId) return;
    if (!voiceTransportAvailable()) { showHubError(i18n.t("voice.error.unsupported_browser")); return; }
    try {
      const minted = await mintAllianceVoiceGrant(allianceId, channelId);
      if (!(await confirmJoin(minted.owner_hub_url, minted.channel_name))) return;

      // The channel belongs to the other hub, so the local list cannot name
      // it and the voice bar would read a bare "#" for the whole session.
      // The grant carries the name — the same one the prompt above showed.
      extRef.current.setVoiceChannelNameHint(minted.channel_name);

      // Only now: the old room goes down before the new one comes up, because
      // the hub enforces one session per identity *per hub* and would happily
      // leave us live in both.
      teardownCurrentVoice();

      const visit = await openAllianceVoiceVisit(minted, {
        // A visitor socket carries voice and nothing else — the owning hub's
        // allowlist drops the rest, and we have no membership there to render.
        onVoiceState,
        onVoiceKeyReceived,
        onVoiceKeyRequest,
      });
      voiceVisitRef.current = visit;

      const joined = await awaitVoiceJoined(visit.ws, channelId);
      await startVoiceSession(channelId, joined, () => voiceVisitRef.current?.ws ?? null);
    } catch (e) {
      closeVoiceVisit();
      if (e instanceof OwnerHubUnsupportedError) {
        showHubError(i18n.t("voice.error.alliance_unsupported"));
        return;
      }
      if (isVoiceJoinNotGranted(e)) {
        showHubError(i18n.t("voice.error.alliance_not_granted"));
        return;
      }
      showHubError(voiceErrorMessage(e));
    }
  }

  function handleVoiceLeave() {
    if (voiceChannelId && voiceSoundsOn()) { try { playVoiceTone("down"); } catch { /* audio not ready */ } }
    const channelId = voiceChannelId;
    // Camera + whisper are scoped to the voice session — tear them down too.
    extRef.current.disposeVideo();
    extRef.current.stopWhisperIfActive();
    voiceSessionRef.current?.stop();
    voiceSessionRef.current = null;
    earlyKeysRef.current = [];
    setVoiceChannelId(null);
    setVoiceHubUrl(null);
    setMaySpeak(true);
    setVoiceHands(null);
    setVoicePins(null);
    setMicBelowGate(false);
    extRef.current.clearVoiceChannelNameHint();
    setSelfMuted(false);
    setSelfDeafened(false);
    sendVoiceLeave(voiceWs(), channelId);
    closeVoiceVisit();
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
    // An alliance visit talks to a hub whose capabilities we have not read.
    if (!voiceChannelId || voiceVisitRef.current || !activeHubSupports("voice.mute.state")) return;
    try { voiceWs()?.sendVoiceSelfState(voiceChannelId, !pttConfig.enabled && selfMuted, selfDeafened); } catch { /* ws not ready */ }
  }, [voiceChannelId, selfMuted, selfDeafened, pttConfig.enabled]);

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

  // WS arms — plugged into App's handler registry after its own hub-id filter.
  function onVoiceState(raw: unknown) {
    // voice_join's reply (voice-transport-v2.md "Join flow") — settle
    // handleVoiceJoin's pending promise before the generic handling below.
    const joinReply = raw as { type?: string };
    if (joinReply.type === "voice_joined" && pendingVoiceJoinRef.current) {
      pendingVoiceJoinRef.current.resolve(raw as VoiceJoinedMsg);
      pendingVoiceJoinRef.current = null;
    }
    const rtcReply = raw as { type?: string; sdp?: string; message?: string };
    if (rtcReply.type === "voice_rtc_answer" && pendingRtcAnswerRef.current) {
      pendingRtcAnswerRef.current.resolve(rtcReply.sdp ?? "");
      pendingRtcAnswerRef.current = null;
    } else if (rtcReply.type === "error" && pendingRtcAnswerRef.current) {
      pendingRtcAnswerRef.current.reject(new Error(rtcReply.message ?? "voice_rtc_offer refused"));
      pendingRtcAnswerRef.current = null;
    }

    const m = raw as { type?: string; channel_id?: string; participants?: VoiceParticipant[]; participant?: VoiceParticipant; public_key?: string; speaking?: boolean; may_speak?: boolean; public_keys?: string[]; muted?: boolean; deafened?: boolean };
    if (!m.channel_id) return;
    const channelId = m.channel_id;

    if (m.type === "voice_joined") {
      // An older hub never sends may_speak; a missing field is not "muted".
      setMaySpeak(m.may_speak !== false);
      setVoiceHands(null);
      // Hands raised before we arrived: the push only covers what changes.
      if (activeHubSupports("voice.hands")) {
        listRaisedHands(channelId)
          .then((keys) => setVoiceHands((prev) => prev?.channelId === channelId ? prev : { channelId, keys }))
          .catch(() => { /* the next voice_hands corrects it */ });
      }
      setVoicePins(null);
      if (activeHubSupports("voice.pins")) {
        listVoicePins(channelId)
          .then((r) => {
            setVoicePins((prev) => prev?.channelId === channelId ? prev : { channelId, keys: r.public_keys });
            setCanPinIn(r.can_pin ? channelId : null);
          })
          .catch(() => { /* the next voice_pins corrects the stage; no pin button meanwhile */ });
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

    if (m.type === "voice_roster_update" && m.participants) {
      const rosterParticipants = m.participants as unknown as Array<{ sender_id: number; public_key: string }>;
      voiceSessionRef.current?.handleRosterUpdate(rosterParticipants);
    }

    if (m.type === "voice_participant_left") {
      if (!m.public_key) return;
      const leftKey = m.public_key;
      if (channelId === voiceChannelIdRef.current) {
        voiceSessionRef.current?.handleParticipantLeft(leftKey);
        if (leftKey !== publicKeyRef.current) {
          const left = voicePartByChannelRef.current[channelId]?.find((p) => p.public_key === leftKey);
          announceVoice(i18n.t("voice.announce.left", { name: left?.display_name || formatPubkey(leftKey) }));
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
      if (channelId === voiceChannelIdRef.current && joined.public_key !== publicKeyRef.current) {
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
        return { ...prev, [channelId]: list.map((p) => (p.public_key === pk ? { ...p, muted, deafened } : p)) };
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
      setVoicePartByChannel((prev) => ({ ...prev, [channelId]: m.participants! }));
    }
  }

  function onVoiceZoneState(raw: unknown) {
    const m = raw as { channel_id?: string; zones?: VoiceZone[] };
    if (!m.channel_id || !m.zones) return;
    if (voiceSessionRef.current) voiceSessionRef.current.handleZoneState(m.channel_id, m.zones);
    else earlyZonesRef.current = { channelId: m.channel_id, zones: m.zones };
    // Only sent on our own voice join, so it is the room we are in.
    const z = m.zones[0];
    const me = publicKeyRef.current;
    confirmedSelfRef.current = z && me && z.positions[me] ? { [z.zone_id]: z.positions[me] } : {};
    setRoomZone(z ? { zoneId: z.zone_id, positions: { ...z.positions } } : null);
  }

  function onVoiceZoneCreated(raw: unknown) {
    const m = raw as { zone_id?: string; name?: string; coordinate_system?: string; attenuation?: VoiceZoneAttenuation };
    if (!m.zone_id || !m.name || !m.coordinate_system || !m.attenuation) return;
    voiceSessionRef.current?.handleZoneCreated({
      zone_id: m.zone_id,
      name: m.name,
      coordinate_system: m.coordinate_system,
      attenuation: m.attenuation,
    });
    const zoneId = m.zone_id;
    setRoomZone((cur) => cur ?? { zoneId, positions: {} });
  }

  function onVoiceZoneDestroyed(raw: unknown) {
    const m = raw as { zone_id?: string };
    if (!m.zone_id) return;
    voiceSessionRef.current?.handleZoneDestroyed(m.zone_id);
    setRoomZone((cur) => (cur?.zoneId === m.zone_id ? null : cur));
  }

  // The hub names the member `pubkey` here (WsServerMessage::VoicePositionUpdated);
  // reading `public_key` meant no position from anyone ever reached the mix.
  function onVoicePositionUpdated(raw: unknown) {
    const m = raw as { zone_id?: string; pubkey?: string; position?: number[] };
    if (!m.zone_id || !m.pubkey || !m.position) return;
    const { zone_id: zoneId, pubkey, position } = m;
    if (pubkey === publicKeyRef.current) confirmedSelfRef.current[zoneId] = position;
    voiceSessionRef.current?.handlePositionUpdated(zoneId, pubkey, position);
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
    voiceWs()?.send({
      type: "voice_zone_create",
      zone_id: crypto.randomUUID(),
      name: "room",
      coordinate_system: "2d",
      attenuation: ROOM_MAP_ATTENUATION,
      auth_mode: "any_channel_member",
    });
  }

  function disableRoomMap() {
    if (roomZone) voiceWs()?.send({ type: "voice_zone_destroy", zone_id: roomZone.zoneId });
  }

  // One coalescer for the map and for a mini-app: the hub drops updates closer
  // than 30 ms, so clicks and arrow keys must not outrun it either.
  const sendPositionRef = useRef<(zoneId: string, position: number[]) => void>(() => {});
  sendPositionRef.current = (zoneId, position) => {
    voiceWs()?.send({ type: "voice_position_update", zone_id: zoneId, position });
  };
  const positionCoalescerRef = useRef<PositionCoalescer | null>(null);
  positionCoalescerRef.current ??= createPositionCoalescer((z, p) => sendPositionRef.current(z, p));
  useEffect(() => () => positionCoalescerRef.current?.cancel(), []);

  function moveInRoom(position: number[], zoneId?: string) {
    const me = publicKeyRef.current;
    const zone = roomZone && (zoneId === undefined || zoneId === roomZone.zoneId) ? roomZone : null;
    if (!zone || !me) return;
    positionCoalescerRef.current?.push(zone.zoneId, position);
    voiceSessionRef.current?.setMyPosition(zone.zoneId, position);
    setRoomZone((cur) => (cur?.zoneId === zone.zoneId ? { ...cur, positions: { ...cur.positions, [me]: position } } : cur));
  }

  function moveInRoomForApp(appTitle: string, zoneId: string, position: number[]) {
    setRoomMover(appTitle);
    moveInRoom(position, zoneId);
  }

  // voice-transport-v2.md "E2E key distribution" — a peer's offer for us.
  function onVoiceKeyReceived(raw: unknown) {
    const m = raw as { from_pubkey?: string; ciphertext_hex?: string; nonce_hex?: string };
    if (!m.from_pubkey || !m.ciphertext_hex || !m.nonce_hex) return;
    const session = voiceSessionRef.current;
    if (session) session.handleKeyReceived(m.from_pubkey, m.ciphertext_hex, m.nonce_hex);
    else holdEarlyKey({ kind: "key", from: m.from_pubkey, ciphertext: m.ciphertext_hex, nonce: m.nonce_hex });
  }

  function holdEarlyKey(entry: (typeof earlyKeysRef.current)[number]) {
    const held = earlyKeysRef.current;
    held.push(entry);
    if (held.length > MAX_EARLY_KEYS) held.splice(0, held.length - MAX_EARLY_KEYS);
  }

  // A newcomer needs our current key — reply with a one-bundle offer.
  function onVoiceKeyRequest(raw: unknown) {
    const m = raw as { new_pubkey?: string };
    if (!m.new_pubkey) return;
    const session = voiceSessionRef.current;
    if (session) session.handleKeyRequest(m.new_pubkey);
    else holdEarlyKey({ kind: "request", pubkey: m.new_pubkey });
  }

  // Errors surface as a toast and change nothing locally: the hub's next
  // voice_hands is the truth either way.
  function floorCall(call: Promise<void>) {
    call.catch((e) => showHubError(e instanceof HubApiError ? e.message : String(e)));
  }
  const floor = voiceChannelId ? {
    maySpeak,
    hands: voiceHands?.channelId === voiceChannelId ? voiceHands.keys : [],
    onRaise: () => floorCall(raiseHand(voiceChannelId)),
    onLower: () => { if (publicKeyRef.current) floorCall(lowerHand(voiceChannelId, publicKeyRef.current)); },
    onGrant: (pk: string) => floorCall(grantTalk(voiceChannelId, pk)),
    onDismiss: (pk: string) => floorCall(lowerHand(voiceChannelId, pk)),
  } : null;
  const stagePins = voiceChannelId ? {
    pins: voicePins?.channelId === voiceChannelId ? voicePins.keys : [],
    canPin: canPinIn === voiceChannelId,
    onPin: (pk: string) => floorCall(pinVoice(voiceChannelId, pk)),
    onUnpin: (pk: string) => floorCall(unpinVoice(voiceChannelId, pk)),
  } : null;

  return {
    voiceChannelId,
    voiceHubUrl,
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
    voicePartByChannel,
    setVoicePartByChannel,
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
    handleAllianceVoiceJoin,
    handleVoiceLeave,
    handleToggleMute,
    handleToggleDeafen,
    handleTriggerSoundboardClip,
    onVoiceState,
    onVoiceZoneState,
    onVoiceZoneCreated,
    onVoiceZoneDestroyed,
    onVoicePositionUpdated,
    onVoiceKeyReceived,
    onVoiceKeyRequest,
  };
}

/** Voice rides a WebRTC data channel. Checked before voice_join so a browser
 *  without it gets a sentence instead of a session that dies on a missing
 *  constructor. */
export function voiceTransportAvailable(): boolean {
  return typeof (globalThis as { RTCPeerConnection?: unknown }).RTCPeerConnection === "function";
}
