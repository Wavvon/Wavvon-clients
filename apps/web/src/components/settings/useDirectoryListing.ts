import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { DirectoryError, identityFromSeed, publishListing, unpublishListing } from "@wavvon/sdk";
import type { IdentityListingDoc } from "@wavvon/core";
import type { DirectoryActions } from "@wavvon/ui";
import { holdsMasterSeed, masterPubkeyOf, masterSeedHex, type IdentityRecord } from "@identity/index";
import { asHubApiError, fetchWithTimeout, getHomeHubDesignation } from "@platform";
import { SESSION_RETRY } from "../../platform/hubClients";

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

/** The invite-directory listing of `account`, signed with its master key and
 *  routed to its first home hub. Null until the home hub is known. */
export function useDirectoryListing(account: IdentityRecord, directoryUrl: string | null) {
  const { t } = useTranslation();
  const pubkey = useMemo(() => masterPubkeyOf(account), [account]);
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
    const directory = { directory: base, retry: SESSION_RETRY };
    const signer = () => identityFromSeed(masterSeedHex(account.seed_hex));
    const actions: DirectoryActions = {
      load,
      publish: async (fields) => {
        await asked(base, () =>
          publishListing(signer(), { ...fields, kind: "person", contact: { home_hub: homeHub! } }, directory));
      },
      unpublish: async () => {
        await asked(base, () => unpublishListing(signer(), directory));
      },
    };
    const disabledReason = !holdsMasterSeed(account)
      ? t("findable.no_master")
      : !homeHub ? t("findable.no_home_hub") : null;
    return { actions, homeHub, disabledReason };
  }, [directoryUrl, homeHub, pubkey, account, t]);
}
