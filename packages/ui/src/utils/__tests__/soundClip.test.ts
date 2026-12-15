import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clipNameFromFile,
  formatClipSeconds,
  formatClipTime,
  initialSelection,
  maxClipSamples,
  moveHandle,
  parseClipTime,
  sliceClip,
  waveformPeaks,
} from "../soundClip";
import { muxOggOpus, oggOpusDurationMs, opusHead, parseOggPages, readPreSkip } from "../oggOpus";
import { encodeSoundClip } from "../encodeSoundClip";

describe("clip times", () => {
  it("formats minutes, seconds and tenths in the reader's locale", () => {
    expect(formatClipTime(72.4, "it")).toBe("1:12,4");
    expect(formatClipTime(76.94, "it")).toBe("1:16,9");
    expect(formatClipTime(72.4, "en")).toBe("1:12.4");
    expect(formatClipTime(59.96, "en")).toBe("1:00.0");
    expect(formatClipTime(222, "it", false)).toBe("3:42");
    expect(formatClipTime(0, "it", false)).toBe("0:00");
  });

  it("reads what was typed", () => {
    expect(parseClipTime("1:12,4")).toBeCloseTo(72.4);
    expect(parseClipTime("1:12.4")).toBeCloseTo(72.4);
    expect(parseClipTime(" 72,4 ")).toBeCloseTo(72.4);
    expect(parseClipTime("5")).toBe(5);
    expect(parseClipTime("1:75")).toBeNull();
    expect(parseClipTime("abc")).toBeNull();
    expect(parseClipTime("")).toBeNull();
  });

  it("writes a length with one decimal", () => {
    expect(formatClipSeconds(4.5, "it")).toBe("4,5");
    expect(formatClipSeconds(10, "en")).toBe("10.0");
  });
});

describe("the two handles", () => {
  it("start from the beginning, as long as allowed", () => {
    expect(initialSelection(222, 10)).toEqual({ start: 0, end: 10 });
    expect(initialSelection(3, 10)).toEqual({ start: 0, end: 3 });
  });

  it("never hold more than the maximum: a handle pulls the other along", () => {
    const sel = { start: 70, end: 75 };
    expect(moveHandle(sel, "end", 90, 222, 10)).toEqual({ start: 80, end: 90 });
    expect(moveHandle(sel, "start", 60, 222, 10)).toEqual({ start: 60, end: 70 });
    expect(moveHandle(sel, "end", 78, 222, 10)).toEqual({ start: 70, end: 78 });
  });

  it("stay inside the file and keep the piece at least a tenth long", () => {
    const sel = { start: 1, end: 2 };
    expect(moveHandle(sel, "start", -5, 20, 10)).toEqual({ start: 0, end: 2 });
    expect(moveHandle(sel, "end", 50, 20, 10)).toEqual({ start: 10, end: 20 });
    const crossed = moveHandle(sel, "start", 5, 20, 10);
    expect(crossed.start).toBe(5);
    expect(crossed.end).toBeCloseTo(5.1);
  });
});

describe("waveform and slice", () => {
  it("draws one normalised peak per bucket", () => {
    const ch = new Float32Array([0.1, -0.2, 0.05, 0.4, 0, 0, -0.1, 0.2]);
    expect(waveformPeaks([ch], 4)).toEqual([0.5, 1, 0, 0.5]);
  });

  it("cuts the selection, never past the ceiling", () => {
    const ch = Float32Array.from({ length: 100 }, (_, i) => i);
    const [cut] = sliceClip([ch], 10, { start: 2, end: 5 }, 1000);
    expect(Array.from(cut)).toEqual(Array.from({ length: 30 }, (_, i) => 20 + i));
    const [capped] = sliceClip([ch], 10, { start: 2, end: 5 }, 4);
    expect(capped.length).toBe(4);
  });

  it("folds more than two channels down to stereo", () => {
    const chans = [0, 1, 2, 3].map((v) => new Float32Array(10).fill(v));
    const out = sliceClip(chans, 10, { start: 0, end: 1 }, 100);
    expect(out.length).toBe(2);
    expect(out[0][0]).toBe(1);
    expect(out[1][0]).toBe(2);
  });

  it("leaves room for the pre-skip the hub counts", () => {
    expect(maxClipSamples(10, 312)).toBe(480_000 - 312);
  });

  it("names a clip after its file", () => {
    expect(clipNameFromFile("colonna-sonora.mp3")).toBe("colonna-sonora");
  });
});

