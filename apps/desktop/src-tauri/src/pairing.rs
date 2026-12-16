use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::identity::{
    DeviceSubkey, Identity, MasterIdentity, PairingClaim, PairingComplete, PairingOffer,
    PairingStatus, SubkeyCert,
};
use rand::RngCore;

const OFFER_LIFETIME_SECS: u64 = 240; // 4 minutes — under the hub's 5-minute cap.
const HTTP_TIMEOUT_SECS: u64 = 10;

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn load_master() -> Result<MasterIdentity, String> {
    let path = crate::identity::default_path().map_err(|e| e.to_string())?;
    let identity = Identity::load(&path).map_err(|e| e.to_string())?;
    identity.master().map_err(|e| e.to_string())
}

fn http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(HTTP_TIMEOUT_SECS))
        .build()
        .map_err(|e| format!("HTTP client: {e}"))
}

fn random_token_hex() -> String {
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    hex::encode(bytes)
}

/// Build a master-signed PairingOffer for the given home hub list.
/// The token is freshly generated, lifetime is 4 minutes.
pub fn build_offer(home_hubs: Vec<String>) -> Result<PairingOffer, String> {
    if home_hubs.is_empty() {
        return Err("home_hubs must not be empty".to_string());
    }

    let master = load_master()?;
    let master_pubkey = master.public_key_hex();
    let pairing_token = random_token_hex();
    let issued_at = now_secs();
    let expires_at = issued_at + OFFER_LIFETIME_SECS;

    let bytes = PairingOffer::signing_bytes(
        &master_pubkey,
        &home_hubs,
        &pairing_token,
        issued_at,
        expires_at,
    );
    let signature = hex::encode(master.sign(&bytes).to_bytes());

    let offer = PairingOffer {
        master_pubkey,
        home_hubs,
        pairing_token,
        issued_at,
        expires_at,
        signature,
    };
    offer
        .verify()
        .map_err(|e| format!("self-verify failed: {e}"))?;

    Ok(offer)
}

/// POST the offer to every home hub in its list. Succeeds if at least
/// one hub accepts; partial failures are returned alongside.
async fn publish_offer(
    offer: &PairingOffer,
    client: &reqwest::Client,
) -> (usize, Vec<(String, String)>) {
    let mut ok_count = 0;
    let mut errors = Vec::new();

    for url in &offer.home_hubs {
        let endpoint = format!("{}/identity/pairing/offer", url.trim_end_matches('/'));
        match client.post(&endpoint).json(offer).send().await {
            Ok(resp) if resp.status().is_success() => ok_count += 1,
            Ok(resp) => {
                let status = resp.status();
                let body = resp.text().await.unwrap_or_default();
                errors.push((url.clone(), format!("HTTP {status}: {body}")));
            }
            Err(e) => errors.push((url.clone(), e.to_string())),
        }
    }

    (ok_count, errors)
}

#[derive(serde::Serialize)]
pub struct StartPairingResult {
    pub offer: PairingOffer,
    /// JSON the UI should encode into a QR code. The new device parses
    /// this back into a PairingOffer when it scans.
    pub qr_payload: String,
    pub posted_count: usize,
    pub failures: Vec<HubFailure>,
}

#[derive(serde::Serialize)]
pub struct HubFailure {
    pub url: String,
    pub error: String,
}

/// E side — generate an offer, publish it to every home hub, and
/// return the JSON the UI should encode into a QR code.
#[tauri::command]
pub async fn start_pairing_offer(home_hubs: Vec<String>) -> Result<StartPairingResult, String> {
    let offer = build_offer(home_hubs)?;
    let qr_payload = serde_json::to_string(&offer).map_err(|e| format!("serialize offer: {e}"))?;

    let client = http_client()?;
    let (posted_count, failures) = publish_offer(&offer, &client).await;

    if posted_count == 0 {
        return Err(format!(
            "No home hub accepted the pairing offer. Failures: {:?}",
            failures
        ));
    }

    Ok(StartPairingResult {
        offer,
        qr_payload,
        posted_count,
        failures: failures
            .into_iter()
            .map(|(url, error)| HubFailure { url, error })
            .collect(),
    })
}

