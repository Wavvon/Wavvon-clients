import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { deviceFingerprint, type DeviceList } from "@wavvon/sdk";
import type { Hub } from "@shared/types";
import {
  ActiveAccountOnlyNotice,
  DevicesPage,
  identityErrorText,
  QrCode,
  loadDeviceAliases,
  saveDeviceAlias,
  type DeviceView,
  type PerAccountProps,
} from "@wavvon/ui";
import { removeAccount, switchAccount, type IdentityRecord } from "@identity/index";
import {
  approvePairingClaim,
  createPairingHost,
  listMasterCandidates,
  listOwnDevices,
  offerToTakeMaster,
  PairingError,
  refusePairingClaim,
  retireThisDevice,
  setDeviceIdleDays,
  transferMaster,
  unlinkDevice,
  waitForPairingClaim,
  type MasterCandidate,
  type PairingHost,
} from "@platform";
import { refreshIdentityStatus } from "../../../platform/identityStatus";
import { useIdentityStatus } from "../../../hooks/useIdentityStatus";
import { DESKTOP_DOWNLOAD_URL } from "../../../constants";

interface Props extends PerAccountProps<IdentityRecord> {
  hubs: Hub[];
  onOpenIdentity: () => void;
}

type Link =
  | { phase: "idle" }
  | { phase: "waiting"; host: PairingHost; idleDays: number; history: boolean }
  | { phase: "claimed"; host: PairingHost; idleDays: number; history: boolean; subkeyPubkey: string; label: string }
  | { phase: "completing" }
  | { phase: "done"; label: string }
  | { phase: "error"; message: string };

type Transfer =
  | { phase: "idle" }
  | { phase: "waiting"; device: DeviceView }
  | { phase: "found"; device: DeviceView; candidate: MasterCandidate }
  | { phase: "offered"; fingerprint: string }
  | { phase: "error"; message: string };

const errText = identityErrorText;

function toViews(list: DeviceList, ownSubkey: string | undefined): DeviceView[] {
  return list.devices.map((d) => ({
    deviceId: d.record.device_id,
    subkey: d.record.signer_pubkey,
    label: d.record.label,
    isMaster: d.isMaster,
    isThisDevice: d.record.signer_pubkey === ownSubkey,
    lastSeenAt: d.lastSeenAt,
    idleDays: d.isMaster ? undefined : d.idlePolicy?.max_idle_days,
    linkedAt: d.record.issued_at,
    blocked: d.blocked,
  }));
}

