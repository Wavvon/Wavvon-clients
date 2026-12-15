import { useEffect, useState } from "react";
import { formatPubkey } from "@wavvon/core";

/** Where names come from: the roster, and a lookup for anyone not on it. */
export interface NameSource {
  known: Map<string, string>;
  lookup?: (pubkey: string) => Promise<string | null>;
}

/** Display names for public keys: the roster first, then `lookup` for anyone
 *  it lacks (a banned person, a moderator who left). A key nobody can name
 *  reads as the short key. */
export function useNames(keys: (string | null | undefined)[], { known, lookup }: NameSource): (pubkey: string) => string {
  const [found, setFound] = useState<Map<string, string>>(new Map());
  const missing = [...new Set(keys.filter((k): k is string => !!k && !known.has(k) && !found.has(k)))];
  const wanted = missing.join(",");
  useEffect(() => {
    if (!lookup || !wanted) return;
    let stale = false;
    for (const pk of wanted.split(",")) {
      lookup(pk).then(
        (name) => { if (!stale && name) setFound((m) => new Map(m).set(pk, name)); },
        () => {},
      );
    }
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted]);
  return (pk) => known.get(pk) || found.get(pk) || formatPubkey(pk);
}