/// Both sides — poll the pairing status from a single home hub.
/// Callers should walk the home hub list and try each until one
/// responds; this command is the one-hub primitive.
#[tauri::command]
pub async fn poll_pairing_status(
    home_hub_url: String,
    pairing_token: String,
) -> Result<PairingStatus, String> {
    let endpoint = format!(
        "{}/identity/pairing/status/{}",
        home_hub_url.trim_end_matches('/'),
        pairing_token
    );
    let client = http_client()?;
    let resp = client
        .get(&endpoint)
        .send()
        .await
        .map_err(|e| format!("request: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!(
            "HTTP {}: {}",
            resp.status(),
            resp.text().await.unwrap_or_default()
        ));
    }
    resp.json::<PairingStatus>()
        .await
        .map_err(|e| format!("parse: {e}"))
}

/// E side — after the user confirms a claim, build a master-signed
/// SubkeyCert for the claiming subkey, wrap the prefs-blob key **and the
/// canonical DM DH scalar** for it, and POST the completion to the home hub
/// that holds the offer.
#[tauri::command]
pub async fn complete_pairing(
    home_hub_url: String,
    pairing_token: String,
    claim_subkey_pubkey: String,
    device_label: String,
    fallback_hubs: Vec<String>,
) -> Result<(), String> {
    let master = load_master()?;
    let master_pubkey = master.public_key_hex();
    let issued_at = now_secs();

    let bytes = SubkeyCert::signing_bytes(
        &master_pubkey,
        &claim_subkey_pubkey,
        &device_label,
        issued_at,
        None,
        &fallback_hubs,
    );
    let signature = hex::encode(master.sign(&bytes).to_bytes());

    let cert = SubkeyCert {
        master_pubkey,
        subkey_pubkey: claim_subkey_pubkey,
        device_label,
        issued_at,
        not_after: None,
        fallback_hubs,
        signature,
    };
    cert.verify()
        .map_err(|e| format!("cert self-verify: {e}"))?;

    // Derive blob key from master and wrap it for the new device.
    let blob_key = crate::prefs_blob::derive_blob_key(&master);
    let wrapped_blob_key_hex = crate::identity::wrap_blob_key(&blob_key, &cert.subkey_pubkey)
        .map_err(|e| format!("ECIES wrap failed: {e}"))?;

    // Push a fresh blob to all home hubs so the new device can pull it after pairing.
    let home_hubs = crate::home_hub::read_cached_designation()
        .map(|d| d.hubs)
        .unwrap_or_default();
    if !home_hubs.is_empty() {
        let client = http_client()?;
        let _ =
            crate::prefs_blob::push_prefs_blob(&master, &blob_key, &home_hubs, &client, None, None)
                .await;
    }

    // multi-device.md "Mechanism A": wrap this device's canonical DM DH
    // *scalar* for the claiming subkey. Peers fetch our published DH key
    // under the roster pubkey (`Identity`, not `MasterIdentity` — see
    // dm.rs's publish_dh_key), so a paired device deriving a DH key from its
    // own subkey seed would compute a shared secret nobody else agrees with.
    // That is exactly why paired desktop accounts could not read DMs or
    // unwrap voice sender keys before this.
    //
    // Failing to load the local identity is not fatal to pairing: the new
    // device still gets a working account, minus E2E DM/voice, which is what
    // it had before this field existed.
    let wrapped_dh_seed_hex =
        match crate::identity::default_path().and_then(|p| crate::identity::Identity::load(&p)) {
            Ok(identity) => {
                let (dh_secret, _) = identity.dh_keypair();
                match crate::identity::wrap_blob_key(&dh_secret.to_bytes(), &cert.subkey_pubkey) {
                    Ok(hex) => Some(hex),
                    Err(e) => {
                        eprintln!("pairing: DH scalar wrap failed, paired device gets no E2E: {e}");
                        None
                    }
                }
            }
            Err(e) => {
                eprintln!("pairing: no local identity to share a DH scalar from: {e}");
                None
            }
        };

    let complete = PairingComplete {
        pairing_token,
        cert,
        wrapped_blob_key_hex,
        wrapped_dh_seed_hex,
    };

    let client = http_client()?;
    let endpoint = format!(
        "{}/identity/pairing/complete",
        home_hub_url.trim_end_matches('/')
    );
    let resp = client
        .post(&endpoint)
        .json(&complete)
        .send()
        .await
        .map_err(|e| format!("request: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!(
            "HTTP {}: {}",
            resp.status(),
            resp.text().await.unwrap_or_default()
        ));
    }
    Ok(())
}

