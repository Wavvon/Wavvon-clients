import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import type { Hub } from "../types";

interface PairingOffer {
  pairing_token: string;
}

type PairingStatus =
  | { state: "pending" }
  | { state: "claimed"; subkey_pubkey: string; device_label: string }
  | { state: "complete" }
  | { state: "expired" };

type Step = "picking" | "showing" | "confirming" | "done" | "error";

const POLL_INTERVAL_MS = 2000;

// This device offering a pairing code to a new one: pick the hubs the code
// names, show it, wait for the claim, compare fingerprints, confirm. With one
// hub there is nothing to pick, so the code appears at once.
export function PairingOfferFlow({ hubs, onClose }: { hubs: Hub[]; onClose: () => void }) {
  const { t } = useTranslation();
  const [step, setStep] = useState<Step>("picking");
  const [selected, setSelected] = useState<string[]>(() => hubs.map((h) => h.hub_url));
  const [payload, setPayload] = useState("");
  const [token, setToken] = useState("");
  const [claim, setClaim] = useState<{ subkeyPubkey: string; deviceLabel: string; fingerprint: string } | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);
  const started = useRef(false);

  function stopPoll() {
    if (poll.current !== null) {
      clearInterval(poll.current);
      poll.current = null;
    }
  }

  useEffect(() => () => stopPoll(), []);

  useEffect(() => {
    if (!started.current && hubs.length === 1) {
      started.current = true;
      void generate(hubs.map((h) => h.hub_url));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function generate(urls: string[]) {
    if (urls.length === 0) {
      setError(t("settings.pairing.offer_no_hubs"));
      return;
    }
    setError("");
    try {
      const result = await invoke<{ offer: PairingOffer; qr_payload: string; posted_count: number }>("start_pairing_offer", { homeHubs: urls });
      setPayload(result.qr_payload);
      setToken(result.offer.pairing_token);
      setSelected(urls);
      setStep("showing");
      startPoll(urls[0], result.offer.pairing_token);
    } catch (e) {
      setError(String(e));
      setStep("error");
    }
  }

  function startPoll(hubUrl: string, pairingToken: string) {
    stopPoll();
    poll.current = setInterval(async () => {
      try {
        const status = await invoke<PairingStatus>("poll_pairing_status", { homeHubUrl: hubUrl, pairingToken });
        if (status.state === "claimed") {
          stopPoll();
          const fingerprint = await invoke<string>("fingerprint_pubkey", { publicKeyHex: status.subkey_pubkey });
          setClaim({ subkeyPubkey: status.subkey_pubkey, deviceLabel: status.device_label, fingerprint });
          setStep("confirming");
        } else if (status.state === "expired") {
          stopPoll();
          setError(t("settings.account.devices.error_expired"));
          setStep("error");
        }
      } catch {
        // transient poll errors are ignored — keep retrying
      }
    }, POLL_INTERVAL_MS);
  }

  async function confirm() {
    if (!claim) return;
    try {
      await invoke("complete_pairing", {
        homeHubUrl: selected[0],
        pairingToken: token,
        claimSubkeyPubkey: claim.subkeyPubkey,
        deviceLabel: claim.deviceLabel,
        fallbackHubs: selected,
      });
      setStep("done");
    } catch (e) {
      setError(String(e));
      setStep("error");
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(payload);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard refused; the code is selectable in the box
    }
  }

  function close() {
    stopPoll();
    onClose();
  }

  return (
    <div className="pairing-flow">
      {step === "picking" && hubs.length !== 1 && (
        <>
          <p className="muted">{t("settings.pairing.offer_pick_hint")}</p>
          <div className="pairing-hub-list">
            {hubs.map((h) => (
              <label key={h.hub_id} className="checkbox-label">
                <input
                  type="checkbox"
                  checked={selected.includes(h.hub_url)}
                  onChange={(e) => setSelected((prev) => (e.target.checked ? [...prev, h.hub_url] : prev.filter((u) => u !== h.hub_url)))}
                />
                {h.hub_name} <span className="muted">({h.hub_url})</span>
              </label>
            ))}
            {hubs.length === 0 && <p className="muted">{t("settings.pairing.offer_no_hubs")}</p>}
          </div>
          {error && <p className="error-text">{error}</p>}
          <div className="st-actions">
            <button type="button" className="btn-small btn-primary" disabled={selected.length === 0} onClick={() => void generate(selected)}>
              {t("settings.pairing.offer_generate")}
            </button>
            <button type="button" className="btn-small" onClick={close}>{t("modal.cancel")}</button>
          </div>
        </>
      )}

      {step === "showing" && (
        <>
          <p className="muted">{t("settings.pairing.offer_code_hint")}</p>
          <textarea className="pairing-code-area" readOnly value={payload} rows={6} />
          <div className="st-actions">
            <button type="button" className="btn-small" onClick={() => void copy()}>
              {copied ? t("modal.copied") : t("settings.pairing.offer_copy")}
            </button>
            <button type="button" className="btn-small" onClick={close}>{t("modal.cancel")}</button>
          </div>
          <p className="muted pairing-waiting">{t("settings.pairing.offer_waiting")}</p>
        </>
      )}

      {step === "confirming" && claim && (
        <>
          <p>{t("settings.pairing.confirm_prompt", { label: claim.deviceLabel })}</p>
          <p className="muted">
            {t("settings.pairing.fingerprint_label")} <code className="pairing-fingerprint">{claim.fingerprint}</code>
          </p>
          <p className="muted">{t("settings.pairing.confirm_hint")}</p>
          <div className="st-actions">
            <button type="button" className="btn-small btn-primary" onClick={() => void confirm()}>{t("settings.pairing.confirm_button")}</button>
            <button type="button" className="btn-small" onClick={close}>{t("settings.pairing.deny_button")}</button>
          </div>
        </>
      )}

      {step === "done" && (
        <>
          <p>{t("settings.pairing.offer_done")}</p>
          <p className="muted">{t("settings.pairing.offer_done_hint")}</p>
          <button type="button" className="btn-small" onClick={close}>{t("modal.done")}</button>
        </>
      )}

      {step === "error" && (
        <>
          <p className="error-text">{error}</p>
          <button type="button" className="btn-small" onClick={close}>{t("modal.back")}</button>
        </>
      )}
    </div>
  );
}
