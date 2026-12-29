import { useCallback, useEffect, useRef } from "react";

interface Named { public_key: string; display_name?: string | null }

/** The name of someone met here: a member, or anyone a voice room has held,
 *  who may be an ally's member and gone by now. */
export function useNameOf(users: Named[], rooms: Record<string, Named[]>): (publicKey: string) => string {
  const seen = useRef(new Map<string, string>());
  useEffect(() => {
    for (const p of Object.values(rooms).flat()) if (p.display_name) seen.current.set(p.public_key, p.display_name);
  }, [rooms]);
  return useCallback((pk: string) => users.find((u) => u.public_key === pk)?.display_name
    || Object.values(rooms).flat().find((p) => p.public_key === pk)?.display_name
    || seen.current.get(pk)
    || pk.slice(0, 8), [users, rooms]);
}