/// Convenience helper — turn a SubkeyCert's pubkey into the short
/// fingerprint string the confirm dialog renders. Format: groups of
/// two hex chars separated by colons, first 8 bytes only.
#[tauri::command]
pub fn fingerprint_pubkey(public_key_hex: String) -> String {
    fingerprint_inner(&public_key_hex)
}

// --- New-device side ---

fn paired_identity_path() -> Result<PathBuf, String> {
    crate::accounts::active_paired_identity_path()
}

#[derive(serde::Serialize, serde::Deserialize)]
pub struct PairedIdentity {
    pub master_pubkey: String,
    pub subkey_pubkey: String,
    pub subkey_secret_hex: String,
    pub device_label: String,
    pub cert: SubkeyCert,
    pub home_hubs: Vec<String>,
    /// The canonical DM DH X25519 scalar, unwrapped at pairing time from
    /// `PairingComplete.wrapped_dh_seed_hex` (multi-device.md "Mechanism A").
    /// This device's own subkey seed does **not** derive the DH key peers
    /// fetch under the roster pubkey, so every E2E DM and voice sender-key
    /// operation on a paired device must use this scalar instead. `None` on
    /// accounts paired before this shipped — they behave as before (no E2E).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub canonical_dh_scalar_hex: Option<String>,
}

#[derive(serde::Serialize)]
pub struct ClaimPairingResult {
    pub home_hub_url: String,
    pub master_pubkey: String,
    pub subkey_pubkey: String,
    pub pairing_token: String,
    pub home_hubs: Vec<String>,
}

/// The subkey secret of a claim in flight, held here between
/// `claim_pairing_offer` and `save_paired_identity` so it never crosses into
/// the webview.
static PENDING_SUBKEY: std::sync::Mutex<Option<(String, String)>> = std::sync::Mutex::new(None);

/// N side — parse a QR payload back into a PairingOffer and verify
/// the master signature. Surfaces a helpful error if the QR is junk
/// or the signature doesn't match the embedded master pubkey.
#[tauri::command]
pub fn parse_pairing_offer(qr_payload: String) -> Result<PairingOffer, String> {
    let offer: PairingOffer =
        serde_json::from_str(&qr_payload).map_err(|e| format!("parse: {e}"))?;
    offer
        .verify()
        .map_err(|e| format!("offer signature: {e}"))?;
    let now = now_secs();
    if offer.expires_at <= now {
        return Err("offer is already expired".to_string());
    }
    Ok(offer)
}

/// N side — generate a fresh subkey for this device, sign a claim
/// against the offer, and POST it to the first reachable home hub.
/// Returns the URL it claimed against (the UI polls status there)
/// plus the freshly-generated subkey material that the UI must hand
/// back via `save_paired_identity` once the pairing completes.
#[tauri::command]
pub async fn claim_pairing_offer(
    offer: PairingOffer,
    device_label: String,
) -> Result<ClaimPairingResult, String> {
    offer
        .verify()
        .map_err(|e| format!("offer signature: {e}"))?;

    let subkey = DeviceSubkey::generate(String::new());
    let subkey_pubkey = subkey.public_key_hex();
    let subkey_secret_hex = hex::encode(subkey.secret_bytes().as_ref());

    let bytes = PairingClaim::signing_bytes(&offer.pairing_token, &subkey_pubkey, &device_label);
    let proof = hex::encode(subkey.sign(&bytes).to_bytes());

    let claim = PairingClaim {
        pairing_token: offer.pairing_token.clone(),
        subkey_pubkey: subkey_pubkey.clone(),
        device_label: device_label.clone(),
        proof,
    };
    claim
        .verify()
        .map_err(|e| format!("claim self-verify: {e}"))?;

    let client = http_client()?;
    let mut last_error = String::new();
    for url in &offer.home_hubs {
        let endpoint = format!("{}/identity/pairing/claim", url.trim_end_matches('/'));
        match client.post(&endpoint).json(&claim).send().await {
            Ok(resp) if resp.status().is_success() => {
                *PENDING_SUBKEY.lock().map_err(|e| e.to_string())? =
                    Some((subkey_pubkey.clone(), subkey_secret_hex));
                return Ok(ClaimPairingResult {
                    home_hub_url: url.clone(),
                    master_pubkey: offer.master_pubkey,
                    subkey_pubkey,
                    pairing_token: offer.pairing_token,
                    home_hubs: offer.home_hubs,
                });
            }
            Ok(resp) => {
                last_error = format!(
                    "{}: HTTP {} {}",
                    url,
                    resp.status(),
                    resp.text().await.unwrap_or_default()
                );
            }
            Err(e) => last_error = format!("{url}: {e}"),
        }
    }
    Err(format!(
        "No home hub accepted the claim. Last error: {last_error}"
    ))
}

