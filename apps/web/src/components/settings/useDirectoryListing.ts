import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { DirectoryError, publishListing, unpublishListing } from "@wavvon/sdk";
import type { IdentityListingDoc } from "@wavvon/core";
import type { DirectoryActions } from "@wavvon/ui";
import { identityKeys, isMasterDevice, type IdentityRecord } from "@identity/index";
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

/** The invite-directory listing of `account`, routed to its first home hub.
 *  Null until the home hub is known.
 *
 *  The listing is filed under the identity id, carries the control chain and
 *  is signed by the controller key (invite-directory.md §1), so only the
 *  master device publishes it; elsewhere the switch is off with that reason,
 *  and an existing listing still reads. */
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
    const directory = { directory: base, retry: SESSION_RETRY };
    const actions: DirectoryActions = {
      load,
      publish: async (fields) => {
        const keys = await identityKeys(account);
        await asked(base, () =>
          publishListing(keys, { ...fields, kind: "person", contact: { home_hub: homeHub! } }, directory));
      },
      unpublish: async () => {
        const keys = await identityKeys(account);
        await asked(base, () => unpublishListing(keys, directory));
      },
    };
    const disabledReason = !isMasterDevice(account)
      ? t("findable.no_master")
      : !homeHub ? t("findable.no_home_hub") : null;
    return { actions, homeHub, disabledReason };
  }, [directoryUrl, homeHub, pubkey, account, t]);
}
