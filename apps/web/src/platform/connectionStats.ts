// Inbound voice packet loss, per sender. Socket round-trip latency is the
// SDK's (EventStream.connectionStats); loss is a property of the voice
// datagram stream and only exists while you are in a voice channel.
//
// Outbound loss is deliberately absent here rather than guessed: a sender
// cannot know which of its own packets failed to arrive. The relay can — the
// voice header's `ctr` is cleartext — and reports it on `pong`
// (EventStream.outboundLossPercent). Showing a fabricated 0.0% would be worse
// than showing nothing.

export interface LossTracker {
  /** Highest counter seen from this sender. */
  highestCtr: bigint;
  /** Datagrams actually received. */
  received: number;
  /** Counter of the first packet seen, so the expected count is derivable. */
  firstCtr: bigint;
}

/**
 * Fold one received voice datagram into a per-sender loss tracker.
 *
 * The counter is the sender's own monotonic sequence, in the cleartext part of
 * the packet header, so gaps are visible without decrypting anything. Out-of-
 * order and replayed packets are counted as received but never move the
 * highest-seen mark backwards — otherwise reordering would read as loss, which
 * on a QUIC datagram path it routinely is not.
 */
export function trackPacket(prev: LossTracker | undefined, ctr: bigint): LossTracker {
  if (!prev) return { highestCtr: ctr, received: 1, firstCtr: ctr };
  return {
    highestCtr: ctr > prev.highestCtr ? ctr : prev.highestCtr,
    received: prev.received + 1,
    firstCtr: ctr < prev.firstCtr ? ctr : prev.firstCtr,
  };
}

/**
 * Inbound loss for one sender, as a percentage.
 *
 * Expected is derived from the counter span rather than from elapsed time: a
 * sender who is simply silent sends nothing, and time-based arithmetic would
 * report that silence as 100% loss.
 */
export function lossPercent(t: LossTracker | undefined): number | null {
  if (!t) return null;
  const expected = Number(t.highestCtr - t.firstCtr) + 1;
  if (expected <= 1) return null;
  const lost = expected - t.received;
  if (lost <= 0) return 0;
  return Math.round((lost / expected) * 1000) / 10;
}