describe("Opus-in-Ogg", () => {
  const stream = (packets: number, total: number) => ({
    channels: 2,
    preSkip: 312,
    packets: Array.from({ length: packets }, (_, i) => new Uint8Array(i === 3 ? 510 : 40).fill(i)),
    packetSamples: Array.from({ length: packets }, () => 960),
    totalSamples: total,
  });

  it("writes headers, valid pages and the trimmed end granule", () => {
    const bytes = muxOggOpus(stream(120, 120 * 960 - 500));
    const pages = parseOggPages(bytes);
    expect(pages.every((p) => p.crcOk)).toBe(true);
    expect(pages[0].flags).toBe(0x02);
    expect(readPreSkip(pages[0].packets[0])).toBe(312);
    expect(new TextDecoder().decode(pages[1].packets[0].subarray(0, 8))).toBe("OpusTags");
    expect(pages[pages.length - 1].flags).toBe(0x04);
    expect(pages[pages.length - 1].granule).toBe(BigInt(312 + 120 * 960 - 500));
    expect(pages.map((p) => p.sequence)).toEqual(pages.map((_, i) => i));
    const audio = pages.slice(2).flatMap((p) => p.packets);
    expect(audio.length).toBe(120);
    expect(audio[3].length).toBe(510);
  });

  it("reports the duration the hub will compute", () => {
    const bytes = muxOggOpus(stream(500, 480_000 - 312));
    expect(oggOpusDurationMs(bytes)).toBe(10_000);
  });

  it("reads a pre-skip only from an OpusHead", () => {
    expect(readPreSkip(opusHead(1, 3840))).toBe(3840);
    expect(readPreSkip(new Uint8Array(19))).toBeNull();
  });
});

describe("encodeSoundClip", () => {
  afterEach(() => vi.unstubAllGlobals());

  function fakeWebCodecs(packetBytes: number) {
    class FakeAudioData {
      numberOfFrames: number;
      constructor(init: { numberOfFrames: number }) { this.numberOfFrames = init.numberOfFrames; }
      close() {}
    }
    class FakeAudioEncoder {
      private out: (c: unknown, m?: unknown) => void;
      bitrate = 0;
      constructor(init: { output: (c: unknown, m?: unknown) => void }) { this.out = init.output; }
      configure(c: { bitrate: number }) { this.bitrate = c.bitrate; }
      encode(d: FakeAudioData) {
        const size = Math.round((packetBytes * this.bitrate) / 96_000);
        this.out({ byteLength: size, duration: 20_000, copyTo: (dst: Uint8Array) => dst.fill(7) }, { decoderConfig: { description: opusHead(2, 312) } });
        void d;
      }
      async flush() {}
      close() {}
    }
    vi.stubGlobal("AudioData", FakeAudioData);
    vi.stubGlobal("AudioEncoder", FakeAudioEncoder);
  }

  const audio = (secs: number) => {
    const n = secs * 48_000;
    return { channels: [new Float32Array(n), new Float32Array(n)], sampleRate: 48_000, duration: secs };
  };

  it("uploads only the piece, inside the duration limit", async () => {
    fakeWebCodecs(100);
    const bytes = await encodeSoundClip(audio(30), { start: 5, end: 15 }, { max_clip_secs: 10, max_clip_bytes: 512 * 1024 });
    expect(parseOggPages(bytes).every((p) => p.crcOk)).toBe(true);
    expect(oggOpusDurationMs(bytes)).toBeLessThanOrEqual(10_000);
    expect(oggOpusDurationMs(bytes)).toBeGreaterThan(9_990);
  });

  it("encodes again at a lower bitrate when the file is over the byte cap", async () => {
    fakeWebCodecs(1000);
    const limits = { max_clip_secs: 10, max_clip_bytes: 200 * 1024 };
    const bytes = await encodeSoundClip(audio(12), { start: 0, end: 10 }, limits);
    expect(bytes.length).toBeLessThanOrEqual(limits.max_clip_bytes);
  });
});
