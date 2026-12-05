import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { bytesToHex, deviceFingerprint, formatRelative } from "@wavvon/core";
import {
  saveIdentity,
  getActiveAccountId,
  publicKeyHex,
  masterSeedHex,
  masterPublicKeyHex,
  buildSubkeyCert,
  buildRevocation,
  buildPairingOffer,
  dhKeypairFromSeed,
  wrapBlobKey,
  type IdentityRecord,
  type SubkeyCert,
  type PairingStatus,
} from "@identity/index";
import {
  listDeviceCerts,
  registerDeviceCert,
  postDeviceRevocation,
  postPairingOffer,
  getPairingStatus,
  postPairingComplete,
  upgradeActiveHubIdentity,
} from "@platform";
import { DevicesPage, loadDeviceAliases, saveDeviceAlias, type DeviceRowData } from "@wavvon/ui";
import { DESKTOP_DOWNLOAD_URL } from "../../constants";

// Operates on `account` — the account currently selected in the settings
// account picker, which defaults to (but need not be) the active one.
interface Props {
  activeHubUrl?: string;
  account: IdentityRecord;
}

interface Derived {
  seedHex: string; // this device's subkey seed
  devicePubkey: string; // this device's subkey pubkey (= subkey 0)
  masterSeed: string;
  masterPubkey: string;
  enabled: boolean; // multi-device opted in (a self-cert is stored)
}

type OfferState =
  | { phase: "idle" }
  | { phase: "waiting"; token: string; hubUrl: string; code: string }
  | { phase: "claimed"; token: string; hubUrl: string; subkeyPubkey: string; label: string }
  | { phase: "completing" }
  | { phase: "done"; label: string }
  | { phase: "error"; message: string };

function randomToken(): string {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(32))); // 64 hex chars
}

// Multi-device identity: register/list this master's device certs and pair a
// new device by issuing it a master-signed cert. This device's own key is
// subkey 0 (its pubkey equals the legacy identity pubkey).
function deriveFromAccount(account: IdentityRecord): Derived {
  return {
    seedHex: account.seed_hex,
    devicePubkey: publicKeyHex(account.seed_hex),
    masterSeed: masterSeedHex(account.seed_hex),
    masterPubkey: masterPublicKeyHex(account.seed_hex),
    enabled: !!account.subkey_cert,
  };
}

