import { useCallback, useEffect, useRef, useState } from "react";
import { awaySummary, type AwaySummary, type HubNotification } from "../utils/activity";

/** How long the start waits for hubs to answer before it reports. A hub that
 *  answers later is left out rather than firing a second notification. */
export const AWAY_SETTLE_MS = 6000;
/** How often the client records that it is still running. */
const HEARTBEAT_MS = 60_000;

export interface AwaySummaryDeps {
  hubs: { hub_id: string }[];
  /** True once the hub can be asked and keeps notifications. */
  supports: (hubId: string) => boolean;
  fetchNotifications: (hubId: string) => Promise<HubNotification[]>;
  /** Where the last run is kept; null until the account is known. */
  storageKey: string | null;
  /** The text of the summary, already translated. */
  describe: (s: AwaySummary) => { title: string; body: string };
  onOpenActivity: () => void;
}

/** At start, what arrived since the client last ran. Shown as a system
 *  notification when the permission is granted; otherwise returned as
 *  `notice` for the in-app card. */
export function useAwaySummary(deps: AwaySummaryDeps) {
  const [notice, setNotice] = useState<AwaySummary | null>(null);
  const depsRef = useRef(deps);
  depsRef.current = deps;
  const sinceRef = useRef<number | null | undefined>(undefined);
  const rowsRef = useRef<HubNotification[][]>([]);
  const askedRef = useRef(new Set<string>());
  const doneRef = useRef(false);

  const { storageKey } = deps;
  useEffect(() => {
    if (!storageKey || sinceRef.current !== undefined) return;
    // The web client may reload itself once at startup, after the heartbeat
    // below has already moved the last run to now; the page session keeps the
    // value read before that reload until the summary has been worked out.
    const pendingKey = `${storageKey}:pending`;
    const pending = sessionStorage.getItem(pendingKey);
    const raw = Number(pending ?? localStorage.getItem(storageKey));
    sinceRef.current = Number.isFinite(raw) && raw > 0 ? raw : null;
    sessionStorage.setItem(pendingKey, String(sinceRef.current ?? 0));
    const beat = () => localStorage.setItem(storageKey, String(Date.now()));
    beat();
    const id = window.setInterval(beat, HEARTBEAT_MS);
    window.addEventListener("pagehide", beat);
    const settle = window.setTimeout(() => {
      doneRef.current = true;
      sessionStorage.removeItem(pendingKey);
      const since = sinceRef.current;
      if (since == null) return;
      const s = awaySummary(rowsRef.current, since);
      if (!s) return;
      const d = depsRef.current;
      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        try {
          const { title, body } = d.describe(s);
          const n = new Notification(title, { body });
          n.onclick = () => { window.focus(); depsRef.current.onOpenActivity(); n.close(); };
          return;
        } catch {
          // Some webviews refuse the constructor: fall through to the card.
        }
      }
      setNotice(s);
    }, AWAY_SETTLE_MS);
    return () => {
      window.clearInterval(id);
      window.clearTimeout(settle);
      window.removeEventListener("pagehide", beat);
    };
  }, [storageKey]);

  // Asks each hub once, as it becomes reachable within the settle window.
  useEffect(() => {
    if (!storageKey || doneRef.current) return;
    for (const h of deps.hubs) {
      if (askedRef.current.has(h.hub_id) || !deps.supports(h.hub_id)) continue;
      askedRef.current.add(h.hub_id);
      deps.fetchNotifications(h.hub_id)
        .then((rows) => { rowsRef.current = [...rowsRef.current, rows]; })
        // A hub still connecting is asked again, a second later at most.
        .catch(() => window.setTimeout(() => askedRef.current.delete(h.hub_id), 1000));
    }
  });

  return { notice, dismiss: useCallback(() => setNotice(null), []) };
}
