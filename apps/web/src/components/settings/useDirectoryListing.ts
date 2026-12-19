import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { DirectoryError } from "@wavvon/sdk";
import type { IdentityListingDoc } from "@wavvon/core";
import type { DirectoryActions } from "@wavvon/ui";
import type { IdentityRecord } from "@identity/index";
import { asHubApiError, fetchWithTimeout, getHomeHubDesignation } from "@platform";

async function failure(res: Response): Promise<Error> {
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  return new Error(body?.error ?? `HTTP ${res.status}`);
}

async function asked<T>(directory: string, run: () => Promise<T>): Promise<T> {
  try {
    return await asHubApiError(directory, run);
  } catch (e) {
    throw e instanceof DirectoryError ? new Error(e.reason || `HTTP ${e.status}`) : e;
  }
}

/** The invite-directory listing of `account`, routed to its first home hub.
 *  Null until the home hub is known.
 *
 *  A listing is signed by the key its URL names, and an identity id is the
 *  public half of a genesis key that no longer exists (identity-control.md
 *  §3): until the directory takes a controller signature with the chain,
 *  publishing is off with that reason, and an existing listing still reads. */
export function useDirectoryListing(account: IdentityRecord, directoryUrl: string | null) {
  const { t } = useTranslation();
  const pubkey = account.id;
  const [homeHub, setHomeHub] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (!directoryUrl) return;
    let cancelled = false;
    setHomeHub(undefined);
    getHomeHubDesignation(pubkey)
      .then((d) => { if (!cancelled) setHomeHub(d?.hubs[0] ?? null); })
      .catch(() => { if (!cancelled) setHomeHub(null); });
    return () => { cancelled = true; };
  }, [pubkey, directoryUrl]);

  return useMemo(() => {
    if (!directoryUrl || homeHub === undefined) return null;
    const base = directoryUrl.replace(/\/+$/, "");
    const url = `${base}/api/identities/${pubkey}`;
    const load = async (): Promise<IdentityListingDoc | null> => {
      const res = await fetchWithTimeout(url);
      if (res.status === 404) return null;
      if (!res.ok) throw await failure(res);
      return ((await res.json()) as { doc: IdentityListingDoc }).doc;
    };
    const unavailable = async () => {
      await asked(base, () => Promise.reject(new Error(t("findable.unavailable"))));
    };
    const actions: DirectoryActions = { load, publish: unavailable, unpublish: unavailable };
    const disabledReason = !homeHub ? t("findable.no_home_hub") : t("findable.unavailable");
    return { actions, homeHub, disabledReason };
  }, [directoryUrl, homeHub, pubkey, t]);
}
