/** Opus-in-Ogg (RFC 7845) muxing for soundboard clips: the only format the
 *  hub's `POST /soundboard` takes. The encoder hands back raw Opus packets;
 *  this wraps them in the identification and comment headers and Ogg pages. */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
    table[i] = r >>> 0;
  }
  return table;
})();

export function oggCrc(bytes: Uint8Array): number {
  let crc = 0;
  for (let i = 0; i < bytes.length; i++) {
    crc = ((crc << 8) ^ CRC_TABLE[((crc >>> 24) ^ bytes[i]) & 0xff]) >>> 0;
  }
  return crc;
}

/** The libopus encoder's lookahead at 48 kHz, used when the encoder does not
 *  hand over its own OpusHead. */
export const DEFAULT_PRE_SKIP = 312;

export function opusHead(channels: number, preSkip: number, inputRate = 48_000): Uint8Array {
  const h = new Uint8Array(19);
  h.set(new TextEncoder().encode("OpusHead"), 0);
  const v = new DataView(h.buffer);
  v.setUint8(8, 1);
  v.setUint8(9, channels);
  v.setUint16(10, preSkip, true);
  v.setUint32(12, inputRate, true);
  v.setInt16(16, 0, true);
  v.setUint8(18, 0);
  return h;
}

/** The pre-skip of an OpusHead, or null when the bytes are not one. */
export function readPreSkip(head: Uint8Array | undefined): number | null {
  if (!head || head.length < 19) return null;
  if (new TextDecoder().decode(head.subarray(0, 8)) !== "OpusHead") return null;
  return new DataView(head.buffer, head.byteOffset, head.byteLength).getUint16(10, true);
}

function opusTags(): Uint8Array {
  const vendor = new TextEncoder().encode("Wavvon");
  const t = new Uint8Array(8 + 4 + vendor.length + 4);
  t.set(new TextEncoder().encode("OpusTags"), 0);
  const v = new DataView(t.buffer);
  v.setUint32(8, vendor.length, true);
  t.set(vendor, 12);
  v.setUint32(12 + vendor.length, 0, true);
  return t;
}

function page(
  packets: Uint8Array[],
  granule: bigint,
  serial: number,
  sequence: number,
  flags: number,
): Uint8Array {
  const lacing: number[] = [];
  for (const p of packets) {
    let n = p.length;
    while (n >= 255) {
      lacing.push(255);
      n -= 255;
    }
    lacing.push(n);
  }
  const bodyLen = packets.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(27 + lacing.length + bodyLen);
  const v = new DataView(out.buffer);
  out.set([0x4f, 0x67, 0x67, 0x53], 0);
  v.setUint8(4, 0);
  v.setUint8(5, flags);
  v.setBigInt64(6, granule, true);
  v.setUint32(14, serial, true);
  v.setUint32(18, sequence, true);
  v.setUint32(22, 0, true);
  v.setUint8(26, lacing.length);
  out.set(lacing, 27);
  let at = 27 + lacing.length;
  for (const p of packets) {
    out.set(p, at);
    at += p.length;
  }
  v.setUint32(22, oggCrc(out), true);
  return out;
}

export interface OpusStream {
  channels: number;
  preSkip: number;
  /** One Opus packet each, in order. */
  packets: Uint8Array[];
  /** Samples per packet at 48 kHz (960 for 20 ms frames). */
  packetSamples: number[];
  /** The audio's real length in samples: the last page's granule position
   *  is `preSkip + totalSamples`, which trims the encoder's padding. */
  totalSamples: number;
}

/** Packets per page: well under the 255-segment limit of a page. */
const PACKETS_PER_PAGE = 50;

export function muxOggOpus(stream: OpusStream, serial = 0x57415656): Uint8Array {
  const pages: Uint8Array[] = [
    page([opusHead(stream.channels, stream.preSkip)], 0n, serial, 0, 0x02),
    page([opusTags()], 0n, serial, 1, 0),
  ];
  const end = BigInt(stream.preSkip + stream.totalSamples);
  let granule = BigInt(stream.preSkip);
  let sequence = 2;
  for (let i = 0; i < stream.packets.length; i += PACKETS_PER_PAGE) {
    const chunk = stream.packets.slice(i, i + PACKETS_PER_PAGE);
    for (let j = i; j < i + chunk.length; j++) granule += BigInt(stream.packetSamples[j] ?? 960);
    const last = i + PACKETS_PER_PAGE >= stream.packets.length;
    pages.push(page(chunk, last ? end : granule < end ? granule : end, serial, sequence++, last ? 0x04 : 0));
  }
  const total = pages.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of pages) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export interface OggPage {
  granule: bigint;
  flags: number;
  sequence: number;
  crcOk: boolean;
  packets: Uint8Array[];
}

/** Reads the pages back: what the tests check, and the same walk the hub's
 *  `validate_ogg_opus` does. */
export function parseOggPages(bytes: Uint8Array): OggPage[] {
  const pages: OggPage[] = [];
  let pos = 0;
  while (pos + 27 <= bytes.length) {
    const v = new DataView(bytes.buffer, bytes.byteOffset + pos);
    if (v.getUint32(0, false) !== 0x4f676753) break;
    const segments = v.getUint8(26);
    const lacing = bytes.subarray(pos + 27, pos + 27 + segments);
    const bodyLen = lacing.reduce((s, b) => s + b, 0);
    const end = pos + 27 + segments + bodyLen;
    const raw = bytes.slice(pos, end);
    const stored = new DataView(raw.buffer).getUint32(22, true);
    new DataView(raw.buffer).setUint32(22, 0, true);
    const packets: Uint8Array[] = [];
    let at = pos + 27 + segments;
    let cur = 0;
    for (const l of lacing) {
      cur += l;
      if (l < 255) {
        packets.push(bytes.slice(at, at + cur));
        at += cur;
        cur = 0;
      }
    }
    pages.push({
      granule: v.getBigInt64(6, true),
      flags: v.getUint8(5),
      sequence: v.getUint32(18, true),
      crcOk: oggCrc(raw) === stored,
      packets,
    });
    pos = end;
  }
  return pages;
}

/** The duration the hub computes for an upload, in milliseconds. */
export function oggOpusDurationMs(bytes: Uint8Array): number {
  const pages = parseOggPages(bytes);
  const last = pages[pages.length - 1];
  return last ? Number((last.granule * 1000n) / 48_000n) : 0;
}
