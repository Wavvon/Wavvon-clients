import type { TFunction } from "i18next";

/** Where a guardian is kept, as the wizard offers it. Saved by its name here,
 *  never in the words of the language it was chosen in. */
export const PLACE_KEY = {
  password_manager: "identity.wizard.place.password_manager",
  // Saved when the only choice was "This phone", whatever it was picked on.
  this_phone: "identity.wizard.place.my_phone",
  paper: "identity.wizard.place.paper",
  hardware_key: "identity.wizard.place.hardware_key",
  elsewhere: "identity.wizard.place.elsewhere",
} as const;

export type GuardianPlace = keyof typeof PLACE_KEY;

const DEVICE = /^device:[^:]*:(.*)$/s;
const DEVICE_TAG_KEY = "wavvon.guardianDevice";

/** This device as a place. The other devices read it too, so it is saved by
 *  name, and with a tag of its own: two devices can have the same name. */
export function thisDevicePlace(deviceLabel: string): string {
  let tag = localStorage.getItem(DEVICE_TAG_KEY);
  if (!tag) {
    tag = crypto.randomUUID().slice(0, 8);
    localStorage.setItem(DEVICE_TAG_KEY, tag);
  }
  return `device:${tag}:${deviceLabel}`;
}

/** The app runs on a phone, where "My phone" would be this device again. */
export const onPhone = (ua: string = navigator.userAgent) => /Mobi|Android|iPhone/i.test(ua);

/** A saved place in the reader's language; one the user typed as they wrote it. */
export function placeText(t: TFunction, place: string): string {
  const device = DEVICE.exec(place);
  if (device) return device[1] || t("identity.recovery_banner.unknown_device");
  return place in PLACE_KEY ? t(PLACE_KEY[place as GuardianPlace]) : place;
}
