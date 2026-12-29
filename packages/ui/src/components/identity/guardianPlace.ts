import type { TFunction } from "i18next";

/** Where a guardian is kept, as the wizard offers it. Saved by its name here,
 *  never in the words of the language it was chosen in. */
export const PLACE_KEY = {
  password_manager: "identity.wizard.place.password_manager",
  this_phone: "identity.wizard.place.this_phone",
  paper: "identity.wizard.place.paper",
  hardware_key: "identity.wizard.place.hardware_key",
  elsewhere: "identity.wizard.place.elsewhere",
} as const;

export type GuardianPlace = keyof typeof PLACE_KEY;

/** A saved place in the reader's language; one the user typed as they wrote it. */
export function placeText(t: TFunction, place: string): string {
  return place in PLACE_KEY ? t(PLACE_KEY[place as GuardianPlace]) : place;
}
