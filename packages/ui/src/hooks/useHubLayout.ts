import { useCallback, useMemo, useRef, useState } from "react";
import { type HubLayout, mergeUnknownHubs, parseLayout, pruneLayout } from "../utils/hubLayout";

/** The member's tab layout, read once and saved on every change. Storage is
 *  the app's: it decides where and whether the value follows the account.
 *
 *  What is stored keeps the hubs this device does not have, since the layout
 *  is synced and another device may have them (#685); only the returned view
 *  is pruned. `update` takes an edited view, folds the hidden entries back in
 *  and answers the stored layout; `replace` takes a whole stored layout, as a
 *  pull from another device delivers it. */
export function useHubLayout(load: () => string | null, save: (raw: string) => void, hubIds: string[]) {
  const [full, setFull] = useState<HubLayout>(() => {
    try { return parseLayout(load()); } catch { return parseLayout(null); }
  });
  const fullRef = useRef(full);
  fullRef.current = full;

  const key = hubIds.join(",");
  // An empty list is a hub list not loaded yet, not a member with no hubs.
  const view = useMemo(
    () => (hubIds.length === 0 ? full : pruneLayout(full, hubIds)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [full, key],
  );

  const store = useCallback((next: HubLayout) => {
    fullRef.current = next;
    setFull(next);
    try { save(JSON.stringify(next)); } catch { /* not remembered */ }
  }, [save]);

  const update = useCallback((edited: HubLayout): HubLayout => {
    const next = hubIds.length === 0 ? edited : mergeUnknownHubs(fullRef.current, edited, hubIds);
    store(next);
    return next;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, key]);

  return [view, update, store] as const;
}