/// N side — once `poll_pairing_status` reports Complete with a cert
/// matching the offer, the UI calls this to persist the new identity
/// at ~/.wavvon/paired_identity.json. The cert's master signature is
/// verified again here as a final guard.
/// Also attempts to unwrap the prefs blob key and pull current prefs
/// from the home hubs.
// Same as `open_mini_app`: these arguments are the command's JSON wire shape.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn save_paired_identity(
    master_pubkey: String,
    subkey_pubkey: String,
    device_label: String,
    cert: SubkeyCert,
    home_hubs: Vec<String>,
    wrapped_blob_key_hex: String,
    wrapped_dh_seed_hex: Option<String>,
) -> Result<SyncResult, String> {
    let subkey_secret_hex = match PENDING_SUBKEY.lock().map_err(|e| e.to_string())?.take() {
        Some((pubkey, secret)) if pubkey == subkey_pubkey => secret,
        _ => return Err("no pairing claim in progress for this subkey".to_string()),
    };
    cert.verify().map_err(|e| format!("cert signature: {e}"))?;
    if cert.master_pubkey != master_pubkey {
        return Err("cert master_pubkey doesn't match expected".to_string());
    }
    if cert.subkey_pubkey != subkey_pubkey {
        return Err("cert subkey_pubkey doesn't match the one we generated".to_string());
    }

    // Sanity-check the subkey bytes round-trip to the same pubkey we
    // claimed under. If this fails the secret got mangled in transit
    // through the UI layer.
    let secret_bytes =
        hex::decode(&subkey_secret_hex).map_err(|e| format!("decode secret: {e}"))?;
    let secret_array: [u8; 32] = secret_bytes
        .try_into()
        .map_err(|_| "subkey secret must be 32 bytes".to_string())?;
    let reconstructed = DeviceSubkey::from_secret_bytes(&secret_array, String::new());
    if reconstructed.public_key_hex() != subkey_pubkey {
        return Err("subkey secret doesn't match its pubkey".to_string());
    }

    // Unwrap the canonical DM DH scalar the enrolling device wrapped for us
    // (multi-device.md "Mechanism A"). A failure here costs E2E DMs and voice
    // on this device but must not block pairing — the account is still valid
    // for messages, membership, roles and bans, which are token-based.
    let canonical_dh_scalar_hex = wrapped_dh_seed_hex
        .as_deref()
        .filter(|h| !h.is_empty())
        .and_then(
            |wrapped| match crate::identity::unwrap_blob_key(wrapped, &secret_array) {
                Ok(scalar) => Some(hex::encode(scalar)),
                Err(e) => {
                    eprintln!("pairing: canonical DH scalar unwrap failed, no E2E here: {e}");
                    None
                }
            },
        );

    let identity = PairedIdentity {
        master_pubkey: master_pubkey.clone(),
        subkey_pubkey,
        subkey_secret_hex: subkey_secret_hex.clone(),
        device_label,
        cert,
        home_hubs: home_hubs.clone(),
        canonical_dh_scalar_hex,
    };

    let text = serde_json::to_string_pretty(&identity).map_err(|e| e.to_string())?;
    let account_dir = crate::accounts::save_paired_identity_file(
        &identity.subkey_pubkey,
        &identity.device_label,
        &text,
    )?;

    // Attempt to unwrap the blob key and pull current prefs from the home hubs.
    let sync_result = if !wrapped_blob_key_hex.is_empty()
        && wrapped_blob_key_hex != hex::encode([0u8; 32])
    {
        match crate::identity::unwrap_blob_key(&wrapped_blob_key_hex, &secret_array) {
            Ok(blob_key) => {
                let client = http_client().unwrap_or_else(|_| reqwest::Client::new());
                match crate::prefs_blob::pull_prefs_blob(
                    &master_pubkey,
                    &home_hubs,
                    &blob_key,
                    &client,
                )
                .await
                {
                    Ok(prefs) => {
                        let _ = crate::local_store::save_blocked_users_raw(
                            &account_dir,
                            &prefs.blocked_users,
                        );
                        let _ =
                            crate::local_store::save_voice_settings_to_disk(&prefs.voice_settings);
                        SyncResult {
                            synced: true,
                            error: None,
                        }
                    }
                    Err(e) => SyncResult {
                        synced: false,
                        error: Some(e.to_string()),
                    },
                }
            }
            Err(e) => SyncResult {
                synced: false,
                error: Some(format!("unwrap failed: {e}")),
            },
        }
    } else {
        SyncResult {
            synced: false,
            error: Some("no blob key in pairing response".to_string()),
        }
    };

    Ok(sync_result)
}

