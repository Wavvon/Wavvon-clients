use std::time::{SystemTime, UNIX_EPOCH};

use crate::identity::Identity;
use wavvon_sdk::devices::{list_device_certs, revoke_device};
use wavvon_sdk::master::master_public_key;
use wavvon_sdk::HubCallOptions;

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[derive(serde::Serialize)]
pub struct PairedDevice {
    pub subkey_pubkey: String,
    pub device_label: String,
    pub issued_at: u64,
    pub not_after: Option<u64>,
    pub is_this_device: bool,
}

/// List all registered device certs from the first reachable home hub.
/// Returns an empty Vec (not an error) when no hub is reachable.
#[tauri::command]
pub async fn device_list() -> Result<Vec<PairedDevice>, String> {
    // Determine master pubkey and "this device" subkey pubkey.
    let (master_pubkey, my_pubkey) = {
        let paired = crate::pairing::load_paired_identity();
        if let Some(p) = paired {
            (p.master_pubkey, p.subkey_pubkey)
        } else {
            let path = crate::identity::default_path().map_err(|e| e.to_string())?;
            let identity = Identity::load_or_create(&path)
                .map_err(|e| e.to_string())?
                .0;
            let seed = crate::identity::identity_seed(&identity).map_err(|e| e.to_string())?;
            let master_pubkey = master_public_key(&seed).map_err(|e| e.to_string())?;
            let my_pubkey = identity.public_key_hex();
            (master_pubkey, my_pubkey)
        }
    };

    let home_hubs = crate::home_hub::read_cached_designation()
        .map(|d| d.hubs)
        .unwrap_or_default();

    if home_hubs.is_empty() {
        return Ok(Vec::new());
    }

    let opts = HubCallOptions::default();
    for hub_url in &home_hubs {
        let Ok(certs) = list_device_certs(hub_url, &master_pubkey, &opts).await else {
            continue;
        };
        return Ok(certs
            .into_iter()
            .map(|cert| PairedDevice {
                is_this_device: cert.subkey_pubkey == my_pubkey,
                subkey_pubkey: cert.subkey_pubkey,
                device_label: cert.device_label,
                issued_at: cert.issued_at,
                not_after: cert.not_after,
            })
            .collect());
    }

    // No hub was reachable — return empty, not an error.
    Ok(Vec::new())
}

/// Revoke a device subkey. Requires master identity (phrase) on this device.
#[tauri::command]
pub async fn device_revoke(pubkey: String) -> Result<(), String> {
    let entropy = crate::identity::active_seed()
        .map_err(|_| "device revoke requires master identity on this device".to_string())?;
    let revoked_at = now_secs();

    let home_hubs = crate::home_hub::read_cached_designation()
        .map(|d| d.hubs)
        .unwrap_or_default();

    if home_hubs.is_empty() {
        return Err("No home hubs configured".to_string());
    }

    let opts = HubCallOptions::default();
    let mut accepted = 0usize;
    let mut last_error = String::new();

    for hub_url in &home_hubs {
        match revoke_device(hub_url, &entropy, &pubkey, revoked_at, &opts).await {
            Ok(_) => accepted += 1,
            Err(e) => last_error = format!("{hub_url}: {e}"),
        }
    }

    if accepted == 0 {
        return Err(format!(
            "No home hub accepted the revocation. Last error: {last_error}"
        ));
    }

    Ok(())
}
