import { useEffect, useRef } from "react";

// The emoji shortcut opens the picker of the composer on screen. The apps own
// the shortcut and the shared composer owns the picker, so the composer
// registers here while it is mounted.
const listeners = new Set<() => void>();

/** Opens the emoji picker of the composer on screen. False when there is none,
 *  so the key goes on to the page. */
export function requestComposerEmoji(): boolean {
  const last = [...listeners].pop();
  if (!last) return false;
  last();
  return true;
}

/** Registers this picker for the shortcut while `enabled`. */
export function useComposerEmojiShortcut(open: () => void, enabled: boolean): void {
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => {
    if (!enabled) return;
    const fn = () => latest.current();
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }, [enabled]);
}
