import { createContext, useContext, useEffect, type MutableRefObject } from "react";

export type CloseGuardRef = MutableRefObject<(() => boolean) | null>;

export const CloseGuardContext = createContext<CloseGuardRef | null>(null);

/**
 * The modal around a settings page closes on Escape and on a click outside, and
 * those do not pass through the page. The page registers its "refuse while
 * there are unsaved changes" check here, so that every way of closing asks
 * first. `refuse` returns true when closing must not go ahead.
 */
export function useCloseGuard(refuse: (() => boolean) | undefined) {
  const ref = useContext(CloseGuardContext);
  useEffect(() => {
    if (!ref || !refuse) return;
    ref.current = refuse;
    return () => { ref.current = null; };
  }, [ref, refuse]);
}
