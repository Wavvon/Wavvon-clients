import { useEffect, useState } from "react";
import { loadHiddenBadgeSet, saveHiddenBadgeSet } from "../../utils/hiddenBadges";
import { useDraftSection } from "../settings/SettingsDraft";

/** Which earned badges the card hides, kept as a draft until the page's Save. */
export function useHiddenBadges(accountId: string) {
  const [saved, setSaved] = useState<Set<string>>(() => loadHiddenBadgeSet(accountId));
  const [hidden, setHidden] = useState<Set<string>>(saved);

  useEffect(() => {
    const loaded = loadHiddenBadgeSet(accountId);
    setSaved(loaded);
    setHidden(loaded);
  }, [accountId]);

  const changes = [...hidden].filter((s) => !saved.has(s)).length + [...saved].filter((s) => !hidden.has(s)).length;

  useDraftSection(
    "profile-badges",
    changes,
    async () => {
      saveHiddenBadgeSet(hidden, accountId);
      setSaved(hidden);
    },
    () => setHidden(saved),
  );

  function toggle(signature: string) {
    setHidden((prev) => {
      const next = new Set(prev);
      if (!next.delete(signature)) next.add(signature);
      return next;
    });
  }

  return { hidden, toggle };
}
