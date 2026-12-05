import { CLIP_SAMPLE_RATE, maxClipSamples, sliceClip, type ClipSelection } from "./soundClip";
import { DEFAULT_PRE_SKIP, muxOggOpus, readPreSkip } from "./oggOpus";

/** A decoded file, resampled to 48 kHz by the decoding context. */
export interface DecodedAudio {
  channels: Float32Array[];
  sampleRate: number;
  duration: number;
}

export async function decodeAudioFile(file: Blob): Promise<DecodedAudio> {
  const Ctx = window.OfflineAudioContext;
  // The decoding context's rate is the rate decodeAudioData resamples to.
  const ctx = new Ctx(1, 1, CLIP_SAMPLE_RATE);
  const buf = await ctx.decodeAudioData(await file.arrayBuffer());
  const channels = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i));
  return { channels, sampleRate: buf.sampleRate, duration: buf.duration };
}

/** WebCodecs is how every target encodes Opus: Chromium and WebView2 since
 *  94, Firefox since 130, Safari (and so WKWebView) since 26. */
export async function canEncodeOpus(): Promise<boolean> {
  if (typeof AudioEncoder === "undefined" || typeof AudioData === "undefined") return false;
  try {
    const s = await AudioEncoder.isConfigSupported({ codec: "opus", sampleRate: CLIP_SAMPLE_RATE, numberOfChannels: 2, bitrate: 96_000 });
    return !!s.supported;
  } catch {
    return false;
  }
}

const FRAME = 960;

async function encodeOpus(pcm: Float32Array[], bitrate: number) {
  const channels = pcm.length;
  const packets: Uint8Array[] = [];
  const packetSamples: number[] = [];
  let preSkip: number | null = null;
  let failure: unknown = null;
  const encoder = new AudioEncoder({
    output: (chunk, meta) => {
      const desc = meta?.decoderConfig?.description;
      if (preSkip === null && desc) {
        const bytes = ArrayBuffer.isView(desc) ? new Uint8Array(desc.buffer, desc.byteOffset, desc.byteLength) : new Uint8Array(desc);
        preSkip = readPreSkip(bytes);
      }
      const p = new Uint8Array(chunk.byteLength);
      chunk.copyTo(p);
      packets.push(p);
      packetSamples.push(chunk.duration ? Math.round((chunk.duration * CLIP_SAMPLE_RATE) / 1_000_000) : FRAME);
    },
    error: (e) => { failure = e; },
  });
  encoder.configure({ codec: "opus", sampleRate: CLIP_SAMPLE_RATE, numberOfChannels: channels, bitrate });
  const length = pcm[0].length;
  for (let at = 0; at < length; at += FRAME) {
    const n = Math.min(FRAME, length - at);
    const planar = new Float32Array(n * channels);
    for (let c = 0; c < channels; c++) planar.set(pcm[c].subarray(at, at + n), c * n);
    const data = new AudioData({
      format: "f32-planar",
      sampleRate: CLIP_SAMPLE_RATE,
      numberOfFrames: n,
      numberOfChannels: channels,
      timestamp: Math.round((at * 1_000_000) / CLIP_SAMPLE_RATE),
      data: planar,
    });
    encoder.encode(data);
    data.close();
  }
  await encoder.flush();
  encoder.close();
  if (failure) throw failure;
  return { packets, packetSamples, preSkip: preSkip ?? DEFAULT_PRE_SKIP };
}

/** Cuts the selection out of a decoded file and encodes it to Opus-in-Ogg,
 *  held to the hub's limits: a file over the byte cap is encoded again at a
 *  lower bitrate. */
export async function encodeSoundClip(
  audio: DecodedAudio,
  sel: ClipSelection,
  limits: { max_clip_secs: number; max_clip_bytes: number },
): Promise<Uint8Array> {
  const channels = Math.min(2, audio.channels.length);
  let bitrate = channels === 2 ? 96_000 : 64_000;
  for (;;) {
    // The pre-skip is only known after encoding; cut for the default one and
    // cut again in the rare case the encoder reports a longer lookahead.
    let pcm = sliceClip(audio.channels, audio.sampleRate, sel, maxClipSamples(limits.max_clip_secs, DEFAULT_PRE_SKIP));
    let enc = await encodeOpus(pcm, bitrate);
    if (enc.preSkip > DEFAULT_PRE_SKIP) {
      pcm = sliceClip(audio.channels, audio.sampleRate, sel, maxClipSamples(limits.max_clip_secs, enc.preSkip));
      enc = await encodeOpus(pcm, bitrate);
    }
    const bytes = muxOggOpus({ channels: pcm.length, preSkip: enc.preSkip, packets: enc.packets, packetSamples: enc.packetSamples, totalSamples: pcm[0].length });
    if (bytes.length <= limits.max_clip_bytes || bitrate <= 16_000) {
      return bytes;
    }
    bitrate = Math.max(16_000, Math.floor(bitrate / 2));
  }
}
