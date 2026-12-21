import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { applyCrestChoice, CREST_CHOICE_KEY, loadCrestOptions, type CrestChoiceActions } from "@wavvon/ui";
import type { Hub } from "../types";

const patchMe = (hubUrl: string, body: { crest_hub_url: string }) =>
  invoke<void>("update_my_profile_on_hub", { hubUrl, profile: body });

/** This device's copy of the choice, per account: the synced settings live on
 *  the home hubs, and an account without one still wears and takes off a crest. */
const localKey = (memberKey: string) => `${CREST_CHOICE_KEY}:${memberKey}`;

/** The crest the hubs say this member wears, by the hub that gives it: what
 *  an earlier build or another client left on, which this device never saw. */
async function wornOnHubs(hubUrls: string[], memberKey: string): Promise<string | null> {
  for (const hubUrl of hubUrls) {
    const profile = await invoke<{ crest?: { hub_url?: string } | null }>("get_user_profile", { hubUrl, pubkey: memberKey }).catch(() => null);
    if (profile?.crest?.hub_url) return profile.crest.hub_url;
  }
  return null;
}

/** The choice synced through the home hubs, else what the hubs report as
 *  worn, else this device's own copy (a choice of none: no hub shows one). The
 *  hubs come before the copy, which a killed app may not have written. */
export async function readCrestChoice(memberKey: string, hubUrls: string[] = []): Promise<string | null> {
  const synced = await invoke<string | null>("synced_setting_get", { key: CREST_CHOICE_KEY }).catch(() => null);
  return synced ?? (await wornOnHubs(hubUrls, memberKey)) ?? localStorage.getItem(localKey(memberKey));
}

export function buildCrestChoiceActions(hubs: Hub[], memberKey: string): CrestChoiceActions {
  const urls = hubs.map((h) => h.hub_url);
  return {
    loadOptions: () => loadCrestOptions(urls, memberKey),
    getChoice: () => readCrestChoice(memberKey, urls),
    setChoice: async (url) => {
      localStorage.setItem(localKey(memberKey), url);
      await invoke("synced_setting_set", { key: CREST_CHOICE_KEY, value: url });
      await applyCrestChoice(urls, url, patchMe);
    },
  };
}

// A PATCH per hub per launch, since /me does not say what is worn.
/** Tells each newly connected hub the crest chosen in Settings, if one was. */
export function useApplySavedCrest(hubs: Hub[], memberKey: string | null): void {
  const applied = useRef(new Set<string>());
  useEffect(() => {
    if (!memberKey) return;
    const fresh = hubs.map((h) => h.hub_url).filter((u) => !applied.current.has(u));
    if (fresh.length === 0) return;
    fresh.forEach((u) => applied.current.add(u));
    void readCrestChoice(memberKey, hubs.map((h) => h.hub_url))
      .then((choice) => (choice === null ? undefined : applyCrestChoice(fresh, choice, patchMe)))
      .catch(() => {});
  }, [hubs, memberKey]);
}
