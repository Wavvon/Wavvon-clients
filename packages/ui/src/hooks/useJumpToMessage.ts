import { useEffect, useState } from "react";
import { scrollToMessage } from "../utils/messageJump";

/** Goes to a message of the open channel, also one whose history is still
 *  loading or older than what is held: the pages in between are fetched. */
export function useJumpToMessage({
  channelId,
  items,
  loadUntil,
  closeSearch,
}: {
  channelId: string | null;
  items: { id: string }[];
  loadUntil: (id: string) => Promise<boolean>;
  /** The list shows search results instead of the history while searching. */
  closeSearch: () => void;
}): (id: string) => void {
  const [target, setTarget] = useState<string | null>(null);

  useEffect(() => setTarget(null), [channelId]);

  useEffect(() => {
    if (!target || items.length === 0) return;
    if (items.some((m) => m.id === target)) {
      const frame = requestAnimationFrame(() => {
        scrollToMessage(target);
        setTarget(null);
      });
      return () => cancelAnimationFrame(frame);
    }
    let stale = false;
    void loadUntil(target).then((found) => { if (!found && !stale) setTarget(null); });
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, items.length > 0, items.some((m) => m.id === target)]);

  return (id) => {
    if (scrollToMessage(id)) return;
    closeSearch();
    setTarget(id);
  };
}
