import { useCallback, useEffect, useMemo, useState } from "react";
import {
  parseOverrides,
  resolveKeybindings,
  serializeOverrides,
  type Binding,
  type KeybindAction,
  type KeybindOverrides,
  type Keybindings,
} from "./keybinds";

/** Where an app keeps the overrides: the synced setting `KEYBINDS_SETTING`. */
export interface KeybindStorage {
  read: () => string | null;
  write: (raw: string) => void;
  /** A fresher copy from elsewhere (the desktop's home hub), applied when it arrives. */
  pull?: () => Promise<string | null>;
}

export interface KeybindingsState {
  bindings: Keybindings;
  overrides: KeybindOverrides;
  /** A binding, or null to leave the action without one. */
  setBinding: (action: KeybindAction, binding: Binding | null) => void;
  /** Back to the default. */
  resetBinding: (action: KeybindAction) => void;
  resetAll: () => void;
}

export function useKeybindings(storage: KeybindStorage): KeybindingsState {
  const [overrides, setOverrides] = useState<KeybindOverrides>(() => parseOverrides(storage.read()));

  useEffect(() => {
    if (!storage.pull) return;
    let cancelled = false;
    storage.pull()
      .then((raw) => { if (!cancelled && raw !== null) setOverrides(parseOverrides(raw)); })
      .catch(() => { /* unreachable: keep the local copy */ });
    return () => { cancelled = true; };
  }, [storage]);

  const save = useCallback((next: KeybindOverrides) => {
    setOverrides(next);
    storage.write(serializeOverrides(next));
  }, [storage]);

  const setBinding = useCallback((action: KeybindAction, binding: Binding | null) => {
    save({ ...overrides, [action]: binding });
  }, [overrides, save]);

  const resetBinding = useCallback((action: KeybindAction) => {
    const { [action]: _gone, ...rest } = overrides;
    save(rest);
  }, [overrides, save]);

  const resetAll = useCallback(() => save({}), [save]);

  const bindings = useMemo(() => resolveKeybindings(overrides), [overrides]);
  return { bindings, overrides, setBinding, resetBinding, resetAll };
}
