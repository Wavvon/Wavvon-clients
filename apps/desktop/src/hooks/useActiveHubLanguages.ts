import { useEffect } from "react";
import { applyHubLanguages } from "@wavvon/ui";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { useHubInfo } from "./useHubCapabilities";

/** Offer the open hub's language packs (`hub.languages`) in the language
 *  list while that hub is open. No hub picks the language. */
export function useActiveHubLanguages(hubUrl: string | null): void {
  const { capabilities, languages } = useHubInfo(hubUrl);
  const key = JSON.stringify(capabilities.includes("hub.languages") ? languages ?? null : null);
  useEffect(() => {
    void applyHubLanguages(hubUrl, JSON.parse(key), (url) => fetchWithTimeout(url));
  }, [hubUrl, key]);
}
