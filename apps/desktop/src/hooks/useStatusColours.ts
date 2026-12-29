import { useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { applyStatusColours, DEFAULT_STATUS_COLOURS, parseStatusColours, serializeStatusColours, type StatusColours } from "@wavvon/ui";

// The colour-vision layer, per account in local storage and synced through
// the prefs blob's settings map under the key web uses (apps/web
// syncedSettings.ts). One store for the account App is mounted for.
const SYNCED_KEY = "wavvon.statusColours";

let localKey = SYNCED_KEY;
let cached: StatusColours = DEFAULT_STATUS_COLOURS;
const listeners = new Set<() => void>();

function publish(raw: string | null) {
  cached = parseStatusColours(raw);
  listeners.forEach((l) => l());
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

function save(next: StatusColours) {
  const raw = serializeStatusColours(next);
  try { localStorage.setItem(localKey, raw); } catch { /* kept in memory for this session */ }
  publish(raw);
  invoke("synced_setting_set", { key: SYNCED_KEY, value: raw })
    .catch(() => { /* kept locally; the next change tries again */ });
}

/** Loads the choice for this account and keeps the page painted with it. Call once, in App. */
export function useStatusColoursSync(accountId: string | null) {
  useEffect(() => {
    localKey = `${SYNCED_KEY}:${accountId ?? ""}`;
    publish(localStorage.getItem(localKey));
    let cancelled = false;
    invoke<string | null>("synced_setting_get", { key: SYNCED_KEY })
      .then((remote) => {
        if (cancelled || remote === null) return;
        localStorage.setItem(localKey, remote);
        publish(remote);
      })
      .catch(() => { /* home hub unreachable: keep the local choice */ });
    return () => { cancelled = true; };
  }, [accountId]);
  const value = useSyncExternalStore(subscribe, () => cached);
  useLayoutEffect(() => applyStatusColours(value), [value]);
}

export function useStatusColours(): { value: StatusColours; onChange: (next: StatusColours) => void } {
  return { value: useSyncExternalStore(subscribe, () => cached), onChange: save };
}
