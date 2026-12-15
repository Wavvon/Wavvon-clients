export interface OfferedLanguage {
  id: string;
  name: string;
}

/** The hub build's one-time "this hub also offers" notice: only while the hub
 *  has packs the user has not taken, and never after a language was chosen
 *  (anywhere) or the notice was dismissed. */
export function shouldShowLanguageNotice(state: {
  offered: readonly OfferedLanguage[];
  chosen: boolean;
  dismissed: boolean;
}): boolean {
  return state.offered.length > 0 && !state.chosen && !state.dismissed;
}
