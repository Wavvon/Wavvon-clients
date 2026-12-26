import { useEffect, useRef, useState } from "react";
import { restorePersistedHubs, listHubs, getActiveHubId, getSession, loadSavedHubs, onOwnHomeHubs } from "@platform";
import { startPrefsSync } from "../utils/prefsSync";
import { startIdentityLayer } from "../platform/identityStatus";

type WsHandlers = Parameters<typeof restorePersistedHubs>[0];

// One reload per page the user loads is enough to let pulled settings (the
// language, the list of hubs) take hold. The page that reload brings up finds
// the flag and does not reload again, so a pull that somehow keeps reporting
// changes cannot loop.
const PREFS_RELOAD_FLAG = "wavvon.prefsReloaded";
let mayReload = sessionStorage.getItem(PREFS_RELOAD_FLAG) === null;
sessionStorage.removeItem(PREFS_RELOAD_FLAG);

/** Hub restore on startup, once the identity is ready. Returns `hubsRestored`
 *  so the path-invite effect can tell "restored, and this is what we've got"
 *  apart from "not yet run". */
export function useHubRestore({
  ready, stableHandlers, setHubs, setActiveHubIdState, loadHubData, offerReinstalledHubs, setHomeHubUrl, hubCount,
}: {
  ready: "checking" | "setup" | "ok";
  /** Saved hubs now; the first one added starts a sync that had none to use. */
  hubCount: number;
  stableHandlers: WsHandlers;
  setHubs: (hubs: ReturnType<typeof listHubs>) => void;
  setActiveHubIdState: (id: string | null) => void;
  loadHubData: () => Promise<void>;
  offerReinstalledHubs: () => Promise<void>;
  setHomeHubUrl: (url: string) => void;
}) {
  const [hubsRestored, setHubsRestored] = useState(false);
  const prefsSyncRef = useRef<Awaited<ReturnType<typeof startPrefsSync>>>(null);
  const prefsSyncStarting = useRef(false);
  const unmounted = useRef(false);

  // Cross-device settings (docs/docs/home-hub.md "Prefs blob"). It needs a
  // hub to read and write through. Language and theme are read once at boot,
  // so a pull that actually changed something only takes effect after a
  // reload — done once per load, and the steady state reports no change, so
  // it cannot loop.
  function ensurePrefsSync() {
    if (prefsSyncRef.current || prefsSyncStarting.current) return;
    prefsSyncStarting.current = true;
    startPrefsSync(() => {
      if (mayReload) {
        mayReload = false;
        sessionStorage.setItem(PREFS_RELOAD_FLAG, "1");
        window.location.reload();
      }
    })
      .then((handle) => {
        // An account switch can unmount before the pull resolves; without
        // this the poll would outlive the App that started it.
        if (unmounted.current) handle?.stop();
        else prefsSyncRef.current = handle;
      })
      .catch(() => { /* offline, or nothing published yet */ })
      .finally(() => { prefsSyncStarting.current = false; });
  }

  // A browser with no saved hub had nothing to sync through at startup: the
  // first hub added in this session starts it (#686), so the hub list and
  // settings from the other devices arrive without a reload.
  useEffect(() => {
    if (hubsRestored && hubCount > 0) ensurePrefsSync();
  }, [hubsRestored, hubCount]);

  // Settings sync through the home hubs, and nothing picks one: the sync that
  // found none at startup starts once the user chooses one.
  useEffect(() => onOwnHomeHubs((hubs) => { if (hubs.length) ensurePrefsSync(); }), []);

  useEffect(() => {
    if (ready !== "ok") return;
    let cancelled = false;
    unmounted.current = false;
    async function restore() {
      const list = await restorePersistedHubs(stableHandlers);
      setHubs(list);
      for (const h of list) if (getSession(h.hub_id)?.refusal) stableHandlers.onRefused?.(h.hub_id);
      void offerReinstalledHubs();
      const id = getActiveHubId();
      if (id) {
        setActiveHubIdState(id);
        await loadHubData();
      }
      void startIdentityLayer();
      // The path-invite effect needs "restored, and this is what we've
      // got" — hubs.length alone cannot tell that apart from "not yet run".
      setHubsRestored(true);
      const globalHomeHub = window.__WAVVON_HOME_HUB__;
      if (typeof globalHomeHub === "string" && globalHomeHub.trim() && loadSavedHubs().length === 0) {
        setHomeHubUrl(globalHomeHub.trim());
      }
      if (!cancelled) ensurePrefsSync();
    }
    void restore();
    return () => {
      cancelled = true;
      unmounted.current = true;
      prefsSyncRef.current?.stop();
      prefsSyncRef.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  return hubsRestored;
}
