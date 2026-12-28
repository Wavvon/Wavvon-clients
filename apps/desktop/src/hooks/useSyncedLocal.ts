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

/** Brings these settings from the person's other devices, then sends the ones
 *  changed here until the returned function is called. `onPulled` gets each
 *  key whose value came from another device, already in local storage. */
export function syncLocal(onPulled: (key: string) => void): () => void {
  let live = true;
  // The value the home hubs are known to hold, or were last sent.
  const known = new Map<string, string | null>();
  const send = (key: string) => {
    const value = localStorage.getItem(key);
    if (value === null || value === known.get(key)) return;
    known.set(key, value);
    invoke("synced_setting_set", { key, value })
      .catch(() => { /* the shell keeps it as unsent and tries again */ });
  };
  void (async () => {
    for (const key of KEYS) {
      const before = localStorage.getItem(key);
      const pulled = await invoke<string | null>("synced_setting_get", { key }).catch(() => undefined);
      if (!live) return;
      // No home hub answered: only a change made from now on is sent.
      if (pulled === undefined) known.set(key, before);
      else {
        known.set(key, pulled);
        // Changed here while it was asked: that is newer.
        if (pulled !== null && pulled !== before && localStorage.getItem(key) === before) {
          localStorage.setItem(key, pulled);
          onPulled(key);
        }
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
