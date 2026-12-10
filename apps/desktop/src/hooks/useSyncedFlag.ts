import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

/** A boolean view preference kept per account in local storage and synced
 *  through the prefs blob's settings map under the same key web uses
 *  (apps/web syncedSettings.ts), stored as "true"/"false" like web. */
export function useSyncedFlag(accountId: string | null, key: string) {
  const localKey = `${key}:${accountId ?? ""}`;
  const [value, setValue] = useState(() => localStorage.getItem(localKey) === "true");
  const valueRef = useRef(value);
  valueRef.current = value;

  useEffect(() => {
    setValue(localStorage.getItem(localKey) === "true");
    let cancelled = false;
    invoke<string | null>("synced_setting_get", { key })
      .then((raw) => {
        if (cancelled || raw === null) return;
        localStorage.setItem(localKey, raw);
        setValue(raw === "true");
      })
      .catch(() => { /* home hub unreachable: keep the local value */ });
    return () => { cancelled = true; };
  }, [key, localKey]);

  const set = useCallback((next: boolean | ((prev: boolean) => boolean)) => {
    const v = typeof next === "function" ? next(valueRef.current) : next;
    valueRef.current = v;
    setValue(v);
    const raw = String(v);
    localStorage.setItem(localKey, raw);
    invoke("synced_setting_set", { key, value: raw })
      .catch(() => { /* kept locally; the next change tries again */ });
  }, [key, localKey]);

  return [value, set] as const;
}
