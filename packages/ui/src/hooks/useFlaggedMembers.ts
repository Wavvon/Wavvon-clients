import { useEffect, useState } from "react";
import type { BanlistFlag } from "../types";

export function groupFlagsBySubject(flags: BanlistFlag[]): Map<string, BanlistFlag[]> {
  const out = new Map<string, BanlistFlag[]>();
  for (const f of flags) out.set(f.subject_pubkey, [...(out.get(f.subject_pubkey) ?? []), f]);
  return out;
}

/** Pending soft-flag matches grouped by member. One request for the whole
 *  Members list: a pending flag already names the source and date, so rows
 *  need no per-member history call. */
export function useFlaggedMembers(
  list: ((status: "pending", cursor?: string) => Promise<BanlistFlag[]>) | undefined,
): Map<string, BanlistFlag[]> {
  const [flags, setFlags] = useState<Map<string, BanlistFlag[]>>(new Map());
  useEffect(() => {
    if (!list) return;
    let cancelled = false;
    // ponytail: first page only (hub max 200); a hub with more pending flags
    // leaves the rest unmarked here, still listed in the moderation tab.
    list("pending")
      .then((rows) => { if (!cancelled) setFlags(groupFlagsBySubject(rows)); })
      .catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!list]);
  return flags;
}
