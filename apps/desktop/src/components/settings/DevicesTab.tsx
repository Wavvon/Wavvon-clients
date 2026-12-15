import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { formatRelative } from "@wavvon/core";
import { DevicesPage, desktopPlatformName, loadDeviceAliases, saveDeviceAlias, type DeviceRowData } from "@wavvon/ui";
import { PairingOfferFlow } from "../PairingOfferFlow";
import type { Hub, PairedDevice } from "../../types";

const THIS_DEVICE_ID = "this-device";

interface Props {
  hubs: Hub[];
  accountId: string | null;
}

// What can sign in as this device's active account: its paired devices (subkey
// certs), and the offer that links another. A device's own name is in the
// certificate only that device can re-issue, so renaming here keeps a label on
// this machine.
export function DevicesTab({ hubs, accountId }: Props) {
  const { t } = useTranslation();
  const [devices, setDevices] = useState<PairedDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offering, setOffering] = useState(false);
  const [aliases, setAliases] = useState(() => (accountId ? loadDeviceAliases(accountId) : {}));

  const refresh = useCallback(async () => {
    try {
      setDevices(await invoke<PairedDevice[]>("device_list"));
    } catch {
      setDevices([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    setAliases(accountId ? loadDeviceAliases(accountId) : {});
  }, [accountId]);

  async function revoke(pubkey: string) {
    setBusy(true);
    setError(null);
    try {
      await invoke("device_revoke", { pubkey });
      setDevices((prev) => prev.filter((d) => d.subkey_pubkey !== pubkey));
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  const rows: DeviceRowData[] = devices.map((d) => ({
    id: d.subkey_pubkey,
    name: aliases[d.subkey_pubkey]
      ?? (d.device_label.trim() || t(d.is_this_device ? "settings.devices.page.this_device_name" : "settings.devices.page.unnamed")),
    meta: d.is_this_device
      ? (aliases[d.subkey_pubkey] ?? d.device_label.trim()
        ? t("settings.devices.page.this_device", { platform: desktopPlatformName() })
        : desktopPlatformName())
      : t("settings.pairing.device_added", { when: formatRelative(d.issued_at) }),
    isThis: d.is_this_device,
    canRevoke: !d.is_this_device,
  }));

  // The master device holds no subkey cert, and without a published list there
  // is nothing to ask a hub: the page would still have to show where you are.
  if (!loading && !rows.some((r) => r.isThis)) {
    rows.unshift({
      id: THIS_DEVICE_ID,
      name: aliases[THIS_DEVICE_ID] ?? t("settings.devices.page.this_device_name"),
      meta: t("settings.devices.page.this_device", { platform: desktopPlatformName() }),
      isThis: true,
      canRevoke: false,
    });
  }

  return (
    <DevicesPage
      devices={rows}
      loading={loading}
      busy={busy}
      error={error}
      onRename={(id, name) => { if (accountId) setAliases(saveDeviceAlias(accountId, id, name)); }}
      onRevoke={(id) => void revoke(id)}
      onShowCode={() => setOffering(true)}
      showCodeDisabled={hubs.length === 0}
      pairingFlow={offering ? <PairingOfferFlow hubs={hubs} onClose={() => { setOffering(false); void refresh(); }} /> : undefined}
    />
  );
}
