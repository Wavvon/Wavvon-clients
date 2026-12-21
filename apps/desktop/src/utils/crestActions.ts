import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { applyCrestChoice, CREST_CHOICE_KEY, loadCrestOptions, type CrestChoiceActions } from "@wavvon/ui";
import type { Hub } from "../types";

const patchMe = (hubUrl: string, body: { crest_hub_url: string }) =>
  invoke<void>("update_my_profile_on_hub", { hubUrl, profile: body });

/** This device's copy of the choice, per account: the synced settings live on
 *  the home hubs, and an account without one still wears and takes off a crest. */
const localKey = (memberKey: string) => `${CREST_CHOICE_KEY}:${memberKey}`;

/** The choice synced through the home hubs, else this device's own copy. */
export async function readCrestChoice(memberKey: string): Promise<string | null> {
  const synced = await invoke<string | null>("synced_setting_get", { key: CREST_CHOICE_KEY }).catch(() => null);
  return synced ?? localStorage.getItem(localKey(memberKey));
}

export function buildCrestChoiceActions(hubs: Hub[], memberKey: string): CrestChoiceActions {
  const urls = hubs.map((h) => h.hub_url);
  return {
    loadOptions: () => loadCrestOptions(urls, memberKey),
    getChoice: () => readCrestChoice(memberKey),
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
    void readCrestChoice(memberKey)
      .then((choice) => (choice === null ? undefined : applyCrestChoice(fresh, choice, patchMe)))
      .catch(() => {});
  }, [hubs, memberKey]);
}
