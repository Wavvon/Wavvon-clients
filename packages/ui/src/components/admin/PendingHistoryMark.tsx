import { useEffect, useState } from "react";
import type { MemberHistoryEntry } from "../../types";
import { MemberHistoryMark } from "./MemberHistoryMark";

/** History mark for one approval-queue row. `load` is expected to be cached by
 *  the caller so re-opening the queue does not refetch. A failure shows nothing. */
export function PendingHistoryMark({ pubkey, load, hubName }: {
  pubkey: string;
  load: (pubkey: string) => Promise<MemberHistoryEntry[]>;
  hubName?: (pubkey: string) => string | undefined;
}) {
  const [entries, setEntries] = useState<MemberHistoryEntry[]>([]);
  useEffect(() => {
    let cancelled = false;
    load(pubkey).then((e) => { if (!cancelled) setEntries(e); }).catch(() => {});
    return () => { cancelled = true; };
  }, [pubkey, load]);
  return (
    <MemberHistoryMark
      entries={entries.map((e) => ({ source_hub_pubkey: e.source_hub_pubkey, at: e.added_at, reason: e.reason }))}
      hubName={hubName}
    />
  );
}
