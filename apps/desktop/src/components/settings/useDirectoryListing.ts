import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import type { IdentityListingDoc } from "@wavvon/core";
import type { DirectoryActions } from "@wavvon/ui";

/** The invite-directory listing of this identity, routed to its first home
 *  hub. Null until the home hub is known.
 *
 *  The shell files it under the identity id with the control chain and signs
 *  it with the controller key (invite-directory.md §1), so only the master
 *  device publishes it; elsewhere the switch is off with that reason, and an
 *  existing listing still reads. */
export function useDirectoryListing(directoryUrl: string | null) {
  const { t } = useTranslation();
  const [homeHub, setHomeHub] = useState<string | null | undefined>(undefined);
  const [master, setMaster] = useState<boolean | undefined>(undefined);

  useEffect(() => {
    if (!directoryUrl) return;
    let cancelled = false;
    invoke<string[]>("identity_home_hubs", { fresh: false })
      .catch(() => [] as string[])
      .then((hubs) => { if (!cancelled) setHomeHub(hubs[0] ?? null); });
    invoke<boolean>("directory_identity_can_publish")
      .catch(() => false)
      .then((m) => { if (!cancelled) setMaster(m); });
    return () => { cancelled = true; };
  }, [directoryUrl]);

  return useMemo(() => {
    if (!directoryUrl || homeHub === undefined || master === undefined) return null;
    const actions: DirectoryActions = {
      load: () => invoke<IdentityListingDoc | null>("directory_identity_get", { directoryUrl }),
      publish: (fields) =>
        invoke<void>("directory_identity_publish", {
          directoryUrl,
          homeHub: homeHub!,
          name: fields.name,
          tagline: fields.tagline,
          tags: fields.tags,
          languages: fields.languages,
        }),
      unpublish: () => invoke<void>("directory_identity_unpublish", { directoryUrl }),
    };
    const disabledReason = !master
      ? t("findable.no_master")
      : !homeHub ? t("findable.no_home_hub") : null;
    return { actions, homeHub, disabledReason };
  }, [directoryUrl, homeHub, master, t]);
}
