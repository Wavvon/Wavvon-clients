import { voicePacketOpen } from '@wavvon/core';
import { getScoped, setScoped } from '../utils/accountScope';
import { VoiceKeyManager, type VoiceKeyBundle } from './voiceKeys';
import { parseDownlinkDatagram, peekSealedKeyId, ReplayGuard } from './voiceDatagram';
import { nextPlayoutStart } from './voicePlayout';
import { lossPercent, trackPacket, type LossTracker } from './connectionStats';
import { CAPTURE_SAMPLE_RATE, captureMic } from './micCapture';
import { resolveOpusConfig } from './opusConfig';
import { effectiveVad } from './speakingDetector';
import { INITIAL_CAPTURE_STATS, type CaptureStats } from './captureFraming';
import { downmixChannels } from './soundboardMix';
import captureWorkletUrl from './captureWorklet?worker&url';
import type { FromWorker, ToWorker } from './voiceEncodeWorker';
import { VoiceTransportError } from './voiceErrors';
import { channelOpen, createRtcPeer, negotiateRtc, type RtcSignal } from './voiceRtc';

export { mixClipIntoFrame, downmixChannels, type ActiveClip } from './soundboardMix';

export interface VoiceZoneAttenuation {
  model: 'linear' | 'inverse_square' | 'step' | 'exponential';
  max_radius: number;
  ref_dist: number;
  rolloff: number;
}

export interface VoiceZone {
  zone_id: string;
  name: string;
  coordinate_system: string;
  attenuation: VoiceZoneAttenuation;
  positions: Record<string, number[]>;
}

export function computeAttenuation(dist: number, cfg: VoiceZoneAttenuation): number {
  if (dist >= cfg.max_radius) return 0;
  const t = dist / cfg.max_radius;
  switch (cfg.model) {
    case 'linear':
      return 1 - t;
    case 'inverse_square': {
      const d = Math.max(dist, cfg.ref_dist);
      return Math.min(1, (cfg.ref_dist / d) ** 2);
    }
    // Full volume inside ref_dist, then a linear fade to max_radius
    // (proximity-voice.md), the same curve as the desktop's.
    case 'step':
      return dist <= cfg.ref_dist ? 1 : 1 - (dist - cfg.ref_dist) / Math.max(cfg.max_radius - cfg.ref_dist, 0.001);
    case 'exponential':
      return Math.exp(-cfg.rolloff * t);
    default:
      return 1;
  }
}

export interface VoiceSessionHandlers {
  /** `channelId` is the room the join actually landed in — for a spawner
   *  join this is the newly-spawned sibling room, not the channel id the
   *  caller passed to the constructor. */
  onReady: (senderId: number, participants: unknown[], channelId: string) => void;
  onClose: () => void;
  /** Send a `voice_key_offer` over the MAIN hub WS (voice-transport-v2.md
   *  "E2E key distribution") — the voice data channel has no signaling
   *  channel of its own, only datagrams. */
  sendKeyOffer: (channelId: string, bundles: VoiceKeyBundle[]) => void;
  /** Called only when speech starts or stops, never per frame. */
  sendSpeaking: (channelId: string, speaking: boolean) => void;
  /** Called only when the mic-below-threshold warning turns on or off. */
  onGateWarning?: (warning: boolean) => void;
}

/** What `voice_join` gets back from the hub (the `voice_joined` reply) —
 *  everything the session needs to open its WebRTC data channel and
 *  seed the initial key exchange, gathered by the caller (useVoice) before
 *  constructing a session. */
export interface VoiceJoinInfo {
  channelId: string;
  senderId: number;
  participants: { sender_id: number; public_key: string }[];
  token: string;
  /** The room's hub, named in a transport failure. */
  hubUrl: string;
  /** Sends `voice_rtc_offer` and resolves with the hub's answer
   *  (voice-transport-v3.md). */
  rtcSignal: RtcSignal;
}

