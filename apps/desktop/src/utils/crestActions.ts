import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { applyCrestChoice, CREST_CHOICE_KEY, loadCrestOptions, type CrestChoiceActions, type GetJson } from "@wavvon/ui";
import type { Hub } from "../types";

// The crest routes read here are public, so a plain fetch serves them.
export const getJson: GetJson = (url) =>
  fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);

const patchMe = (hubUrl: string, body: { crest_hub_url: string }) =>
  invoke<void>("update_my_profile_on_hub", { hubUrl, profile: body });

const getChoice = () => invoke<string | null>("synced_setting_get", { key: CREST_CHOICE_KEY });

export function buildCrestChoiceActions(hubs: Hub[], memberKey: string): CrestChoiceActions {
  const urls = hubs.map((h) => h.hub_url);
  return {
    loadOptions: () => loadCrestOptions(urls, memberKey, getJson),
    getChoice,
    setChoice: async (url) => {
      await invoke("synced_setting_set", { key: CREST_CHOICE_KEY, value: url });
      await applyCrestChoice(urls, url, getJson, patchMe);
    },
  };
}

// ponytail: a PATCH per hub per launch, since /me does not say what is worn.
/** Tells each newly connected hub the crest chosen in Settings, if one was. */
export function useApplySavedCrest(hubs: Hub[]): void {
  const applied = useRef(new Set<string>());
  useEffect(() => {
    const fresh = hubs.map((h) => h.hub_url).filter((u) => !applied.current.has(u));
    if (fresh.length === 0) return;
    fresh.forEach((u) => applied.current.add(u));
    void getChoice()
      .then((choice) => (choice === null ? undefined : applyCrestChoice(fresh, choice, getJson, patchMe)))
      .catch(() => {});
  }, [hubs]);
}
