import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { APPEARANCE_KEY, LANGUAGE_CHOICE_KEY } from "@wavvon/ui";

export const MENTION_PING_KEY = "wavvon.mentionPing";
export const VOICE_SOUNDS_KEY = "wavvon.voiceSounds";

// Settings the code that owns them keeps in local storage under the key and in
// the form web syncs them (apps/web syncedSettings.ts). Device-wide here, as
// the theme and the language are on web: with two identities, the one opened
// last decides.
const KEYS = [APPEARANCE_KEY, LANGUAGE_CHOICE_KEY, MENTION_PING_KEY, VOICE_SOUNDS_KEY];

/** How often a change made here is looked for, as on web. */
const POLL_MS = 5_000;

/** Each setting as it was last received or sent. One that differs at the next
 *  start was changed here just before the app closed. */
const SEEN_KEY = "wavvon.syncedLocalSeen";

function readSeen(): Record<string, string | null> {
  try { return JSON.parse(localStorage.getItem(SEEN_KEY) ?? "{}") as Record<string, string | null>; } catch { return {}; }
}

/** Brings these settings from the person's other devices, then sends the ones
 *  changed here until the returned function is called. `onPulled` gets each
 *  key whose value came from another device, already in local storage. */
export function syncLocal(onPulled: (key: string) => void): () => void {
  let live = true;
  // The value the home hubs are known to hold, or were last sent.
  const known = new Map<string, string | null>();
  const seen = readSeen();
  const know = (key: string, value: string | null) => {
    known.set(key, value);
    if (seen[key] === value) return;
    seen[key] = value;
    localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
  };
  const send = (key: string) => {
    const value = localStorage.getItem(key);
    if (value === null || value === known.get(key)) return;
    know(key, value);
    invoke("synced_setting_set", { key, value })
      .catch(() => { /* the shell keeps it as unsent and tries again */ });
  };
  void (async () => {
    for (const key of KEYS) {
      const before = localStorage.getItem(key);
      const changedHere = before !== null && key in seen && seen[key] !== before;
      const pulled = await invoke<string | null>("synced_setting_get", { key }).catch(() => undefined);
      if (!live) return;
      // Changed here before the app closed, or while it was asked: that is newer.
      const keepOurs = changedHere || localStorage.getItem(key) !== before;
      // No home hub answered: only a change made here is sent.
      if (pulled === undefined) know(key, changedHere ? seen[key] : before);
      else {
        if (pulled !== null && pulled !== before && !keepOurs) {
          localStorage.setItem(key, pulled);
          onPulled(key);
        }
        know(key, pulled);
      }
      send(key);
    }
  })();
  const timer = setInterval(() => { for (const key of known.keys()) send(key); }, POLL_MS);
  return () => { live = false; clearInterval(timer); };
}

export function useSyncedLocal(accountId: string | null, onPulled: (key: string) => void) {
  useEffect(() => {
    if (accountId) return syncLocal(onPulled);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId]);
}
