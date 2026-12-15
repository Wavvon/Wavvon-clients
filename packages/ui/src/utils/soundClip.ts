/** Cutting a soundboard clip out of any audio file (H-Suono): times, the
 *  selection the two handles hold, the waveform, and the samples that get
 *  encoded. Pure, so the trimmer's rules are testable without a browser. */

/** The hub's limit when it does not serve `GET /soundboard/settings`. */
export const FALLBACK_CLIP_LIMITS = { max_clip_secs: 10, max_clip_bytes: 512 * 1024 };

/** The sample rate every clip is decoded and encoded at: Opus' own rate,
 *  the one the hub's duration check counts in. */
export const CLIP_SAMPLE_RATE = 48_000;

/** The shortest piece the handles can hold. */
export const MIN_CLIP_SECS = 0.1;

export interface ClipSelection {
  start: number;
  end: number;
}

function decimalSeparator(locale?: string): string {
  return new Intl.NumberFormat(locale).formatToParts(1.5).find((p) => p.type === "decimal")?.value ?? ".";
}

/** "1:12,4" in Italian, "1:12.4" in English: minutes, seconds and tenths.
 *  `tenths: false` gives the whole-second form used for a file's length. */
export function formatClipTime(secs: number, locale?: string, tenths = true): string {
  const t = Math.max(0, secs);
  if (!tenths) {
    const whole = Math.round(t);
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
  }
  const d = Math.round(t * 10);
  const m = Math.floor(d / 600);
  const s = Math.floor((d % 600) / 10);
  return `${m}:${String(s).padStart(2, "0")}${decimalSeparator(locale)}${d % 10}`;
}

/** Reads what someone typed in a time field: "1:12,4", "1:12.4", "72,4" or
 *  "72". Null when it is not a time. */
export function parseClipTime(text: string): number | null {
  const s = text.trim().replace(",", ".");
  const m = /^(?:(\d+):)?(\d+(?:\.\d*)?)$/.exec(s);
  if (!m) return null;
  const minutes = m[1] ? Number(m[1]) : 0;
  const seconds = Number(m[2]);
  if (m[1] && seconds >= 60) return null;
  return minutes * 60 + seconds;
}

/** "4,5" — a length in seconds, one decimal, in the reader's locale. */
export function formatClipSeconds(secs: number, locale?: string): string {
  return new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(secs);
}

/** The piece a new file starts with: from the beginning, as long as allowed. */
export function initialSelection(duration: number, maxSecs: number): ClipSelection {
  return { start: 0, end: Math.min(duration, maxSecs) };
}

/** Moves one handle and keeps the piece valid: inside the file, at least
 *  `MIN_CLIP_SECS` long, at most `maxSecs`. A handle dragged past the
 *  maximum pulls the other one along rather than stopping. */
export function moveHandle(
  sel: ClipSelection,
  which: "start" | "end",
  to: number,
  duration: number,
  maxSecs: number,
): ClipSelection {
  const min = Math.min(MIN_CLIP_SECS, duration);
  const x = Math.min(Math.max(0, to), duration);
  if (which === "start") {
    const start = Math.min(x, duration - min);
    let end = Math.max(sel.end, start + min);
    if (end - start > maxSecs) end = start + maxSecs;
    return { start, end: Math.min(end, duration) };
  }
  const end = Math.max(x, min);
  let start = Math.min(sel.start, end - min);
  if (end - start > maxSecs) start = end - maxSecs;
  return { start: Math.max(0, start), end };
}

/** One bar per bucket: the loudest sample in it, 0..1, over all channels. */
export function waveformPeaks(channels: Float32Array[], buckets: number): number[] {
  const length = channels[0]?.length ?? 0;
  const out = new Array<number>(buckets).fill(0);
  if (length === 0 || buckets <= 0) return out;
  for (let b = 0; b < buckets; b++) {
    const from = Math.floor((b * length) / buckets);
    const to = Math.max(from + 1, Math.floor(((b + 1) * length) / buckets));
    let peak = 0;
    for (const ch of channels) {
      for (let i = from; i < to && i < length; i++) {
        const v = Math.abs(ch[i]);
        if (v > peak) peak = v;
      }
    }
    out[b] = Math.min(1, peak);
  }
  const loudest = Math.max(...out);
  return loudest > 0 ? out.map((v) => v / loudest) : out;
}

/** The selected samples of each channel, at most two (Opus' own mapping
 *  family 0), with `maxSamples` as a hard ceiling. */
export function sliceClip(
  channels: Float32Array[],
  sampleRate: number,
  sel: ClipSelection,
  maxSamples: number,
): Float32Array[] {
  const from = Math.max(0, Math.round(sel.start * sampleRate));
  const to = Math.min(channels[0]?.length ?? 0, Math.round(sel.end * sampleRate), from + maxSamples);
  const kept = channels.length > 2 ? downmixStereo(channels) : channels;
  return kept.map((ch) => ch.slice(from, Math.max(from, to)));
}

function downmixStereo(channels: Float32Array[]): Float32Array[] {
  const n = channels[0].length;
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  for (let c = 0; c < channels.length; c++) {
    const target = c % 2 === 0 ? left : right;
    const ch = channels[c];
    for (let i = 0; i < n; i++) target[i] += ch[i];
  }
  const share = Math.ceil(channels.length / 2);
  for (let i = 0; i < n; i++) {
    left[i] /= share;
    right[i] /= Math.floor(channels.length / 2);
  }
  return [left, right];
}

/** The hub measures a clip by its last granule position, which counts the
 *  encoder's pre-skip too, so the audio itself may be at most this long. */
export function maxClipSamples(maxSecs: number, preSkip: number): number {
  return Math.max(0, Math.floor(maxSecs * CLIP_SAMPLE_RATE) - preSkip);
}

/** "colonna-sonora.mp3" → "colonna-sonora", the name a new clip starts with. */
export function clipNameFromFile(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, "").slice(0, 32);
}