export interface AudioProfileConfig {
  profile: 'standard' | 'music' | 'custom';
  customBitrate?: number | null;
  customApp?: 'voip' | 'audio' | 'lowdelay';
  customNoiseSuppress?: boolean;
  customVad?: boolean;
  /** Sensitivity under every gating profile; customVadThreshold overrides it
   *  inside custom only. Without this the engine could not see a threshold
   *  set outside the custom panel — see effectiveVad. */
  vadThreshold?: number;
  customVadThreshold?: number;
  customChannels?: 1 | 2;
  customFrameMs?: 20 | 40 | 60;
  customComplexity?: number;
}

const GAINS_STORAGE_KEY = 'wavvon.voice_gains';

/** One AudioContext and one capture node for the page's lifetime, shared by
 *  every voice session. Chromium keeps a closed AudioContext that ever had an
 *  AudioWorkletNode alive until the page goes away, even once its processor
 *  has finished and the node is disconnected, so a context per join grew by
 *  one with every join (clients#338, after #236). Suspended between sessions
 *  so an idle page runs no audio thread. */
let sharedCapture: Promise<{ ctx: AudioContext; capture: AudioWorkletNode }> | null = null;
let activeCaptureSessions = 0;
let nextCaptureId = 1;

function sharedCaptureAudio(): Promise<{ ctx: AudioContext; capture: AudioWorkletNode }> {
  sharedCapture ??= (async () => {
    const ctx = new AudioContext({ sampleRate: CAPTURE_SAMPLE_RATE });
    await ctx.audioWorklet.addModule(captureWorkletUrl);
    const capture = new AudioWorkletNode(ctx, 'wavvon-capture');
    // Pulled only while connected downstream; the node writes no output.
    capture.connect(ctx.destination);
    return { ctx, capture };
  })().catch((e) => {
    sharedCapture = null;
    throw e;
  });
  return sharedCapture;
}

export class VoiceSession {
  private audioCtx: AudioContext | null = null;
  /** Where playback goes: the context's own output, or, where only a media
   *  element can choose a device (Firefox), a stream into a hidden <audio>. */
  private playbackOut: AudioNode | null = null;
  private playbackElement: HTMLAudioElement | null = null;
  private mediaStream: MediaStream | null = null;
  private captureNode: AudioWorkletNode | null = null;
  private captureSource: MediaStreamAudioSourceNode | null = null;
  /** This session's claim on the shared capture node's output port. */
  private captureId = 0;
  /** Owns the voice data channel, Opus encode, seal, the speaking detector
   *  and soundboard mixing — everything between capture and the wire. Nothing
   *  on the main thread sits in the send path; inbound datagrams are handed
   *  back here for the (unchanged) receive side. */
  private encodeWorker: Worker | null = null;
  /** One Opus decoder per sender: decoder state is per stream. */
  private decoders = new Map<number, AudioDecoder>();
  private captureStats: CaptureStats = INITIAL_CAPTURE_STATS;
  private muted = false;
  private deafened = false;
  private closed = false;
  private rtcPc: RTCPeerConnection | null = null;
  /** The voice channel when the browser would not transfer it to the worker:
   *  then it is driven from this thread instead. */
  private rtcRelay: RTCDataChannel | null = null;
  private gainNodes: Map<number, GainNode> = new Map();
  private senderIdToPubkey: Map<number, string> = new Map();
  /** Per-sender playout clock: when that sender's last scheduled
   *  frame ends. Cleared when they leave, so a rejoin does not
   *  inherit a stale future timestamp and start out silent. */
  private playoutEnd: Map<number, number> = new Map();
  /** Per-sender inbound loss trackers, keyed by sender id. Fed from the
   *  cleartext `ctr` in each packet header, so gaps are visible without
   *  decrypting anything. */
  private lossBySender: Map<number, LossTracker> = new Map();
  private savedGains: Record<string, number>;
  /** People you blocked: their audio plays at zero, whatever
   *  volume you set for them. */
  private silenced: ReadonlySet<string> = new Set();
  private zones: Map<string, VoiceZone> = new Map();
  private myPubkey: string;
  private activeClipId: string | null = null;
  private channelId: string;
  private keys: VoiceKeyManager;
  private replayGuard = new ReplayGuard();