export function DevicesSection({ activeHubUrl, account }: Props) {
  const { t } = useTranslation();
  // Only the active account's own hub session can be told "this device's
  // canonical identity is now X" (upgradeActiveHubIdentity re-auths the
  // active hub connection, which belongs to whichever account is actually
  // switched in) — managing a different account's devices skips that call.
  const isActive = account.id === getActiveAccountId();
  const [d, setD] = useState<Derived>(() => deriveFromAccount(account));
  const [deviceName, setDeviceName] = useState(account.device_label ?? "");
  const [aliases, setAliases] = useState(() => loadDeviceAliases(account.id));
  useEffect(() => {
    setD(deriveFromAccount(account));
    setDeviceName(account.device_label ?? "");
    setAliases(loadDeviceAliases(account.id));
  }, [account]);
  const [certs, setCerts] = useState<SubkeyCert[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [offer, setOffer] = useState<OfferState>({ phase: "idle" });
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const refreshCerts = useCallback(async (masterPubkey: string) => {
    try {
      setCerts(await listDeviceCerts(masterPubkey));
    } catch {
      /* 404 / unreachable — leave list as-is */
    }
  }, []);

  useEffect(() => {
    if (d.enabled) void refreshCerts(d.masterPubkey);
    else setCerts([]);
  }, [d.enabled, d.masterPubkey, refreshCerts]);

  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  // Self-issue a cert for this device (subkey 0) under the master, persist it,
  // and register it on the hub. From the next hub connection on, auth presents
  // the cert so every device resolves to one canonical identity.
  //
  // The label is baked into that master-signed cert, so naming a device and
  // renaming it are the same operation: re-issue and re-register. Only a
  // device holding the entropy the master seed derives from can sign this,
  // and this one does.
  async function issueSelfCert(label: string) {
    const issuedAt = Math.floor(Date.now() / 1000);
    const fallback = activeHubUrl ? [activeHubUrl.replace(/\/+$/, "")] : [];
    const cert = buildSubkeyCert(d.masterSeed, d.masterPubkey, d.devicePubkey, label, issuedAt, null, fallback);
    await saveIdentity({ ...account, master_pubkey: d.masterPubkey, device_label: label, subkey_cert: cert });
    await registerDeviceCert(cert).catch(() => {
      /* registration is also done implicitly at auth; ignore hub hiccups */
    });
  }

  // An unnamed device still needs *a* name; the generic one is the fallback,
  // not the imposed default.
  function chosenDeviceName(): string {
    return deviceName.trim() || t("settings.account.devices.default_label");
  }

  // Re-auth now so the hub records the master on our row — required for a
  // newly paired device to resolve to this same canonical identity. Only
  // meaningful for the active account's own hub session.
  async function becomeMultiDevice(label: string) {
    await issueSelfCert(label);
    if (isActive) await upgradeActiveHubIdentity().catch(() => {});
    setD((prev) => ({ ...prev, enabled: true }));
    await refreshCerts(d.masterPubkey);
  }

  async function renameDevice(id: string, label: string) {
    if (id !== d.devicePubkey) {
      setAliases(saveDeviceAlias(account.id, id, label));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setDeviceName(label);
      if (d.enabled) {
        await issueSelfCert(label);
        await refreshCerts(d.masterPubkey);
      } else {
        await becomeMultiDevice(label);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    if (id === d.devicePubkey) return; // never revoke self here
    setBusy(true);
    setError(null);
    try {
      const entry = buildRevocation(d.masterSeed, d.masterPubkey, id, Math.floor(Date.now() / 1000));
      await postDeviceRevocation(entry);
      await refreshCerts(d.masterPubkey);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  // Existing device: create a master-signed offer, post it, and poll for the
  // new device's claim.
  async function startPairing() {
    if (!activeHubUrl) return;
    const hubUrl = activeHubUrl.replace(/\/+$/, "");
    setError(null);
    try {
      if (!d.enabled) await becomeMultiDevice(chosenDeviceName());
      const token = randomToken();
      const issuedAt = Math.floor(Date.now() / 1000);
      const offerEnvelope = buildPairingOffer(d.masterSeed, d.masterPubkey, [hubUrl], token, issuedAt, issuedAt + 300);
      await postPairingOffer(hubUrl, offerEnvelope);
      setOffer({ phase: "waiting", token, hubUrl, code: JSON.stringify(offerEnvelope) });
      startPolling(token, hubUrl);
    } catch (e) {
      setOffer({ phase: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }

  function startPolling(token: string, hubUrl: string) {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(async () => {
      let status: PairingStatus;
      try {
        status = await getPairingStatus(hubUrl, token);
      } catch {
        return; // transient; keep polling until expiry
      }
      if (status.state === "claimed") {
        if (pollRef.current) clearInterval(pollRef.current);
        setOffer({ phase: "claimed", token, hubUrl, subkeyPubkey: status.subkey_pubkey, label: status.device_label });
      } else if (status.state === "expired") {
        if (pollRef.current) clearInterval(pollRef.current);
        setOffer({ phase: "error", message: t("settings.account.devices.error_expired") });
      }
    }, 2000);
  }

  // Existing device: approve the claim by issuing the new device a cert.
  // Also wraps this device's canonical DM DH scalar for the claiming
  // subkey (decisions.md "DH capability via a wrapped canonical scalar") so
  // the paired device can agree on E2E DM keys as the canonical identity
  // without ever holding a signing seed. Only the device that holds the
  // entropy (this device, since it derived d.masterSeed) can do this wrap —
  // d.seedHex IS that entropy.
  async function approve() {
    if (offer.phase !== "claimed") return;
    const { hubUrl, token, subkeyPubkey, label } = offer;
    setOffer({ phase: "completing" });
    try {
      const issuedAt = Math.floor(Date.now() / 1000);
      const cert = buildSubkeyCert(d.masterSeed, d.masterPubkey, subkeyPubkey, label, issuedAt, null, [hubUrl]);
      const { dhPriv: canonicalDhPriv } = dhKeypairFromSeed(d.seedHex);
      const wrappedDhSeedHex = wrapBlobKey(canonicalDhPriv, subkeyPubkey);
      // No prefs-blob handoff yet — the new device joins fresh. When the web
      // gains a synced prefs blob, wrap its key for subkeyPubkey here.
      await postPairingComplete(hubUrl, {
        pairing_token: token,
        cert,
        wrapped_blob_key_hex: "",
        wrapped_dh_seed_hex: wrappedDhSeedHex,
      });
      setOffer({ phase: "done", label });
      await refreshCerts(d.masterPubkey);
    } catch (e) {
      setOffer({ phase: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }

  function resetOffer() {
    if (pollRef.current) clearInterval(pollRef.current);
    setOffer({ phase: "idle" });
  }

  // The code is the signed offer, verbatim — decisions.md, "The pairing code
  // is the signed offer itself, not a pointer to it". A shorter
  // base64({hub, token}) lived here until 2026-09-06 and was two things at
  // once: the desktop client could not read it (it wants this JSON, and the
  // spec in multi-device.md always said so), and it left the master pubkey to
  // be learned from the hub rather than from the screen the user is looking
  // at.
  const pairingCode = offer.phase === "waiting" ? offer.code : null;

  const thisDevice: DeviceRowData = {
    id: d.devicePubkey,
    name: aliases[d.devicePubkey] ?? (deviceName.trim() || t("settings.account.devices.default_label")),
    meta: t("settings.devices.page.this_device", { platform: "web" }),
    isThis: true,
    canRevoke: false,
  };
  const rows: DeviceRowData[] = d.enabled && certs.length > 0
    ? certs.map((c) => (c.subkey_pubkey === d.devicePubkey
      ? { ...thisDevice, name: aliases[c.subkey_pubkey] ?? c.device_label }
      : {
          id: c.subkey_pubkey,
          name: aliases[c.subkey_pubkey] ?? c.device_label,
          meta: t("settings.pairing.device_added", { when: formatRelative(c.issued_at) }),
          isThis: false,
          canRevoke: true,
        }))
    : [thisDevice];

  const flow = offer.phase === "idle" ? undefined : (
    <>
      {(offer.phase === "waiting") && (
        <p className="muted">
          {t("settings.account.devices.desktop_hint")}{" "}
          <a href={DESKTOP_DOWNLOAD_URL} target="_blank" rel="noreferrer" style={{ color: "var(--accent)" }}>
            {t("identity_setup.choose.desktop_get")}
          </a>
        </p>
      )}
      {offer.phase === "waiting" && pairingCode && (
        <div>
          <p className="muted">{t("settings.account.devices.pair_code_hint")}</p>
          <textarea
            readOnly
            aria-label={t("settings.account.devices.pairing_code_aria")}
            value={pairingCode}
            onFocus={(e) => e.currentTarget.select()}
            style={{ width: "100%", fontFamily: "monospace", fontSize: "var(--text-xs)", minHeight: 60 }}
          />
          <div className="st-actions" style={{ marginTop: 6 }}>
            <button type="button" className="btn-small" onClick={() => navigator.clipboard.writeText(pairingCode)}>
              {t("settings.account.devices.copy_code_button")}
            </button>
            <button type="button" className="btn-small" onClick={resetOffer}>{t("modal.cancel")}</button>
          </div>
          <p className="muted" style={{ marginTop: 6 }}>{t("settings.account.devices.waiting_other")}</p>
        </div>
      )}
      {offer.phase === "claimed" && (
        <div>
          <p><strong>{offer.label}</strong> {t("settings.account.devices.claim_wants_to_link")}</p>
          <p className="muted">
            {t("settings.pairing.fingerprint_label")}{" "}
            <code className="pairing-fingerprint">{deviceFingerprint(offer.subkeyPubkey)}</code>
          </p>
          <p className="muted">{t("settings.pairing.confirm_hint")}</p>
          <div className="st-actions">
            <button type="button" className="btn-small btn-primary" onClick={approve}>{t("settings.pairing.confirm_button")}</button>
            <button type="button" className="btn-small" onClick={resetOffer}>{t("settings.account.devices.reject_button")}</button>
          </div>
        </div>
      )}
      {offer.phase === "completing" && <p className="muted">{t("settings.account.devices.linking")}</p>}
      {offer.phase === "done" && (
        <p>
          {t("settings.account.devices.linked_prefix")} <strong>{offer.label}</strong> ✓{" "}
          <button type="button" className="btn-small" onClick={resetOffer}>{t("settings.account.done_button")}</button>
        </p>
      )}
      {offer.phase === "error" && (
        <p className="error-text">
          {offer.message} <button type="button" className="btn-small" onClick={resetOffer}>{t("settings.account.devices.reset_button")}</button>
        </p>
      )}
    </>
  );

  return (
    <DevicesPage
      devices={rows}
      busy={busy}
      error={error}
      onRename={renameDevice}
      onRevoke={(id) => void revoke(id)}
      onShowCode={() => void startPairing()}
      showCodeDisabled={!activeHubUrl}
      pairingFlow={flow}
    />
  );
}
