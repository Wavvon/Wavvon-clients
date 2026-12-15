import { useCallback, useEffect, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { EMPTY_HUB_TRUST, markHub, parseHubTrust, serializeHubTrust, type HubMark, type HubStanding, type HubTrust } from "@wavvon/ui";

// The viewer's trusted and distrusted hubs: per account in local storage, and
// synced through the prefs blob's settings map under the key web uses
// (apps/web syncedSettings.ts). One store for the account App is mounted for
// (App remounts on an account switch), because a badge marked on a profile
// card has to show in Settings › Privacy at once, and the other way.
const SYNCED_KEY = "wavvon.hubTrust";

let localKey = SYNCED_KEY;
let cached: HubTrust = EMPTY_HUB_TRUST;
const listeners = new Set<() => void>();

function publish(raw: string | null) {
  cached = parseHubTrust(raw);
  listeners.forEach((l) => l());
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

function save(trust: HubTrust) {
  const raw = serializeHubTrust(trust);
  try { localStorage.setItem(localKey, raw); } catch { /* kept in memory for this session */ }
  publish(raw);
  invoke("synced_setting_set", { key: SYNCED_KEY, value: raw })
    .catch(() => { /* kept locally; the next change tries again */ });
}

/** Loads the lists for this account, from local storage and then the home hub. Call once, in App. */
export function useHubTrustSync(accountId: string | null) {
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
      .catch(() => { /* home hub unreachable: keep the local lists */ });
    return () => { cancelled = true; };
  }, [accountId]);
}

/** The lists, and a way to put a hub on one of them or on neither. */
export function useHubTrust(): { trust: HubTrust; setTrust: (t: HubTrust) => void; mark: (hub: HubMark, standing: HubStanding | null) => void } {
  const trust = useSyncExternalStore(subscribe, () => cached);
  const mark = useCallback((hub: HubMark, standing: HubStanding | null) => save(markHub(cached, hub, standing)), []);
  return { trust, setTrust: save, mark };
}