  constructor(
    private join: VoiceJoinInfo,
    private handlers: VoiceSessionHandlers,
    private audioConfig?: AudioProfileConfig,
    myPubkey?: string,
    ownSeedHex?: string,
    private fetchDhKey: (pubkey: string) => Promise<string | null> = async () => null,
    // See VoiceKeyManager: resolveDmSendAttribution(identity).dhPriv — the
    // canonical DH scalar on a paired device, seed-derived otherwise.
    ownDhPriv?: Uint8Array,
  ) {
    this.myPubkey = myPubkey ?? "";
    this.channelId = join.channelId;
    this.keys = new VoiceKeyManager(join.channelId, ownSeedHex ?? "", this.fetchDhKey, ownDhPriv);
    this.handleRosterUpdate(join.participants);
    try {
      this.savedGains = JSON.parse(getScoped(GAINS_STORAGE_KEY) || '{}') as Record<string, number>;
    } catch {
      this.savedGains = {};
    }
  }

  async start(): Promise<void> {
    const opus = resolveOpusConfig(this.audioConfig);

    // Honors the user's chosen input device (Settings → Voice), if any, and
    // states the processing constraints rather than inheriting whatever this
    // browser defaults to — see micCapture.ts.
    this.mediaStream = await captureMic();

    const { ctx: audioCtx, capture } = await sharedCaptureAudio();
    // Left while the context was being made: nothing to attach to.
    if (this.closed) {
      for (const track of this.mediaStream?.getTracks() ?? []) track.stop();
      this.mediaStream = null;
      return;
    }
    activeCaptureSessions++;
    this.audioCtx = audioCtx;
    this.captureNode = capture;
    this.captureId = nextCaptureId++;
    if (audioCtx.state === 'suspended') await audioCtx.resume();
    this.playbackOut = audioCtx.destination;
    await this.routePlayback(audioCtx);
    this.captureSource = audioCtx.createMediaStreamSource(this.mediaStream);
    this.captureSource.connect(capture);

    const started = performance.now();
    const { pc, channel } = createRtcPeer();
    this.rtcPc = pc;
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' && !this.closed) this.handlers.onClose();
    };
    // No await between creating the channel and handing it to the worker.
    const workerReady = this.startEncodeWorker(opus, channel);
    workerReady.catch(() => { /* reported through the race below */ });
    try {
      await negotiateRtc(pc, this.join.token, this.join.rtcSignal);
      if (this.rtcRelay) await channelOpen(this.rtcRelay);
      await Promise.race([
        workerReady,
        new Promise((_, reject) => setTimeout(() => reject(new Error('voice data channel did not open')), 10_000)),
      ]);
    } catch (e) {
      if (e instanceof VoiceTransportError) throw e;
      throw new VoiceTransportError(this.join.hubUrl, 'Error', (e as Error).message ?? String(e), Math.round(performance.now() - started));
    }

    // Seal outgoing frames with our own key from the moment capture starts —
    // no need to wait on the (async, network-bound) key offer below, since
    // sealing only needs the locally-generated key.
    const others = this.join.participants
      .filter((p) => p.public_key !== this.myPubkey)
      .map((p) => p.public_key);
    void this.offerKeyTo(others);

