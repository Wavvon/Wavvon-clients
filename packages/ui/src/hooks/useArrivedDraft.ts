import { useEffect } from "react";
import { sendIds } from "@wavvon/core";

/** Empties a box whose text failed to go and is among the messages after all:
 *  only the answer was lost, and Enter would be about a message already there.
 *  Files still in the box keep it as it is. */
export function useArrivedDraft(place: string | null, text: string, items: { id: string }[], files: number, clear: () => void) {
  useEffect(() => {
    if (!place || files > 0 || !sendIds.arrived(place, text, items)) return;
    sendIds.forget(place);
    clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place, text, items, files]);
}
