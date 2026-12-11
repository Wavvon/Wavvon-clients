import type { InboundWhisperEntry } from "./whisperInbox";

/** How long a stopped whisper's toast drains before it closes. */
export const WHISPER_TOAST_DRAIN_MS = 2000;

/** The toasts to show: each person's latest whisper, while it lasts and for
 *  the drain after it stops. A new whisper from the same person replaces the
 *  stopped one, which is what keeps one toast per whisperer. */
export function whisperToasts(log: InboundWhisperEntry[], now: number): InboundWhisperEntry[] {
  const latest = new Map<string, InboundWhisperEntry>();
  for (const e of log) {
    const prev = latest.get(e.pubkey);
    if (!prev || e.startedAt >= prev.startedAt) latest.set(e.pubkey, e);
  }
  return [...latest.values()]
    .filter((e) => e.live || (e.endedAt !== undefined && now - e.endedAt < WHISPER_TOAST_DRAIN_MS))
    .sort((a, b) => a.startedAt - b.startedAt);
}