    this.handlers.onReady(this.join.senderId, this.join.participants, this.join.channelId);
  }

  private onDatagram(data: Uint8Array): void {
    if (this.deafened || !this.audioCtx) return;

    const frame = parseDownlinkDatagram(data);
    if (!frame) return;
    const senderPubkey = this.senderIdToPubkey.get(frame.senderId);
    if (!senderPubkey) return;

    let opened: { ctr: bigint; ts: number; opus: Uint8Array };
    try {
      const keyId = peekSealedKeyId(frame.sealed);
      const remoteKey = this.keys.lookupKey(senderPubkey, keyId);
      if (!remoteKey) return; // unknown (sender, key_id) — drop silently
      opened = voicePacketOpen(remoteKey.key, remoteKey.salt, frame.sealed);
      if (!this.replayGuard.accept(frame.senderId, keyId, opened.ctr)) return;
    } catch {
      return;
    }

    this.lossBySender.set(
      frame.senderId,
      trackPacket(this.lossBySender.get(frame.senderId), opened.ctr),
    );

    try {
      this.decoderFor(frame.senderId).decode(new EncodedAudioChunk({
        type: 'key',
        timestamp: Math.round((opened.ts * 1_000_000) / 48000),
        data: opened.opus as Uint8Array<ArrayBuffer>,
      }));
    } catch { /* closed by an error; the next packet gets a fresh one */ }
  }

  private decoderFor(senderId: number): AudioDecoder {
    const existing = this.decoders.get(senderId);
    if (existing && existing.state !== 'closed') return existing;
    const decoder = new AudioDecoder({
      output: (data) => {
        const pcm = new Float32Array(data.numberOfFrames);
        data.copyTo(pcm, { planeIndex: 0, format: 'f32-planar' });
        data.close();
        this.playPcm(pcm, senderId);
      },
      // A corrupt packet closes the decoder; dropping it here lets the next
      // packet from this sender start over.
      error: () => { this.decoders.delete(senderId); },
    });
    decoder.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: 1 });
    this.decoders.set(senderId, decoder);
    return decoder;
  }

  private closeDecoder(senderId: number): void {
    const decoder = this.decoders.get(senderId);
    if (decoder && decoder.state !== 'closed') decoder.close();
    this.decoders.delete(senderId);
  }

  /** Wraps our current own key for each target and sends it as one
   *  `voice_key_offer` — used at join (all other participants), on a
   *  `voice_key_request` for a single newcomer, and after a leave-triggered
   *  rotation. Best-effort: a target whose DH key can't be resolved is
   *  silently skipped by the key manager. */
  private async offerKeyTo(targets: string[]): Promise<void> {
    if (targets.length === 0) return;
    try {
      const bundles = await this.keys.buildOffer(targets);
      if (bundles.length > 0) this.handlers.sendKeyOffer(this.channelId, bundles);
    } catch { /* best-effort */ }
  }

  /** `voice_key_received` (main WS) — store the sender's key. */
  handleKeyReceived(fromPubkey: string, ciphertextHex: string, nonceHex: string): void {
    void this.keys.receiveKey(fromPubkey, ciphertextHex, nonceHex);
  }

  /** `voice_key_request` (main WS) — a newcomer needs our current key. */
  handleKeyRequest(newPubkey: string): void {
    void this.offerKeyTo([newPubkey]);
  }

  /** `voice_participant_left` (main WS) — rotate and re-offer to whoever
   *  remains (read off our own roster map, minus the departed member and
   *  ourselves), so the departed member's cached key goes stale. */
  handleParticipantLeft(leftPubkey: string): void {
    const remaining = [...new Set(this.senderIdToPubkey.values())]
      .filter((pk) => pk !== leftPubkey && pk !== this.myPubkey);
    void this.rotateAndReoffer(remaining);
  }

  private async rotateAndReoffer(remainingPubkeys: string[]): Promise<void> {
    try {
      const bundles = await this.keys.rotate(remainingPubkeys);
      if (bundles.length > 0) this.handlers.sendKeyOffer(this.channelId, bundles);
    } catch { /* best-effort */ } finally {
      this.postToWorker({ type: 'key', key: this.workerKey() });
    }
  }

  /** Opens the transport inside the worker and resolves once it is ready,
   *  then connects the capture worklet straight to the worker's port so frames
   *  never pass through this thread. The worklet gets its port only now: audio
   *  captured before the session exists has nowhere to go and would arrive as
   *  one stale burst. */
  private startEncodeWorker(
    opus: ReturnType<typeof resolveOpusConfig>,
    rtcChannel: RTCDataChannel,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./voiceEncodeWorker.ts', import.meta.url), { type: 'module' });
      this.encodeWorker = worker;
      let ready = false;
      worker.onmessage = (e: MessageEvent<FromWorker>) => {
        const msg = e.data;
        switch (msg.type) {
          case 'ready':
            ready = true;
            this.captureNode!.port.postMessage({ pcmPort: port1, id: this.captureId }, [port1]);
            resolve();
            break;
          case 'failed':
            if (!ready) reject(new VoiceTransportError(this.join.hubUrl, msg.name, msg.message, msg.elapsedMs));
            break;
          case 'closed':
            if (!ready) reject(new VoiceTransportError(this.join.hubUrl, 'closed', '', 0));
            else if (!this.closed) this.handlers.onClose();
            break;
          case 'datagram':
            this.onDatagram(msg.data);
            break;
          case 'packet':
            if (this.rtcRelay?.readyState === 'open') this.rtcRelay.send(msg.data as Uint8Array<ArrayBuffer>);
            break;
          case 'speaking':
            this.handlers.sendSpeaking(this.channelId, msg.speaking);
            break;
          case 'gate':
            this.handlers.onGateWarning?.(msg.warning);
            break;
          case 'clipDone':
            this.activeClipId = null;
            break;
          case 'stats':
            this.captureStats = msg.stats;
            break;
        }
      };
      worker.onerror = () => { if (!ready) reject(new Error('Voice worker failed to start')); };
      const { port1, port2 } = new MessageChannel();
      const init: ToWorker = {
        type: 'init',
        opusApp: opus.app,
        channels: opus.channels,
        vad: effectiveVad(this.audioConfig),
        muted: this.muted,
        key: this.workerKey(),
        pcmPort: port2,
      };
      try {
        worker.postMessage({ ...init, rtcChannel }, [port2, rtcChannel as unknown as Transferable]);
      } catch {
        // Not transferable here (DataCloneError): drive it from this thread.
        this.rtcRelay = rtcChannel;
        rtcChannel.onmessage = (ev: MessageEvent<ArrayBuffer>) => this.onDatagram(new Uint8Array(ev.data));
        rtcChannel.onclose = () => { if (!this.closed) this.handlers.onClose(); };
        worker.postMessage(init, [port2]);
      }
    });
  }

  private workerKey() {
    const { key, salt, keyId } = this.keys.ownKey();
    return { key, salt, keyId };
  }

  private postToWorker(msg: ToWorker): void {
    this.encodeWorker?.postMessage(msg);
  }

  /** Capture-to-send health, refreshed about once a second: frames the encoder
   *  saw, frames lost on the way (gaps in the capture timeline) and frames
   *  that waited longer than 40 ms. Growth in `late` or `dropped` means the
   *  send path is falling behind. */
  getCaptureStats(): CaptureStats {
    return this.captureStats;
  }

  /** Sends playback to the chosen output device. The context routes itself
   *  where it can (Chrome, Edge), which adds nothing to the path; elsewhere a
   *  chosen device sends it through a media element, which can (Firefox). */
  private async routePlayback(ctx: AudioContext): Promise<void> {
    let outputId: string | null = null;
    try { outputId = localStorage.getItem("wavvon.audioOutputDevice"); } catch { /* storage blocked */ }
    if (!outputId) return;
    const sinkCtx = ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
    if (typeof sinkCtx.setSinkId === "function") {
      await sinkCtx.setSinkId(outputId).catch(() => { /* device gone: default output */ });
      return;
    }
    const el = new Audio() as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
    if (typeof el.setSinkId !== "function") return;
    try {
      await el.setSinkId(outputId);
    } catch {
      return; // device gone: default output
    }
    const dest = ctx.createMediaStreamDestination();
    el.srcObject = dest.stream;
    await el.play().catch(() => { /* resumes on the next user gesture */ });
    this.playbackOut = dest;
    this.playbackElement = el;
  }

  private getOrCreateGainNode(senderId: number): GainNode {
    const existing = this.gainNodes.get(senderId);
    if (existing) return existing;

    const gainNode = this.audioCtx!.createGain();
    const pubkey = this.senderIdToPubkey.get(senderId);
    if (pubkey && this.silenced.has(pubkey)) {
      gainNode.gain.value = 0;
    } else if (pubkey && this.savedGains[pubkey] !== undefined) {
      gainNode.gain.value = this.savedGains[pubkey] / 100;
    } else {
      gainNode.gain.value = 1.0;
    }
    gainNode.connect(this.playbackOut ?? this.audioCtx!.destination);
    this.gainNodes.set(senderId, gainNode);
    return gainNode;
  }

  /** Worst inbound loss across the senders we are hearing, as a percentage,
   *  or null when nothing has been received long enough to judge. The worst
   *  rather than the average: one badly-reaching participant is the thing you
   *  want to see, and averaging it against three clean streams hides it. */
  inboundLossPercent(): number | null {
    let worst: number | null = null;
    for (const tracker of this.lossBySender.values()) {
      const pct = lossPercent(tracker);
      if (pct === null) continue;
      if (worst === null || pct > worst) worst = pct;
    }
    return worst;
  }

  private playPcm(pcm: Float32Array<ArrayBuffer>, senderId: number): void {
    if (!this.audioCtx) return;
    const buffer = this.audioCtx.createBuffer(1, pcm.length, 48000);
    buffer.copyToChannel(pcm, 0);
    const src = this.audioCtx.createBufferSource();
    src.buffer = buffer;
    const gainNode = this.getOrCreateGainNode(senderId);
    src.connect(gainNode);

    // Scheduled, not `start()`. See voicePlayout.ts: playing each frame the
    // instant it arrives is gapless only when arrival is gapless, which is
    // true on a loopback and false across the internet.
    const at = nextPlayoutStart(this.playoutEnd.get(senderId), this.audioCtx.currentTime);
    src.start(at);
    this.playoutEnd.set(senderId, at + pcm.length / 48000);
  }

  handleRosterUpdate(participants: { sender_id: number; public_key: string }[]): void {
    const activeIds = new Set(participants.map((p) => p.sender_id));

    for (const [sid] of this.senderIdToPubkey) {
      if (!activeIds.has(sid)) {
        this.lossBySender.delete(sid);
        const gainNode = this.gainNodes.get(sid);
        if (gainNode) {
          gainNode.disconnect();
          this.gainNodes.delete(sid);
        }
        this.senderIdToPubkey.delete(sid);
        this.playoutEnd.delete(sid);
        this.closeDecoder(sid);
      }
    }

    for (const p of participants) {
      this.senderIdToPubkey.set(p.sender_id, p.public_key);
    }
  }

  handleZoneState(_channelId: string, zones: VoiceZone[]): void {
    this.zones.clear();
    for (const z of zones) this.zones.set(z.zone_id, z);
    this.recomputeAllProximityGains();
  }

  handleZoneCreated(msg: { zone_id: string; name: string; coordinate_system: string; attenuation: VoiceZoneAttenuation }): void {
    this.zones.set(msg.zone_id, { ...msg, positions: {} });
  }

  handleZoneDestroyed(zoneId: string): void {
    this.zones.delete(zoneId);
    this.recomputeAllProximityGains();
  }

  handlePositionUpdated(zoneId: string, pubkey: string, position: number[]): void {
    const z = this.zones.get(zoneId);
    if (!z) return;
    z.positions[pubkey] = position;
    this.recomputeAllProximityGains();
  }

  /** null forgets our place in the zone (a refused first move). */
  setMyPosition(zoneId: string, position: number[] | null): void {
    const z = this.zones.get(zoneId);
    if (!z) return;
    if (position) z.positions[this.myPubkey] = position;
    else delete z.positions[this.myPubkey];
    this.recomputeAllProximityGains();
  }

  private recomputeAllProximityGains(): void {
    for (const [senderId, pubkey] of this.senderIdToPubkey) {
      let proximityGain = 1.0;

      for (const zone of this.zones.values()) {
        const senderPos = zone.positions[pubkey];
        const myPos = zone.positions[this.myPubkey];
        if (!senderPos || !myPos) continue;

        const dist = Math.sqrt(
          senderPos.reduce((acc, v, i) => acc + (v - (myPos[i] ?? 0)) ** 2, 0)
        );
        proximityGain = Math.min(proximityGain, computeAttenuation(dist, zone.attenuation));
      }

      const manualGainPct = this.savedGains[pubkey] ?? 100;
      const effective = this.silenced.has(pubkey) ? 0 : Math.min(200, Math.max(0, manualGainPct * proximityGain));
      const gainNode = this.gainNodes.get(senderId);
      // Glide rather than jump: a dot dragged across the map would otherwise
      // step the volume at every position update.
      if (gainNode && this.audioCtx) gainNode.gain.setTargetAtTime(effective / 100, this.audioCtx.currentTime, 0.08);
      else if (gainNode) gainNode.gain.value = effective / 100;
    }
  }

  setSilenced(pubkeys: ReadonlySet<string>): void {
    this.silenced = pubkeys;
    this.recomputeAllProximityGains();
  }

  setSenderGain(pubkey: string, gainPct: number): void {
    const clamped = Math.max(0, Math.min(200, gainPct));
    const gainValue = clamped / 100;

    const stored = { ...this.savedGains };
    if (Math.abs(gainValue - 1.0) < 0.001) {
      delete stored[pubkey];
    } else {
      stored[pubkey] = clamped;
    }
    this.savedGains = stored;
    try {
      setScoped(GAINS_STORAGE_KEY, JSON.stringify(stored));
    } catch {}

    for (const [sid, pk] of this.senderIdToPubkey) {
      if (pk === pubkey) {
        const gainNode = this.gainNodes.get(sid);
        if (gainNode) {
          gainNode.gain.value = this.silenced.has(pubkey) ? 0 : gainValue;
        }
        break;
      }
    }
  }

  /** Decodes a soundboard clip's Opus-in-Ogg bytes to mono PCM at this
   *  session's sample rate via the browser's native Opus decoder, ready to
   *  hand to `playClip`. Requires the session to be started (needs a live
   *  AudioContext). */
  async decodeClipPcm(bytes: ArrayBuffer): Promise<Float32Array> {
    if (!this.audioCtx) throw new Error('Voice session is not active');
    const buffer = await this.audioCtx.decodeAudioData(bytes.slice(0));
    const channels: Float32Array[] = [];
    for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
    return downmixChannels(channels);
  }

  /** Queues decoded clip PCM to be mixed into the next outgoing audio
   *  frames (soundboard.md §1). Returns false without side effects if a
   *  clip is already playing — the client-side "one clip at a time" rule
   *  that keeps a spam-triggered clip from stacking a wall of overlapping
   *  audio into the caller's own stream. */
  playClip(clipId: string, samples: Float32Array): boolean {
    if (this.activeClipId) return false;
    this.activeClipId = clipId;
    this.postToWorker({ type: 'clip', samples });
    this.playClipLocally(samples);
    return true;
  }

  /** The relay never sends you your own audio, so the clip you send is
   *  played here too, or you would see the burst and hear nothing. */
  private playClipLocally(samples: Float32Array): void {
    const ctx = this.audioCtx;
    if (!ctx || this.deafened) return;
    try {
      const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
      buffer.getChannelData(0).set(samples);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(this.playbackOut ?? ctx.destination);
      src.start();
    } catch { /* local monitoring is best-effort; the clip still goes out */ }
  }

  getPlayingClipId(): string | null {
    return this.activeClipId;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.postToWorker({ type: 'muted', muted });
  }

  setDeafened(deafened: boolean): void {
    this.deafened = deafened;
    if (deafened) {
      this.setMuted(true);
    }
  }

  stop(): void {
    this.closed = true;
    // The context and capture node are shared and outlive the session (see
    // sharedCaptureAudio): detach from them, never close them.
    const ctx = this.audioCtx;
    this.captureNode?.port.postMessage({ detach: true, id: this.captureId });
    this.captureNode = null;
    this.captureSource?.disconnect();
    this.captureSource = null;
    if (this.playbackElement) {
      this.playbackElement.pause();
      this.playbackElement.srcObject = null;
      this.playbackElement = null;
      this.playbackOut?.disconnect();
    }
    this.playbackOut = null;
    this.audioCtx = null;
    if (ctx) {
      activeCaptureSessions = Math.max(0, activeCaptureSessions - 1);
      if (activeCaptureSessions === 0) ctx.suspend().catch(() => {});
    }
    this.postToWorker({ type: 'stop' });
    this.encodeWorker = null;
    this.rtcPc?.close();
    this.rtcPc = null;
    this.rtcRelay = null;
    for (const track of this.mediaStream?.getTracks() ?? []) track.stop();
    this.mediaStream = null;
    for (const [, gainNode] of this.gainNodes) {
      gainNode.disconnect();
    }
    this.gainNodes.clear();
    for (const sid of [...this.decoders.keys()]) this.closeDecoder(sid);
  }
}
