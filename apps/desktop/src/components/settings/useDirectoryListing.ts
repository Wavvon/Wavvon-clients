import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import type { IdentityListingDoc } from "@wavvon/core";
import type { DirectoryActions } from "@wavvon/ui";

/** The invite-directory listing of this identity, routed to its first home
 *  hub. Null until the home hub is known.
 *
 *  A listing is signed by the key its URL names, and an identity id is the
 *  public half of a genesis key that no longer exists (identity-control.md
 *  §3): until the directory takes a controller signature with the chain,
 *  publishing is off with that reason, and an existing listing still reads. */
export function useDirectoryListing(directoryUrl: string | null) {
  const { t } = useTranslation();
  const [homeHub, setHomeHub] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (!directoryUrl) return;
    let cancelled = false;
    invoke<string[]>("identity_home_hubs", { fresh: false })
      .catch(() => [] as string[])
      .then((hubs) => { if (!cancelled) setHomeHub(hubs[0] ?? null); });
    return () => { cancelled = true; };
  }, [directoryUrl]);

  return useMemo(() => {
    if (!directoryUrl || homeHub === undefined) return null;
    const unavailable = () => Promise.reject(new Error(t("findable.unavailable")));
    const actions: DirectoryActions = {
      load: () => invoke<IdentityListingDoc | null>("directory_identity_get", { directoryUrl }),
      publish: unavailable,
      unpublish: unavailable,
    };
    const disabledReason = !homeHub ? t("findable.no_home_hub") : t("findable.unavailable");
    return { actions, homeHub, disabledReason };
  }, [directoryUrl, homeHub, t]);
}
