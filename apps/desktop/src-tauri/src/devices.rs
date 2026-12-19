//! Settings → Devices (identity-control-ux.md §5): the identity's devices as
//! its home hubs report them, checked against the chain; on the master,
//! unlinking, idle limits and handing the master role over (identity-control.md
//! §7); on a linked device, offering to become the master and removing itself.
//! The protocol is the SDK's device layer and `identity_control`.

use serde::Serialize;
use tauri::State;
use wavvon_identity::ControllerCandidate;
use wavvon_sdk::pairing::device_fingerprint;
use wavvon_sdk::ListOptions;

use crate::identity_layer::{call_opts, home_hub_client, read_own_home_hubs, sdk_err};
use crate::state::AppState;

/// The shared `DeviceView` (packages/ui identityTypes.ts).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DeviceView {
    device_id: String,
    subkey: String,
    label: String,
    is_master: bool,
    is_this_device: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    last_seen_at: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    idle_days: Option<u32>,
    linked_at: u64,
    blocked: bool,
}

#[tauri::command]
pub(crate) async fn device_list(state: State<'_, AppState>) -> Result<Vec<DeviceView>, String> {
    let identity = crate::accounts::active_identity()?;
    let client = home_hub_client(&state).await?;
    let me = identity.public_key_hex();
    let list = client
        .devices()
        .list(&identity.identity_id(), &ListOptions::fresh())
        .await
        .map_err(sdk_err)?;
    Ok(list
        .devices
        .into_iter()
        .map(|d| DeviceView {
            is_this_device: d.record.signer_pubkey == me,
            idle_days: if d.is_master {
                None
            } else {
                d.idle_policy.map(|p| p.max_idle_days)
            },
            device_id: d.record.device_id,
            subkey: d.record.signer_pubkey,
            label: d.record.label,
            is_master: d.is_master,
            last_seen_at: d.last_seen_at,
            linked_at: d.record.issued_at,
            blocked: d.blocked,
        })
        .collect())
}

/// Master: unlinks a device (revokes its subkey on every home hub, retires its DM key).
#[tauri::command]
pub(crate) async fn device_unlink(
    subkey: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let client = home_hub_client(&state).await?;
    client
        .devices()
        .unlink(&subkey)
        .await
        .map(|_| ())
        .map_err(sdk_err)
}

/// Master: how long a linked device may go unused before its home hubs detach
/// it (0 = never).
#[tauri::command]
pub(crate) async fn device_set_idle_days(
    device_id: String,
    days: u32,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let client = home_hub_client(&state).await?;
    client
        .devices()
        .set_idle_days(&device_id, days)
        .await
        .map(|_| ())
        .map_err(sdk_err)
}

/// Any device: "Remove this device" signs its own retirement. The frontend
/// then removes the account here.
#[tauri::command]
pub(crate) async fn device_retire_this(state: State<'_, AppState>) -> Result<(), String> {
    let client = home_hub_client(&state).await?;
    client
        .devices()
        .retire(None)
        .await
        .map(|_| ())
        .map_err(sdk_err)
}

// ---- transfer (identity-control.md §7) ----

#[derive(Serialize)]
pub(crate) struct Offered {
    /// The fingerprint both screens show.
    fingerprint: String,
}

/// On a linked device: a fresh controller key, offered to the master on every
/// home hub.
#[tauri::command]
pub(crate) async fn device_offer_master(state: State<'_, AppState>) -> Result<Offered, String> {
    let identity = crate::accounts::active_identity()?;
    let hubs = read_own_home_hubs(&state, false).await?;
    let (candidate, fan) = wavvon_sdk::offer_to_become_master(&identity, &hubs, &call_opts(&state))
        .await
        .map_err(sdk_err)?;
    if fan.accepted.is_empty() {
        return Err(fan.failed.into_iter().next().map_or_else(
            || "no home hub took the offer".to_string(),
            |(_, e)| sdk_err(e),
        ));
    }
    Ok(Offered {
        fingerprint: device_fingerprint(&candidate.candidate_pubkey),
    })
}

#[derive(Serialize)]
pub(crate) struct MasterCandidate {
    candidate: ControllerCandidate,
    fingerprint: String,
}

/// On the master: the offers waiting at the home hubs.
#[tauri::command]
pub(crate) async fn device_master_candidates(
    state: State<'_, AppState>,
) -> Result<Vec<MasterCandidate>, String> {
    let identity = crate::accounts::active_identity()?;
    let hubs = read_own_home_hubs(&state, false).await?;
    let list = wavvon_sdk::controller_candidates(&identity, &hubs, &call_opts(&state))
        .await
        .map_err(sdk_err)?;
    Ok(list
        .into_iter()
        .map(|candidate| MasterCandidate {
            fingerprint: device_fingerprint(&candidate.candidate_pubkey),
            candidate,
        })
        .collect())
}

/// On the master, after the user matched the fingerprints: hands the role over.
#[tauri::command]
pub(crate) async fn device_transfer_master(
    candidate: ControllerCandidate,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let identity = crate::accounts::active_identity()?;
    let hubs = read_own_home_hubs(&state, false).await?;
    wavvon_sdk::transfer_control(&identity, &candidate, &hubs, None, &call_opts(&state))
        .await
        .map(|_| ())
        .map_err(sdk_err)?;
    crate::identity_layer::reset_own_home_hubs();
    Ok(())
}
