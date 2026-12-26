import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import {
  DevicesPage,
  identityErrorText,
  QrCode,
  loadDeviceAliases,
  saveDeviceAlias,
  type DeviceView,
} from "@wavvon/ui";
import { removeAccount } from "../../accounts/store";
import { refreshIdentityStatus } from "../../identity/status";
import { useIdentityStatus } from "../../hooks/useIdentityStatus";

interface Props {
  accountId: string | null;
  onOpenIdentity: () => void;
}

interface MasterCandidate {
  candidate: { subkey: string; candidate_pubkey: string } & Record<string, unknown>;
  fingerprint: string;
}

type Link =
  | { phase: "idle" }
  | { phase: "waiting"; code: string; idleDays: number; history: boolean }
  | { phase: "claimed"; idleDays: number; history: boolean; label: string; fingerprint: string }
  | { phase: "completing" }
  | { phase: "done"; label: string }
  | { phase: "error"; message: string };

type Transfer =
  | { phase: "idle" }
  | { phase: "waiting"; device: DeviceView }
  | { phase: "found"; device: DeviceView; candidate: MasterCandidate }
  | { phase: "offered"; fingerprint: string }
  | { phase: "error"; message: string };

// Settings → Devices (identity-control-ux.md §5), for the active identity. The
// list, linking and the master hand-over run in the Rust shell (devices.rs,
// pairing.rs) over the SDK.
export function DevicesTab({ accountId, onOpenIdentity }: Props) {
  const { t } = useTranslation();
  const status = useIdentityStatus();
  const [devices, setDevices] = useState<DeviceView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [aliases, setAliases] = useState<Record<string, string>>(() => (accountId ? loadDeviceAliases(accountId) : {}));
  const [link, setLink] = useState<Link>({ phase: "idle" });
  const [transfer, setTransfer] = useState<Transfer>({ phase: "idle" });
  const waitingTransfer = useRef(false);
  const hasHub = !!status?.homeHubs?.length;

  const reload = useCallback(async () => {
    if (!hasHub) return;
    try {
      setDevices(await invoke<DeviceView[]>("device_list"));
      setError(null);
    } catch (e) {
      setError(identityErrorText(e));
    }
  }, [hasHub]);

  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => { setAliases(accountId ? loadDeviceAliases(accountId) : {}); }, [accountId]);
  useEffect(() => () => {
    waitingTransfer.current = false;
    void invoke("pairing_cancel");
  }, []);

  async function act(f: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await f();
      await reload();
    } catch (e) {
      setError(identityErrorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function startLink(idleDays: number, history: boolean) {
    await invoke("pairing_cancel");
    try {
      const { code } = await invoke<{ code: string }>("pairing_host_start");
      setLink({ phase: "waiting", code, idleDays, history });
      invoke<{ device_label: string; fingerprint: string }>("pairing_host_wait_claim").then(
        (claim) => setLink({ phase: "claimed", idleDays, history, label: claim.device_label, fingerprint: claim.fingerprint }),
        (e: unknown) => {
          const code = String(e);
          if (code === "pairing:aborted") return;
          setLink({ phase: "error", message: code === "pairing:expired" || code === "pairing:timeout" ? t("settings.account.devices.error_expired") : identityErrorText(code) });
        },
      );
    } catch (e) {
      setLink({ phase: "error", message: identityErrorText(e) });
    }
  }

  async function approve() {
    if (link.phase !== "claimed") return;
    const { label, idleDays, history } = link;
    setLink({ phase: "completing" });
    try {
      await invoke("pairing_host_approve", { idleDays, history });
      setLink({ phase: "done", label });
      await reload();
    } catch (e) {
      setLink({ phase: "error", message: identityErrorText(e) });
    }
  }

  function resetLink() {
    // Turned down or given up: the other device stops waiting (#1137).
    void invoke("pairing_host_refuse").catch(() => undefined);
    setLink({ phase: "idle" });
  }

  // The master waits for the chosen device's offer, then both screens show the fingerprint.
  async function makeMaster(device: DeviceView) {
    setTransfer({ phase: "waiting", device });
    waitingTransfer.current = true;
    const until = Date.now() + 10 * 60_000;
    while (waitingTransfer.current && Date.now() < until) {
      try {
        const found = (await invoke<MasterCandidate[]>("device_master_candidates")).find((c) => c.candidate.subkey === device.subkey);
        if (found) {
          waitingTransfer.current = false;
          setTransfer({ phase: "found", device, candidate: found });
          return;
        }
      } catch (e) {
        waitingTransfer.current = false;
        setTransfer({ phase: "error", message: identityErrorText(e) });
        return;
      }
      await new Promise((r) => setTimeout(r, 4000));
    }
    if (waitingTransfer.current) setTransfer({ phase: "error", message: t("devices.transfer.timeout") });
    waitingTransfer.current = false;
  }

  function resetTransfer() {
    waitingTransfer.current = false;
    setTransfer({ phase: "idle" });
  }

  const linkFlow = link.phase === "idle" ? undefined : (
    <>
      {link.phase === "waiting" && (
        <div>
          <p className="muted">{t("devices.link.code_hint")}</p>
          <QrCode value={link.code} label={t("settings.account.devices.pairing_code_aria")} />
          <textarea
            readOnly
            aria-label={t("settings.account.devices.pairing_code_aria")}
            value={link.code}
            onFocus={(e) => e.currentTarget.select()}
            className="pairing-code-text"
          />
          <div className="st-actions">
            <button type="button" className="btn-small" onClick={() => void navigator.clipboard.writeText(link.code)}>{t("settings.account.devices.copy_code_button")}</button>
            <button type="button" className="btn-small" onClick={resetLink}>{t("modal.cancel")}</button>
          </div>
          <p className="muted">{t("settings.account.devices.waiting_other")}</p>
        </div>
      )}
      {link.phase === "claimed" && (
        <div>
          <p><strong>{link.label}</strong> {t("settings.account.devices.claim_wants_to_link")}</p>
          <p className="muted">{t("settings.pairing.fingerprint_label")} <code className="pairing-fingerprint">{link.fingerprint}</code></p>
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
          <button type="button" className="btn-small" onClick={resetTransfer}>{t("modal.cancel")}</button>
        </>
      )}
      {transfer.phase === "found" && (
        <>
          <p>{t("devices.transfer.compare", { device: transfer.device.label })} <code className="pairing-fingerprint">{transfer.candidate.fingerprint}</code></p>
          <p className="muted">{t("devices.transfer.what")}</p>
          <div className="st-actions">
            <button type="button" className="btn-small" onClick={resetTransfer}>{t("modal.cancel")}</button>
            <button
              type="button"
              className="btn-small btn-primary"
              disabled={busy}
              onClick={() => void act(async () => {
                await invoke("device_transfer_master", { candidate: transfer.candidate.candidate });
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
          <button type="button" className="btn-small" onClick={resetTransfer}>{t("settings.account.done_button")}</button>
        </>
      )}
      {transfer.phase === "error" && (
        <p className="error-text">{transfer.message} <button type="button" className="btn-small" onClick={resetTransfer}>{t("settings.account.devices.reset_button")}</button></p>
      )}
    </div>
  );

  return (
    <DevicesPage
      status={status}
      devices={hasHub ? devices : []}
      aliases={aliases}
      onRename={(subkey, name) => { if (accountId) setAliases(saveDeviceAlias(accountId, subkey, name)); }}
      error={error}
      busy={busy}
      onChooseHomeHub={onOpenIdentity}
      onLink={(idle, history) => void startLink(idle, history)}
      linkFlow={linkFlow}
      onUnlink={(d) => void act(() => invoke("device_unlink", { subkey: d.subkey }))}
      onIdleDays={(d, days) => void act(() => invoke("device_set_idle_days", { deviceId: d.deviceId, days }))}
      onMakeMaster={(d) => void makeMaster(d)}
      transferFlow={transferFlow}
      onBecomeMaster={() => void act(async () => setTransfer({ phase: "offered", ...(await invoke<{ fingerprint: string }>("device_offer_master")) }))}
      onRemoveThisDevice={() => void act(async () => {
        await invoke("device_retire_this");
        if (accountId) await removeAccount(accountId);
        window.location.reload();
      })}
    />
  );
}
