import { type AudioFrame, type Participant, type Voice, type VoiceEvent, type Zone } from '@wavvon/sdk';
import { getScoped, setScoped } from '../utils/accountScope';
import { nextPlayoutStart } from './voicePlayout';
import { lossPercent, trackPacket, type LossTracker } from './connectionStats';
import { CAPTURE_SAMPLE_RATE, captureMic } from './micCapture';
import { resolveOpusConfig } from './opusConfig';
import { effectiveVad } from './speakingDetector';
import { INITIAL_CAPTURE_STATS, type CaptureStats } from './captureFraming';
import { downmixChannels } from './soundboardMix';
import captureWorkletUrl from './captureWorklet?worker&url';
import type { FromWorker, ToWorker } from './voiceEncodeWorker';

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

function rosterEntry(p: Participant): { sender_id: number; public_key: string } {
  return { sender_id: p.senderId, public_key: p.publicKey };
}

function zoneOf(z: Zone): VoiceZone {
  return {
    zone_id: z.zoneId,
    name: z.name,
    coordinate_system: z.coordinateSystem,
    attenuation: z.attenuation as VoiceZoneAttenuation,
    positions: z.positions,
  };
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
  /** The room is gone from under the session (the encoder failed, the audio
   *  connection was lost for good, a rejoin did not come back). */
  onClose: () => void;
  /** Local speech edges, from the detector: the room's own speaking report to
   *  the hub follows what is actually sent. */
  onSpeaking: (speaking: boolean) => void;
  /** Called only when the mic-below-threshold warning turns on or off. */
  onGateWarning?: (warning: boolean) => void;
  /** Everything the room reports that is not audio (roster, floor, pins,
   *  speaking, kicked...). */
  onRoomEvent?: (ev: VoiceEvent) => void;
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
  /** Owns the voice data channel, Opus encode, seal (the SDK's `VoiceSealer`),
   *  the speaking detector and soundboard mixing — everything between capture
   *  and the wire. Nothing on the main thread sits in the send path; inbound
   *  datagrams are handed back here for the room's receive side. */
  private encodeWorker: Worker | null = null;
  private unsubscribeKey: (() => void) | null = null;
  private workerStart: { resolve: () => void; reject: (e: Error) => void } | null = null;
  private capturePort: MessagePort | null = null;
  private started = false;
  /** One Opus decoder per sender: decoder state is per stream. */
  private decoders = new Map<number, AudioDecoder>();
  private captureStats: CaptureStats = INITIAL_CAPTURE_STATS;
  private muted = false;
  private deafened = false;
  private closed = false;
  private kicked = false;
  private room: Voice | null = null;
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

  constructor(
    private handlers: VoiceSessionHandlers,
    private audioConfig?: AudioProfileConfig,
    myPubkey?: string,
  ) {
    this.myPubkey = myPubkey ?? "";
    try {
      this.savedGains = JSON.parse(getScoped(GAINS_STORAGE_KEY) || '{}') as Record<string, number>;
    } catch {
      this.savedGains = {};
    }
  }

  /** Mic and audio context, before the room is joined: a permission prompt
   *  that waits on the user must not leave a joined room unheard in the
   *  meantime. */
  async prepare(): Promise<void> {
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
  }

  /** Starts sending and listening on a joined room. Audio events the room
   *  queued since it was joined are read first. */
  async run(room: Voice): Promise<void> {
    if (this.closed) return;
    this.room = room;
    this.handleRosterUpdate(room.roster().map(rosterEntry));
    this.handleZoneState(room.zones().map(zoneOf));
    await this.startEncodeWorker(room, resolveOpusConfig(this.audioConfig));
    void this.pump(room);
  }

  private async pump(room: Voice): Promise<void> {
    try {
      for await (const ev of room) {
        if (this.closed) return;
        this.onRoomEvent(ev);
      }
    } catch { /* the room ended */ }
    // A kick has its own notice, and whoever shows it leaves the room.
    if (!this.closed && !this.kicked) this.handlers.onClose();
  }

  private onRoomEvent(ev: VoiceEvent): void {
    switch (ev.type) {
      case 'audio':
        this.onAudio(ev);
        return;
      case 'roster':
        this.handleRosterUpdate(ev.participants.map(rosterEntry));
        break;
      case 'zones':
        this.handleZoneState(ev.zones.map(zoneOf));
        break;
      case 'position':
        this.handlePositionUpdated(ev.zoneId, ev.publicKey, ev.position);
        break;
      case 'kicked':
        this.kicked = true;
        break;
    }
    this.handlers.onRoomEvent?.(ev);
  }

  private onAudio(frame: AudioFrame): void {
    if (this.deafened || !this.audioCtx) return;
    this.senderIdToPubkey.set(frame.senderId, frame.from);

    this.lossBySender.set(
      frame.senderId,
      trackPacket(this.lossBySender.get(frame.senderId), frame.ctr),
    );

    try {
      this.decoderFor(frame.senderId).decode(new EncodedAudioChunk({
        type: 'key',
        timestamp: Math.round((frame.ts * 1_000_000) / 48000),
        data: frame.opus as Uint8Array<ArrayBuffer>,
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

  /** Opens the encode worker and resolves once it is ready, then connects the
   *  capture worklet straight to the worker's port so frames never pass
   *  through this thread. The worklet gets its port only now: audio captured
   *  before the session exists has nowhere to go and would arrive as one
   *  stale burst. Encoded packets come back here for the room to seal and
   *  send. */
  private startEncodeWorker(room: Voice, opus: ReturnType<typeof resolveOpusConfig>): Promise<void> {
    return new Promise((resolve, reject) => {
      const worker = this.ensureWorker();
      this.workerStart = { resolve, reject };
      const { port1, port2 } = new MessageChannel();
      this.capturePort = port1;
      const init: ToWorker = {
        type: 'init',
        opusApp: opus.app,
        channels: opus.channels,
        vad: effectiveVad(this.audioConfig),
        muted: this.muted,
        key: room.senderKey(),
        pcmPort: port2,
      };
      this.unsubscribeKey = room.onSenderKey((key) => this.postToWorker({ type: 'key', key }));
      worker.postMessage(init, [port2]);
    });
  }

  /** The worker has to exist while the room is being joined: a browser
   *  transfers the voice channel only while it is still connecting. */
  private ensureWorker(): Worker {
    if (this.encodeWorker) return this.encodeWorker;
    const worker = new Worker(new URL('./voiceEncodeWorker.ts', import.meta.url), { type: 'module' });
    this.encodeWorker = worker;
    worker.onmessage = (e: MessageEvent<FromWorker>) => {
      const msg = e.data;
      switch (msg.type) {
        case 'ready':
          this.started = true;
          if (this.capturePort) this.captureNode?.port.postMessage({ pcmPort: this.capturePort, id: this.captureId }, [this.capturePort]);
          this.capturePort = null;
          this.workerStart?.resolve();
          break;
        case 'packet':
          this.room?.sendSealed(msg.data);
          break;
        case 'datagram':
          this.room?.receive(msg.data);
          break;
        case 'closed':
          if (this.started) this.room?.channelClosed();
          else this.workerStart?.reject(new Error('Voice channel closed before it opened'));
          break;
        case 'transmitting':
          this.room?.setSpeaking(msg.on);
          break;
        case 'failed':
          if (!this.started) this.workerStart?.reject(new Error('Voice encoder failed to start'));
          else if (!this.closed) this.handlers.onClose();
          break;
        case 'speaking':
          this.handlers.onSpeaking(msg.speaking);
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
    worker.onerror = () => { if (!this.started) this.workerStart?.reject(new Error('Voice worker failed to start')); };
    return worker;
  }

  /** The room's `onChannel`: hands the connecting voice channel to the worker.
   *  False keeps it on this thread, where the room sends what the worker seals. */
  adoptChannel(channel: RTCDataChannel): boolean {
    if (this.closed) return false;
    try {
      this.ensureWorker().postMessage({ type: 'channel', rtcChannel: channel } satisfies ToWorker, [channel as unknown as Transferable]);
      return true;
    } catch {
      return false;
    }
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

  handleZoneState(zones: VoiceZone[]): void {
    this.zones.clear();
    for (const z of zones) this.zones.set(z.zone_id, z);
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
    this.room?.setDeafened(deafened);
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
    this.unsubscribeKey?.();
    this.unsubscribeKey = null;
    const room = this.room;
    this.room = null;
    // The room leaves on the hub (voice_leave) and closes its data channel;
    // the app's main socket, which it was lent, stays open.
    void room?.leave().catch(() => { /* socket already gone */ });
    for (const track of this.mediaStream?.getTracks() ?? []) track.stop();
    this.mediaStream = null;
    for (const [, gainNode] of this.gainNodes) {
      gainNode.disconnect();
    }
    this.gainNodes.clear();
    for (const sid of [...this.decoders.keys()]) this.closeDecoder(sid);
  }
}
