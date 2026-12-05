import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import type { SyncResult } from "../types";

interface PairingOffer {
  master_pubkey: string;
  home_hubs: string[];
  pairing_token: string;
  issued_at: number;
  expires_at: number;
  signature: string;
}

interface SubkeyCert {
  master_pubkey: string;
  subkey_pubkey: string;
  device_label: string;
  issued_at: number;
  not_after: number | null;
  fallback_hubs: string[];
  signature: string;
}

type PairingStatus =
  | { state: "pending" }
  | { state: "claimed"; subkey_pubkey: string; device_label: string }
  | {
      state: "complete";
      cert: SubkeyCert;
      wrapped_blob_key_hex: string;
      // The canonical DM DH scalar, ECIES-wrapped for this device
      // (multi-device.md "Mechanism A"). Absent from hubs/enrolling devices
      // that predate it — this device then pairs without working E2E DMs or
      // voice, which is what it did before the field existed.
      wrapped_dh_seed_hex?: string;
    }
  | { state: "expired" };

type ClaimStep = "pasting" | "claiming" | "waiting" | "done" | "error";

const POLL_INTERVAL_MS = 2000;

// The new device's side of pairing: paste the code another device showed, wait
// for it to confirm. The first-run gate and "add an account" both use it
// (issue #378); the showing side is PairingOfferFlow, on the Devices page.
export function PairingSection({ onPaired, onCancel }: {
  onPaired?: () => void;
  onCancel?: () => void;
}) {
  const { t } = useTranslation();
  const [pasteValue, setPasteValue] = useState("");
  const [deviceLabel, setDeviceLabel] = useState("");
  const [claimStep, setClaimStep] = useState<ClaimStep>("pasting");
  const [ownFingerprint, setOwnFingerprint] = useState("");
  const [claimError, setClaimError] = useState("");
  const [syncResult, setSyncResult] = useState<SyncResult | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  function stopPoll() {
    if (pollRef.current !== null) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }

  function reset() {
    stopPoll();
    setPasteValue("");
    setDeviceLabel("");
    setClaimStep("pasting");
    setClaimError("");
    setSyncResult(null);
    onCancel?.();
  }

  async function handleClaim() {
    const label = deviceLabel.trim();
    if (!label) {
      setClaimError("Enter a device label.");
      return;
    }
    setClaimError("");
    setClaimStep("claiming");
    try {
      const offer = await invoke<PairingOffer>("parse_pairing_offer", { qrPayload: pasteValue });
      const result = await invoke<{
        home_hub_url: string; master_pubkey: string;
        subkey_pubkey: string;
        pairing_token: string; home_hubs: string[];
      }>("claim_pairing_offer", { offer, deviceLabel: label });

      setOwnFingerprint(await invoke<string>("fingerprint_pubkey", { publicKeyHex: result.subkey_pubkey }));
      setClaimStep("waiting");
      startClaimPoll(result.home_hub_url, result.pairing_token, {
        subkeyPubkey: result.subkey_pubkey,
        masterPubkey: result.master_pubkey,
        homeHubs: result.home_hubs,
        deviceLabel: label,
      });
    } catch (e) {
      setClaimError(String(e));
      setClaimStep("pasting");
    }
  }

  function startClaimPoll(
    hubUrl: string,
    token: string,
    saved: { subkeyPubkey: string; masterPubkey: string; homeHubs: string[]; deviceLabel: string },
  ) {
    stopPoll();
    pollRef.current = setInterval(async () => {
      try {
        const status = await invoke<PairingStatus>("poll_pairing_status", { homeHubUrl: hubUrl, pairingToken: token });
        if (status.state === "complete") {
          stopPoll();
          const result = await invoke<SyncResult>("save_paired_identity", {
            masterPubkey: saved.masterPubkey,
            subkeyPubkey: saved.subkeyPubkey,
            deviceLabel: saved.deviceLabel,
            cert: status.cert,
            homeHubs: saved.homeHubs,
            wrappedBlobKeyHex: status.wrapped_blob_key_hex,
            wrappedDhSeedHex: status.wrapped_dh_seed_hex ?? null,
          });
          setSyncResult(result);
          setClaimStep("done");
        } else if (status.state === "expired") {
          stopPoll();
          setClaimError("Pairing offer expired before confirmation.");
          setClaimStep("pasting");
        }
      } catch {
        // ignore transient errors
      }
    }, POLL_INTERVAL_MS);
  }

  useEffect(() => () => stopPoll(), []);

  return (
    <div className="settings-section">
      <div className="pairing-flow">
        <h3>{t("settings.pairing.claim_title")}</h3>

        {(claimStep === "pasting" || claimStep === "claiming") && (
          <>
            <p className="muted">{t("settings.pairing.claim_hint")}</p>
            <textarea
              className="pairing-code-area"
              placeholder={t("settings.pairing.claim_code_placeholder")}
              value={pasteValue}
              onChange={(e) => setPasteValue(e.target.value)}
              rows={6}
              disabled={claimStep === "claiming"}
            />
            <div className="settings-section">
              <label className="settings-label" htmlFor="pairing-device-label">
                {t("settings.pairing.claim_label")}
              </label>
              <input
                id="pairing-device-label"
                type="text"
                placeholder={t("settings.pairing.claim_label_placeholder")}
                value={deviceLabel}
                onChange={(e) => setDeviceLabel(e.target.value)}
                disabled={claimStep === "claiming"}
              />
            </div>
            {claimError && <p className="error-text">{claimError}</p>}
            <div className="pairing-action-row">
              <button onClick={handleClaim} disabled={claimStep === "claiming" || !pasteValue.trim() || !deviceLabel.trim()}>
                {claimStep === "claiming" ? t("settings.pairing.claim_submitting") : t("settings.pairing.claim_submit")}
              </button>
              <button className="btn-secondary" onClick={reset}>{t("modal.cancel")}</button>
            </div>
          </>
        )}

        {claimStep === "waiting" && (
          <>
            <p className="muted">{t("settings.pairing.claim_waiting")}</p>
            <p className="muted">{t("settings.pairing.claim_waiting_hint")}</p>
            {ownFingerprint && <p>{t("settings.pairing.own_fingerprint", { fingerprint: ownFingerprint })}</p>}
            <button className="btn-secondary" onClick={reset}>{t("modal.cancel")}</button>
          </>
        )}

        {claimStep === "done" && (
          <>
            <p>{t("settings.pairing.claim_done")}</p>
            {syncResult?.synced ? (
              <p className="muted">{t("settings.pairing.sync_ok")}</p>
            ) : (
              <p className="muted">
                {syncResult?.error
                  ? t("settings.pairing.sync_skipped_reason", { reason: syncResult.error })
                  : t("settings.pairing.sync_skipped")}
              </p>
            )}
            {!onPaired && <p className="muted">{t("settings.pairing.claim_restart")}</p>}
            <button onClick={onPaired ?? reset}>{t("modal.done")}</button>
          </>
        )}
      </div>
    </div>
  );
}
