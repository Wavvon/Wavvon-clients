import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { currentLanguageId, languageOptions } from "@wavvon/i18n";
import { chooseLanguage, HubLanguageNotice, LANGUAGE_CHOICE_KEY, shouldShowLanguageNotice, type HubLanguagesInfo } from "@wavvon/ui";
import { MULTI_HUB } from "../constants";

const seenKey = (hubUrl: string) => `wavvon_hub_languages_seen:${hubUrl}`;

function read(key: string): boolean {
  try {
    return localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
}

/** The hub build's notice for a newcomer, from the packs the served hub lists:
 *  mounted at the root so it shows on the landing, before any session. */
export function HubLanguageNoticeContainer({ packs }: { packs: HubLanguagesInfo["packs"] }) {
  const { i18n } = useTranslation();
  const [, setTick] = useState(0);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  useEffect(() => {
    const bump = () => setTick((n) => n + 1);
    i18n.on("wavvonLanguagesChanged", bump);
    return () => {
      i18n.off("wavvonLanguagesChanged", bump);
    };
  }, [i18n]);

  if (MULTI_HUB || packs.length === 0) return null;

  const key = seenKey(window.location.origin);
  const hubPacks = new Set(packs.map((p) => `hub:${p.sha256}`));
  const offered = languageOptions()
    .filter((o) => o.source === "hub" && hubPacks.has(o.id) && o.id !== currentLanguageId())
    .map((o) => ({ id: o.id, name: o.label }));
  if (!shouldShowLanguageNotice({ offered, chosen: read(LANGUAGE_CHOICE_KEY), dismissed: dismissedKey === key || read(key) })) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(key, "1");
    } catch {
      // private mode: dismissed for this page only
    }
    setDismissedKey(key);
  };
  return (
    <HubLanguageNotice
      offered={offered}
      onChoose={(id) => {
        void chooseLanguage(id);
        dismiss();
      }}
      onDismiss={dismiss}
    />
  );
}