// Settings → Devices (identity-control-ux.md §5), for the active identity.
export function DevicesTab({ managing, activeId, onOpenIdentity }: Props) {
  const { t } = useTranslation();
  const status = useIdentityStatus();
  const [devices, setDevices] = useState<DeviceView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const accountId = activeId ?? "";
  const [aliases, setAliases] = useState<Record<string, string>>(() => loadDeviceAliases(accountId));
  const [link, setLink] = useState<Link>({ phase: "idle" });
  const [transfer, setTransfer] = useState<Transfer>({ phase: "idle" });
  const abort = useRef<AbortController | null>(null);
  const hasHub = !!status?.homeHubs?.length;

  const reload = useCallback(async () => {
    if (!hasHub) return;
    try {
      const list = await listOwnDevices(true);
      setDevices(toViews(list, managing?.keys.cert.subkey_pubkey));
      setError(null);
    } catch (e) {
      setError(errText(e));
    }
  }, [hasHub, managing?.keys.cert.subkey_pubkey]);

  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => () => abort.current?.abort(), []);

  async function act(f: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await f();
      await reload();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  }

  async function startLink(idleDays: number, history: boolean) {
    abort.current?.abort();
    try {
      const host = await createPairingHost();
      setLink({ phase: "waiting", host, idleDays, history });
      const waiting = new AbortController();
      abort.current = waiting;
      waitForPairingClaim(host, waiting.signal).then(
        (claim) => setLink({ phase: "claimed", host, idleDays, history, subkeyPubkey: claim.subkeyPubkey, label: claim.deviceLabel }),
        (e) => {
          if (e instanceof PairingError && e.kind === "aborted") return;
          setLink({ phase: "error", message: e instanceof PairingError && e.kind === "expired" ? t("settings.account.devices.error_expired") : errText(e) });
        },
      );
    } catch (e) {
      setLink({ phase: "error", message: errText(e) });
    }
  }

  async function approve() {
    if (link.phase !== "claimed") return;
    const { host, subkeyPubkey, label, idleDays, history } = link;
    setLink({ phase: "completing" });
    try {
      await approvePairingClaim(host, { subkeyPubkey, deviceLabel: label }, { idleDays, history });
      setLink({ phase: "done", label });
      await reload();
    } catch (e) {
      setLink({ phase: "error", message: errText(e) });
    }
  }

  function resetLink() {
    // Turned down or given up: the other device stops waiting (#1137).
    if (link.phase === "claimed" || link.phase === "waiting") void refusePairingClaim(link.host).catch(() => undefined);
    abort.current?.abort();
    setLink({ phase: "idle" });
  }

  // The master waits for the chosen device's offer, then both screens show the fingerprint.
  async function makeMaster(device: DeviceView) {
    setTransfer({ phase: "waiting", device });
    const until = Date.now() + 10 * 60_000;
    while (Date.now() < until) {
      try {
        const found = (await listMasterCandidates()).find((c) => c.candidate.subkey === device.subkey);
        if (found) {
          setTransfer({ phase: "found", device, candidate: found });
          return;
        }
      } catch (e) {
        setTransfer({ phase: "error", message: errText(e) });
        return;
      }
      await new Promise((r) => setTimeout(r, 4000));
    }
    setTransfer({ phase: "error", message: t("devices.transfer.timeout") });
  }

  const linkFlow = link.phase === "idle" ? undefined : (
    <>
      {link.phase === "waiting" && (
        <div>
          <p className="muted">{t("devices.link.code_hint")}</p>
          <QrCode value={link.host.code} label={t("settings.account.devices.pairing_code_aria")} />
          <textarea
            readOnly
            aria-label={t("settings.account.devices.pairing_code_aria")}
            value={link.host.code}
            onFocus={(e) => e.currentTarget.select()}
            className="pairing-code-text"
          />
          <p className="muted">
            {t("settings.account.devices.desktop_hint")}{" "}
            <a href={DESKTOP_DOWNLOAD_URL} target="_blank" rel="noreferrer">{t("identity_setup.choose.desktop_get")}</a>
          </p>
          <div className="st-actions">
            <button type="button" className="btn-small" onClick={() => void navigator.clipboard.writeText(link.host.code)}>{t("settings.account.devices.copy_code_button")}</button>
            <button type="button" className="btn-small" onClick={resetLink}>{t("modal.cancel")}</button>
          </div>
          <p className="muted">{t("settings.account.devices.waiting_other")}</p>
        </div>
      )}
      {link.phase === "claimed" && (
        <div>
          <p><strong>{link.label}</strong> {t("settings.account.devices.claim_wants_to_link")}</p>
          <p className="muted">{t("settings.pairing.fingerprint_label")} <code className="pairing-fingerprint">{deviceFingerprint(link.subkeyPubkey)}</code></p>
          <p className="muted">{t("settings.pairing.confirm_hint")}</p>
          <div className="st-actions">
            <button type="button" className="btn-small btn-primary" onClick={() => void approve()}>{t("settings.pairing.confirm_button")}</button>
            <button type="button" className="btn-small" onClick={resetLink}>{t("settings.account.devices.reject_button")}</button>
          </div>
        </div>
      )}
      {link.phase === "completing" && <p className="muted">{t("settings.account.devices.linking")}</p>}
      {link.phase === "done" && (
        <p>
          {t("settings.account.devices.linked_prefix")} <strong>{link.label}</strong> ✓{" "}
          <button type="button" className="btn-small" onClick={resetLink}>{t("settings.account.done_button")}</button>
        </p>
      )}
      {link.phase === "error" && (
        <p className="error-text">{link.message} <button type="button" className="btn-small" onClick={resetLink}>{t("settings.account.devices.reset_button")}</button></p>
      )}
    </>
  );

  const transferFlow = transfer.phase === "idle" ? undefined : (
    <div className="vs-row devices-transfer" role="status">
      {transfer.phase === "waiting" && (
        <>
          <p>{t("devices.transfer.ask", { device: transfer.device.label })}</p>
          <button type="button" className="btn-small" onClick={() => setTransfer({ phase: "idle" })}>{t("modal.cancel")}</button>
        </>
      )}
      {transfer.phase === "found" && (
        <>
          <p>{t("devices.transfer.compare", { device: transfer.device.label })} <code className="pairing-fingerprint">{transfer.candidate.fingerprint}</code></p>
          <p className="muted">{t("devices.transfer.what")}</p>
          <div className="st-actions">
            <button type="button" className="btn-small" onClick={() => setTransfer({ phase: "idle" })}>{t("modal.cancel")}</button>
            <button
              type="button"
              className="btn-small btn-primary"
              disabled={busy}
              onClick={() => void act(async () => {
                await transferMaster(transfer.candidate.candidate);
                setTransfer({ phase: "idle" });
                await refreshIdentityStatus();
              })}
            >
              {t("devices.transfer.confirm", { device: transfer.device.label })}
            </button>
          </div>
        </>
      )}
      {transfer.phase === "offered" && (
        <>
          <p>{t("devices.become_master.offered")} <code className="pairing-fingerprint">{transfer.fingerprint}</code></p>
          <button type="button" className="btn-small" onClick={() => setTransfer({ phase: "idle" })}>{t("settings.account.done_button")}</button>
        </>
      )}
      {transfer.phase === "error" && (
        <p className="error-text">{transfer.message} <button type="button" className="btn-small" onClick={() => setTransfer({ phase: "idle" })}>{t("settings.account.devices.reset_button")}</button></p>
      )}
    </div>
  );

  return (
    <>
      {managing && managing.id !== activeId && (
        <ActiveAccountOnlyNotice label={managing.account_label ?? managing.id.slice(0, 8)} onSwitch={() => switchAccount(managing.id)} />
      )}
      <DevicesPage
        status={status}
        devices={hasHub ? devices : []}
        aliases={aliases}
        onRename={(subkey, name) => setAliases(saveDeviceAlias(accountId, subkey, name))}
        error={error}
        busy={busy}
        onChooseHomeHub={onOpenIdentity}
        onLink={(idle, history) => void startLink(idle, history)}
        linkFlow={linkFlow}
        onUnlink={(d) => void act(() => unlinkDevice(d.subkey))}
        onIdleDays={(d, days) => void act(() => setDeviceIdleDays(d.deviceId, days))}
        onMakeMaster={(d) => void makeMaster(d)}
        transferFlow={transferFlow}
        onBecomeMaster={() => void act(async () => setTransfer({ phase: "offered", ...(await offerToTakeMaster()) }))}
        onRemoveThisDevice={() => void act(async () => {
          await retireThisDevice();
          if (managing) await removeAccount(managing.id);
          window.location.reload();
        })}
      />
    </>
  );
}
