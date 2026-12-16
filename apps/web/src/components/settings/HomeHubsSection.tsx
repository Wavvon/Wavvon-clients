import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { Hub } from "@shared/types";
import { buildHomeHubList } from "@wavvon/sdk";
import { masterSeedHex, masterPubkeyOf, holdsMasterSeed, type IdentityRecord } from "@identity/index";
import { getHomeHubDesignation, putHomeHubDesignation } from "@platform";
import { useTranslation } from "react-i18next";
import { HomeHubsPage } from "@wavvon/ui";

// Personal-axis home-hub list (a master-signed HomeHubList). This is the
// ordered set of hubs that other users and hubs consult to deliver DMs to you —
// distinct from the local "saved hubs" list. Slot 0 is the preferred target.
// Operates on `account` — the account currently selected in the settings
// account picker, which defaults to (but need not be) the active one.
interface Props {
  hubs: Hub[];
  activeHubUrl?: string;
  account: IdentityRecord;
  extra?: ReactNode;
}

export function HomeHubsSection({ hubs, activeHubUrl, account, extra }: Props) {
  const [saved, setSaved] = useState<string[] | null>(null);
  const [sequence, setSequence] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const { t } = useTranslation();

  // A paired device's seed is a *subkey* — deriving a master from it yields
  // a wrong identity. It knows the real master pubkey from its cert
  // (read-only view); only an entropy-holding device may publish.
  const isPairedDevice = !holdsMasterSeed(account);
  const pubkey = useMemo(() => masterPubkeyOf(account), [account]);
  const master = useMemo(
    () => (isPairedDevice ? null : { seedHex: masterSeedHex(account.seed_hex), pubkey }),
    [isPairedDevice, account.seed_hex, pubkey],
  );

  useEffect(() => {
    let cancelled = false;
    setSaved(null);
    setSequence(0);
    setLoadFailed(false);
    getHomeHubDesignation(pubkey)
      .then((cur) => {
        if (cancelled) return;
        setSaved(cur?.hubs ?? []);
        setSequence(cur?.sequence ?? 0);
      })
      // An unreadable list is not an empty one: editing from that blank would
      // publish over the real list at sequence 1.
      .catch(() => { if (!cancelled) setLoadFailed(true); });
    return () => { cancelled = true; };
  }, [pubkey]);

  async function publish(urls: string[]) {
    if (!master) throw new Error("This device cannot sign a home hub list.");
    const nextSeq = sequence + 1;
    const list = buildHomeHubList(master.seedHex, urls, Math.floor(Date.now() / 1000), nextSeq);
    await putHomeHubDesignation(list);
    setSequence(nextSeq);
    setSaved(urls);
  }

  // `home-hubs-section` carries no styling — it is the marker
  // scripts/check-hub-build.mjs greps for to prove this screen is absent from
  // the hub bundle. Renaming it turns that check green and meaningless.
  return (
    <HomeHubsPage
      className="home-hubs-section"
      saved={saved}
      known={hubs.map((h) => ({ url: h.hub_url, name: h.hub_name, icon: h.hub_icon, id: h.hub_id }))}
      currentHubUrl={activeHubUrl}
      readOnly={isPairedDevice || loadFailed}
      onSave={publish}
      extra={<>{loadFailed && <p className="st-lead">{t("settings.homehubs.page.load_failed")}</p>}{extra}</>}
    />
  );
}