#[derive(serde::Serialize)]
pub struct SyncResult {
    pub synced: bool,
    pub error: Option<String>,
}

/// What the settings screen shows about a paired identity. The device secret
/// and the DM key stay on the Rust side.
#[derive(serde::Serialize)]
pub struct PairedIdentityInfo {
    master_pubkey: String,
    subkey_pubkey: String,
    device_label: String,
    home_hubs: Vec<String>,
}

#[tauri::command]
pub fn get_paired_identity() -> Option<PairedIdentityInfo> {
    load_paired_identity().map(|p| PairedIdentityInfo {
        master_pubkey: p.master_pubkey,
        subkey_pubkey: p.subkey_pubkey,
        device_label: p.device_label,
        home_hubs: p.home_hubs,
    })
}

/// Read the locally-stored paired identity, if any.
pub fn load_paired_identity() -> Option<PairedIdentity> {
    let path = paired_identity_path().ok()?;
    if !path.exists() {
        return None;
    }
    let text = std::fs::read_to_string(&path).ok()?;
    serde_json::from_str(&text).ok()
}

/// The canonical DM DH scalar for a paired device, if this device is paired
/// and was given one (multi-device.md "Mechanism A"). `None` on a primary
/// device — and on accounts paired before the field existed, which keep the
/// pre-Mechanism-A behaviour of no working E2E rather than a wrong key.
pub fn canonical_dh_scalar() -> Option<[u8; 32]> {
    let hex_str = load_paired_identity()?.canonical_dh_scalar_hex?;
    let bytes = hex::decode(hex_str).ok()?;
    bytes.try_into().ok()
}

fn fingerprint_inner(public_key_hex: &str) -> String {
    public_key_hex
        .as_bytes()
        .chunks(2)
        .take(8)
        .map(|c| std::str::from_utf8(c).unwrap_or("??"))
        .collect::<Vec<_>>()
        .join(":")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn build_offer_self_verifies_when_identity_exists() {
        if crate::identity::default_path()
            .ok()
            .filter(|p| p.exists())
            .is_none()
        {
            return;
        }
        let offer = build_offer(vec!["https://a.example".to_string()]).expect("build");
        assert!(offer.verify().is_ok());
        assert!(offer.expires_at > offer.issued_at);
        assert_eq!(offer.expires_at - offer.issued_at, OFFER_LIFETIME_SECS);
    }

    #[test]
    fn build_offer_rejects_empty_hub_list() {
        let result = build_offer(vec![]);
        assert!(result.is_err());
    }

    #[test]
    fn fingerprint_format() {
        // 64-char ed25519 pubkey → first 8 bytes (16 hex chars) → 8 groups
        let key = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
        let fp = fingerprint_inner(key);
        assert_eq!(fp, "01:23:45:67:89:ab:cd:ef");
    }

    #[test]
    fn random_tokens_are_unique() {
        let a = random_token_hex();
        let b = random_token_hex();
        assert_eq!(a.len(), 64); // 32 bytes hex-encoded
        assert_ne!(a, b);
    }
}
