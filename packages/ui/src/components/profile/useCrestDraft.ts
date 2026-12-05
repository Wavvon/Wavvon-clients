import { useEffect, useState } from "react";
import type { WornCrest } from "../../types";
import { useDraftSection } from "../settings/SettingsDraft";

export interface CrestChoiceActions {
  /** The crests this member could wear, one per hub that gives one. */
  loadOptions: () => Promise<WornCrest[]>;
  /** The chosen hub's URL, "" for none, null when never chosen. */
  getChoice: () => Promise<string | null>;
  /** Stores the choice and tells every hub that shows crests. */
  setChoice: (hubUrl: string) => Promise<void>;
}

export interface CrestDraft {
  options: WornCrest[];
  choice: string;
  setChoice: (hubUrl: string) => void;
}

/** Which hub's crest to wear everywhere (hub-crest.md): one synced choice,
 *  kept as a draft until the page's Save. Null until the options are known. */
export function useCrestDraft(actions: CrestChoiceActions | undefined, enabled: boolean): CrestDraft | null {
  const [options, setOptions] = useState<WornCrest[] | null>(null);
  const [saved, setSaved] = useState("");
  const [choice, setChoice] = useState("");

  useEffect(() => {
    setOptions(null);
    if (!actions || !enabled) return;
    let live = true;
    void Promise.all([actions.loadOptions(), actions.getChoice()])
      .then(([o, c]) => {
        if (!live) return;
        setOptions(o);
        setSaved(c ?? "");
        setChoice(c ?? "");
      })
      .catch(() => { /* no hub answered: no crest chip */ });
    return () => { live = false; };
  }, [actions, enabled]);

  useDraftSection(
    "profile-crest",
    options !== null && choice !== saved,
    async () => {
      await actions!.setChoice(choice);
      setSaved(choice);
    },
    () => setChoice(saved),
  );

  return options ? { options, choice, setChoice } : null;
}
