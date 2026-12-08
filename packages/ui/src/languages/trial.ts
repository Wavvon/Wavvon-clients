import type { TFunction } from "i18next";
import i18n, {
  currentLanguageId,
  frozenTranslator,
  registerLanguagePack,
  setLanguage,
  unregisterLanguagePack,
} from "@wavvon/i18n";
import { loadLangPack } from "./langPack";

/** A pack worn in memory only, from the directory, until it is kept or dropped. */
export interface LangTrial {
  id: string;
  name: string;
  previousId: string;
  /** Speaks the language in use before the trial, whatever the pack replaced. */
  previousT: TFunction;
}

/** The pack passed the envelope check but every string was filtered out. */
export class EmptyPackError extends Error {}

export async function startLangTrial(bytes: Uint8Array, listingId: string): Promise<LangTrial> {
  const { manifest } = loadLangPack(bytes);
  const previousT = await frozenTranslator();
  const previousId = currentLanguageId();
  const id = `trial:${listingId}`;
  const pack = registerLanguagePack(id, manifest.code, manifest.name, manifest.strings);
  if (Object.keys(pack.strings).length === 0) {
    unregisterLanguagePack(id);
    throw new EmptyPackError();
  }
  await setLanguage(id);
  return { id, name: manifest.name, previousId, previousT };
}

/** Puts the previous language back and forgets the pack. */
export async function endLangTrial(trial: LangTrial): Promise<void> {
  await setLanguage(trial.previousId);
  unregisterLanguagePack(trial.id);
  i18n.emit("wavvonLanguagesChanged");
}
