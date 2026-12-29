import { useLayoutEffect, useSyncExternalStore } from "react";
import { applyStatusColours, DEFAULT_STATUS_COLOURS, parseStatusColours, serializeStatusColours, type StatusColours } from "@wavvon/ui";
import { getScoped, setScoped } from "./accountScope";

// The colour-vision layer (themes.md, "Status colours and colour vision"):
// account-scoped and in SYNCED_KEYS, since it is about the person, not the
// device.

const KEY = "wavvon.statusColours";
const EVENT = "wavvon:statuscolours";

let cachedRaw: string | null | undefined;
let cached: StatusColours = DEFAULT_STATUS_COLOURS;

function read(): StatusColours {
  let raw: string | null = null;
  try { raw = getScoped(KEY); } catch { /* storage unavailable: the theme's colours */ }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cached = parseStatusColours(raw);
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

function save(next: StatusColours): void {
  try { setScoped(KEY, serializeStatusColours(next)); } catch { /* kept for this session only */ }
  window.dispatchEvent(new Event(EVENT));
}

/** The saved choice, applied to the page while mounted, and a way to change it. */
export function useStatusColours(): { value: StatusColours; onChange: (next: StatusColours) => void } {
  const value = useSyncExternalStore(subscribe, read);
  useLayoutEffect(() => applyStatusColours(value), [value]);
  return { value, onChange: save };
}
