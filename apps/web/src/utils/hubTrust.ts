import { useCallback, useSyncExternalStore } from "react";
import { EMPTY_HUB_TRUST, markHub, parseHubTrust, serializeHubTrust, type HubMark, type HubStanding, type HubTrust } from "@wavvon/ui";
import { getScoped, setScoped } from "./accountScope";

// The viewer's trusted and distrusted hubs (decisions.md, "A profile says
// which hubs its badges come from, and you mark hubs trusted or distrusted").
// Account-scoped and in SYNCED_KEYS, so the lists follow the identity: whom
// you trust is a choice about yourself. One store, because a badge marked on
// a profile card has to show in Settings › Privacy at once, and the other way.

const KEY = "wavvon.hubTrust";
const EVENT = "wavvon:hubtrust";

let cachedRaw: string | null | undefined;
let cached: HubTrust = EMPTY_HUB_TRUST;

function read(): HubTrust {
  let raw: string | null = null;
  try { raw = getScoped(KEY); } catch { /* storage unavailable: no lists */ }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cached = parseHubTrust(raw);
  }
  return cached;
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function saveHubTrust(trust: HubTrust): void {
  try {
    setScoped(KEY, serializeHubTrust(trust));
  } catch {
    // Storage unavailable: the lists are a preference, and rendering falls
    // back to unmarked badges, the truthful answer when nothing was kept.
  }
  window.dispatchEvent(new Event(EVENT));
}

/** The lists, and a way to put a hub on one of them or on neither. */
export function useHubTrust(): { trust: HubTrust; setTrust: (t: HubTrust) => void; mark: (hub: HubMark, standing: HubStanding | null) => void } {
  const trust = useSyncExternalStore(subscribe, read);
  const mark = useCallback((hub: HubMark, standing: HubStanding | null) => saveHubTrust(markHub(read(), hub, standing)), []);
  return { trust, setTrust: saveHubTrust, mark };
}
