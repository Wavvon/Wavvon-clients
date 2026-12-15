import { setLanguage } from "@wavvon/i18n";
import { LANGUAGE_CHOICE_KEY } from "../../../languages/hubLanguages";

export async function chooseLanguage(id: string): Promise<void> {
  await setLanguage(id);
  try {
    localStorage.setItem(LANGUAGE_CHOICE_KEY, id);
  } catch {
    // private mode: the choice lasts for this page
  }
}
