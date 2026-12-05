import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatPubkey } from "@wavvon/core";
import type { BlockEntry } from "@shared/types";
import type { BlockedRow } from "@wavvon/ui";
import { hubFetchAs, isNotMemberError } from "@platform";
import { getActiveAccountId, type IdentityRecord } from "@identity/index";

// The active account's blocked list lives in App state (it also drives live
// message filtering there) and is used as it is. Managing another account
// fetches and mutates its own copy — dm-blocks via hubFetchAs (session-bound,
// see platform/hubFetchAs.ts).
export function useAccountBlocks(
  account: IdentityRecord,
  activeBlocks: BlockEntry[],
  onUnblockActive: (pubkey: string) => void,
  knownNames: Record<string, string | null>,
) {
  const { t } = useTranslation();
  const isActive = account.id === getActiveAccountId();
  const [remote, setRemote] = useState<string[] | null>(null);
  const [notMember, setNotMember] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isActive) return;
    let cancelled = false;
    setRemote(null);
    setNotMember(false);
    setError(null);
    (async () => {
      try {
        const res = await hubFetchAs(account, "/identity/dm-blocks");
        const body = (await res.json()) as { pubkeys: string[] };
        if (!cancelled) setRemote(body.pubkeys);
      } catch (e) {
        if (cancelled) return;
        if (isNotMemberError(e)) setNotMember(true);
        else setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => { cancelled = true; };
  }, [account, isActive]);

  async function unblockRemote(pubkey: string) {
    if (!remote) return;
    const prev = remote;
    const next = remote.filter((p) => p !== pubkey);
    setRemote(next);
    try {
      await hubFetchAs(account, "/identity/dm-blocks", { method: "PUT", body: JSON.stringify({ pubkeys: next }) });
    } catch (e) {
      setRemote(prev);
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const entries: BlockEntry[] = isActive ? activeBlocks : (remote ?? []).map((p) => ({ pubkey: p, since: 0 }));
  const rows: BlockedRow[] = entries.map((b) => ({ pubkey: b.pubkey, name: knownNames[b.pubkey] || formatPubkey(b.pubkey), since: b.since }));

  return {
    rows,
    notMember: !isActive && notMember ? t("settings.account.not_member_notice", { label: account.account_label ?? t("settings.account.this_account_label") }) : null,
    error: isActive ? null : error,
    onUnblock: isActive ? onUnblockActive : unblockRemote,
  };
}
