import { useEffect, useRef } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { TFunction } from "i18next";
import { hasRecoveryDraft, mayQuit, onRecoveryDraft } from "@wavvon/ui";

/** Closing the window asks first while a recovery setup is not signed. The
 *  close is taken over only for as long as there is one: a handler left on
 *  would keep the window open whenever the page is stuck. */
export function useAskBeforeQuit(t: TFunction): void {
  const latest = useRef(t);
  latest.current = t;
  useEffect(() => {
    let release: Promise<() => void> | null = null;
    let asking = false;
    const follow = () => {
      if (hasRecoveryDraft() === !!release) return;
      if (release) {
        void release.then((off) => off());
        release = null;
        return;
      }
      release = getCurrentWindow().onCloseRequested(async (e) => {
        e.preventDefault();
        if (asking) return;
        asking = true;
        const quit = await mayQuit(latest.current);
        asking = false;
        if (quit) await getCurrentWindow().destroy();
      });
    };
    follow();
    const stop = onRecoveryDraft(follow);
    return () => {
      stop();
      void release?.then((off) => off());
    };
  }, []);
}
