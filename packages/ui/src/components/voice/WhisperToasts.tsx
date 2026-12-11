import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { InboundWhisperEntry } from "../../utils/whisperInbox";
import { WHISPER_TOAST_DRAIN_MS, whisperToasts } from "../../utils/whisperToasts";

/**
 * One toast per person whispering to you. It stays for the whole whisper;
 * when the whisper stops a thin bar drains and the toast closes as it empties.
 * Whispering again before then keeps the toast and refills the bar. The
 * history is in Activity.
 */
export function WhisperToasts({ log, nameOf }: { log: InboundWhisperEntry[]; nameOf: (pubkey: string) => string }) {
  const { t } = useTranslation();
  const [now, setNow] = useState(() => Date.now());
  const toasts = whisperToasts(log, now);

  // Re-render when the next draining toast is due to close.
  const nextEnd = Math.min(...toasts.filter((x) => !x.live).map((x) => x.endedAt! + WHISPER_TOAST_DRAIN_MS));
  useEffect(() => {
    if (!Number.isFinite(nextEnd)) return;
    const id = setTimeout(() => setNow(Date.now()), Math.max(0, nextEnd - Date.now()));
    return () => clearTimeout(id);
  }, [nextEnd]);
  // A new entry arriving resets the clock, so a stop seen late still drains.
  useEffect(() => { setNow(Date.now()); }, [log]);

  if (toasts.length === 0) return null;
  return (
    <div className="whisper-toasts" role="status" aria-live="polite">
      {toasts.map((x) => (
        <div key={x.pubkey} className="whisper-toast">
          <span className="whisper-toast-text">{t("voice.whisper.toast", { name: nameOf(x.pubkey) })}</span>
          {!x.live && (
            <span
              key={x.endedAt}
              className="whisper-toast-bar"
              style={{ animationDuration: `${WHISPER_TOAST_DRAIN_MS}ms`, animationDelay: `-${Math.max(0, now - x.endedAt!)}ms` }}
            />
          )}
        </div>
      ))}
    </div>
  );
}
