import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { User, UserProfile } from "../types";

export interface FormerMembersApi {
  isFormer: (pubkey: string) => boolean;
  check: (pubkey: string) => void;
}

const NONE: FormerMembersApi = { isFormer: () => false, check: () => {} };

export const FormerMembersContext = createContext<FormerMembersApi>(NONE);

/** Keys worth a profile lookup: not in the loaded roster and not yet asked.
 *  The roster can be partial (paged, capped), so absence alone never marks
 *  anyone former; only the hub's `former_member: true` does. */
export function pubkeysToCheck(pubkeys: string[], roster: ReadonlySet<string>, asked: ReadonlySet<string>): string[] {
  return pubkeys.filter((p) => !roster.has(p) && !asked.has(p));
}

interface Deps {
  enabled: boolean;
  hubId: string | null;
  users: User[];
  getProfile: (pubkey: string) => Promise<UserProfile>;
}

export function useFormerMembersState({ enabled, hubId, users, getProfile }: Deps): FormerMembersApi {
  const [found, setFound] = useState<{ hubId: string | null; keys: ReadonlySet<string> }>({ hubId, keys: new Set() });
  const asked = useRef<{ hubId: string | null; keys: Set<string> }>({ hubId, keys: new Set() });
  const roster = useMemo(() => new Set(users.map((u) => u.public_key)), [users]);
  const rosterRef = useRef(roster);
  rosterRef.current = roster;
  const getProfileRef = useRef(getProfile);
  getProfileRef.current = getProfile;

  const rosterLoaded = roster.size > 0;

  const check = useCallback((pubkey: string) => {
    if (!enabled) return;
    if (asked.current.hubId !== hubId) asked.current = { hubId, keys: new Set() };
    // An empty roster means "not loaded yet", not "everyone is a stranger".
    if (!rosterLoaded) return;
    if (pubkeysToCheck([pubkey], rosterRef.current, asked.current.keys).length === 0) return;
    const keys = asked.current.keys;
    keys.add(pubkey);
    getProfileRef.current(pubkey)
      .then((p) => {
        if (p.former_member !== true) return;
        setFound((prev) => ({ hubId, keys: new Set(prev.hubId === hubId ? prev.keys : []).add(pubkey) }));
      })
      .catch(() => { keys.delete(pubkey); });
  }, [enabled, hubId, rosterLoaded]);

  return useMemo(() => ({
    isFormer: (pubkey) => enabled && found.hubId === hubId && found.keys.has(pubkey) && !roster.has(pubkey),
    check,
  }), [enabled, found, hubId, roster, check]);
}

/** True once the hub has confirmed `pubkey` is a former member. Asks lazily,
 *  once per key per hub. Always false outside a provider. */
export function useFormerMember(pubkey: string | null | undefined): boolean {
  const { check, isFormer } = useContext(FormerMembersContext);
  useEffect(() => {
    if (pubkey) check(pubkey);
  }, [pubkey, check]);
  return !!pubkey && isFormer(pubkey);
}
