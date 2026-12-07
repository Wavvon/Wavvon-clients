import { useEffect } from "react";
import { applyHubLanguages } from "@wavvon/ui";
import { fetchWithTimeout, getSession } from "@platform";
import { MULTI_HUB } from "../constants";

/** Offer the open hub's language packs (`hub.languages`) in the language
 *  list. No hub picks the language. */
export function useActiveHubLanguages(activeHubId: string | null): void {
  const session = activeHubId ? getSession(activeHubId) : undefined;
  const hubUrl = session?.hub_url ?? null;
  const languages = session?.capabilities?.includes("hub.languages") ? session.languages ?? null : null;
  const key = JSON.stringify(languages);
  useEffect(() => {
    // No session yet: keep what was primed before mount (the hub build's
    // own hub stays offered on the landing, where there never is one).
    if ((activeHubId || !MULTI_HUB) && !hubUrl) return;
    void applyHubLanguages(hubUrl, JSON.parse(key), (url) => fetchWithTimeout(url));
  }, [activeHubId, hubUrl, key]);
}
