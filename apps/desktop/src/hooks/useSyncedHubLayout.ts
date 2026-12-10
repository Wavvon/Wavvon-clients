import { useCallback, useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useHubLayout, parseLayout, type HubLayout } from "@wavvon/ui";

// The settings-map key web syncs the layout under (apps/web syncedSettings.ts).
const SYNCED_KEY = "wavvon.hubLayout";

/** The top bar's tab layout: per account in local storage, and synced through
 *  the prefs blob under the same key web uses, last writer wins. */
export function useSyncedHubLayout(accountId: string | null, hubIds: string[]) {
  const localKey = `${SYNCED_KEY}:${accountId ?? ""}`;
  const [layout, setLocal, replaceLocal] = useHubLayout(
    () => localStorage.getItem(localKey),
    useCallback((raw: string) => localStorage.setItem(localKey, raw), [localKey]),
    hubIds,
  );

  useEffect(() => {
    let cancelled = false;
    invoke<string | null>("synced_setting_get", { key: SYNCED_KEY })
      .then((raw) => { if (!cancelled && raw !== null) replaceLocal(parseLayout(raw)); })
      .catch(() => { /* home hub unreachable: keep the local layout */ });
    return () => { cancelled = true; };
  }, [replaceLocal]);

  // Dropped, not flushed, on unmount: App remounts on an account switch, and
  // the shell would sign the push as the account switched to.
  const pushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (pushTimerRef.current) clearTimeout(pushTimerRef.current); }, []);

  // Only the member's own edits are pushed, and what is pushed is the stored
  // layout, which keeps the hubs this device lacks (#685).
  const setLayout = useCallback((edited: HubLayout) => {
    const next = setLocal(edited);
    if (pushTimerRef.current) clearTimeout(pushTimerRef.current);
    pushTimerRef.current = setTimeout(() => {
      pushTimerRef.current = null;
      invoke("synced_setting_set", { key: SYNCED_KEY, value: JSON.stringify(next) })
        .catch(() => { /* kept locally; the next edit tries again */ });
    }, 1000);
  }, [setLocal]);

  return [layout, setLayout] as const;
}
