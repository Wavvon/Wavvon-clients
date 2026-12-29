//! Linking a device (multi-device.md, identity-control.md §8,
//! identity-control-ux.md §5). The master posts an offer against the chain's
//! head to every home hub, waits for a claim, and once the user compared the
//! fingerprints signs the new device's cert with the idle limit chosen and,
//! when asked, the DM history. The new device claims with a fresh subkey and
//! waits for its cert. The protocol is the SDK's `wavvon_sdk::pairing`; this
//! keeps the flow in progress between the frontend's calls.

use std::sync::Mutex;

use serde::Serialize;
use tauri::State;
use tokio::sync::Notify;
use wavvon_sdk::pairing::{
    approve_pairing, await_pairing_claim, await_pairing_complete, claim_pairing,
    create_pairing_offer, parse_pairing_code, refuse_pairing, ApprovePairing, ClaimedPairing,
    CreatePairingOffer, PairingClaimInfo, PairingHost, PairingPollOptions,
};
use wavvon_sdk::{Error, PairingError};

use crate::identity_layer::{call_opts, home_hub_client, read_own_home_hubs, sdk_err, NO_HOME_HUB};
use crate::state::AppState;

static HOST: Mutex<Option<(PairingHost, Option<PairingClaimInfo>)>> = Mutex::new(None);
static CLAIMED: Mutex<Option<ClaimedPairing>> = Mutex::new(None);
/// Ends whatever wait is running: the user closed the flow.
static CANCEL: Notify = Notify::const_new();

/// The words the frontend matches on for a pairing refusal.
fn pairing_err(e: Error) -> String {
    match e {
        Error::Pairing(PairingError::InvalidCode) => "pairing:invalid_code".into(),
        Error::Pairing(PairingError::Expired) => "pairing:expired".into(),
        Error::Pairing(PairingError::Refused) => "pairing:refused".into(),
        Error::Pairing(PairingError::Unreachable) => "pairing:unreachable".into(),
        Error::Pairing(PairingError::WrongIdentity) => "pairing:wrong_identity".into(),
        Error::Pairing(PairingError::Timeout) => "pairing:timeout".into(),
        other => sdk_err(other),
    }
}

fn poll_opts(state: &AppState) -> PairingPollOptions {
    PairingPollOptions {
        call: call_opts(state),
        ..Default::default()
    }
}

async fn cancellable<T>(
    fut: impl std::future::Future<Output = Result<T, String>>,
) -> Result<T, String> {
    tokio::select! {
        r = fut => r,
        _ = CANCEL.notified() => Err("pairing:aborted".into()),
    }
}

// ---- the master ----

#[derive(Serialize)]
pub(crate) struct HostStarted {
    /// The pairing code: the signed offer itself, shown as a QR and as text.
    code: String,
}

/// Master, step 1: an offer against the head, posted to every home hub.
#[tauri::command]
pub(crate) async fn pairing_host_start(state: State<'_, AppState>) -> Result<HostStarted, String> {
    let identity = crate::accounts::active_identity()?;
    let hubs = read_own_home_hubs(&state, false).await?;
    if hubs.is_empty() {
        return Err(NO_HOME_HUB.into());
    }
    let host = create_pairing_offer(
        &identity,
        &hubs,
        CreatePairingOffer::default(),
        &call_opts(&state),
    )
    .await
    .map_err(pairing_err)?;
    let code = host.code.clone();
    *HOST.lock().unwrap_or_else(|e| e.into_inner()) = Some((host, None));
    Ok(HostStarted { code })
}

#[derive(Serialize)]
pub(crate) struct ClaimSeen {
    subkey_pubkey: String,
    device_label: String,
    fingerprint: String,
}

/// Master, step 2: waits until a device claims the offer.
#[tauri::command]
pub(crate) async fn pairing_host_wait_claim(
    state: State<'_, AppState>,
) -> Result<ClaimSeen, String> {
    let mut host = HOST
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
        .map(|(h, _)| h.clone())
        .ok_or("pairing:aborted")?;
    let opts = poll_opts(&state);
    let claim = cancellable(async {
        await_pairing_claim(&mut host, &opts)
            .await
            .map_err(pairing_err)
    })
    .await?;
    let seen = ClaimSeen {
        subkey_pubkey: claim.subkey_pubkey.clone(),
        device_label: claim.device_label.clone(),
        fingerprint: claim.fingerprint.clone(),
    };
    *HOST.lock().unwrap_or_else(|e| e.into_inner()) = Some((host, Some(claim)));
    Ok(seen)
}

/// Master, step 3, after the fingerprints matched: the cert, the idle limit
/// (0 = never) and, when chosen, the history this device can show.
#[tauri::command]
pub(crate) async fn pairing_host_approve(
    idle_days: u32,
    history: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let identity = crate::accounts::active_identity()?;
    let (host, claim) = HOST
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone()
        .ok_or("pairing:aborted")?;
    let claim = claim.ok_or("pairing:aborted")?;
    // Signed by the device layer once the new device has published its record.
    crate::device_duties::remember_link_idle_days(
        &crate::key_store::active()?,
        &claim.subkey_pubkey,
        idle_days,
    )?;
    let history = if history {
        let client = home_hub_client(&state).await?;
        Some(
            crate::dm::dms_on(&client)
                .export_history(None)
                .await
                .map_err(sdk_err)?,
        )
    } else {
        None
    };
    approve_pairing(
        &host,
        &identity,
        &claim,
        ApprovePairing {
            history,
            ..Default::default()
        },
        &call_opts(&state),
    )
    .await
    .map_err(pairing_err)?;
    *HOST.lock().unwrap_or_else(|e| e.into_inner()) = None;
    Ok(())
}

/// Master, instead of step 3: the claiming device is not wanted. It stops
/// waiting and says so (#1137).
#[tauri::command]
pub(crate) async fn pairing_host_refuse(state: State<'_, AppState>) -> Result<(), String> {
    let host = HOST.lock().unwrap_or_else(|e| e.into_inner()).take();
    CANCEL.notify_waiters();
    if let Some((host, _)) = host {
        refuse_pairing(&host, &call_opts(&state))
            .await
            .map_err(pairing_err)?;
    }
    Ok(())
}

/// Ends the flow on either side.
#[tauri::command]
pub(crate) fn pairing_cancel() {
    *HOST.lock().unwrap_or_else(|e| e.into_inner()) = None;
    *CLAIMED.lock().unwrap_or_else(|e| e.into_inner()) = None;
    CANCEL.notify_waiters();
}

// ---- the new device ----

#[derive(Serialize)]
pub(crate) struct Claimed {
    /// This device's own fingerprint, which the master's screen shows too.
    fingerprint: String,
}

/// New device, step 1: claims the offer the code carries with a fresh subkey.
/// The code is the master-signed offer, so the identity arrives over the
/// channel the user trusts (their other device's screen).
#[tauri::command]
pub(crate) async fn pairing_claim(
    code: String,
    device_label: String,
    state: State<'_, AppState>,
) -> Result<Claimed, String> {
    let offer = parse_pairing_code(&code).map_err(pairing_err)?;
    let claimed = claim_pairing(&offer, &device_label, None, &call_opts(&state))
        .await
        .map_err(pairing_err)?;
    let fingerprint = claimed.fingerprint.clone();
    *CLAIMED.lock().unwrap_or_else(|e| e.into_inner()) = Some(claimed);
    Ok(Claimed { fingerprint })
}

#[derive(Serialize)]
pub(crate) struct Linked {
    #[serde(flatten)]
    account: crate::accounts::AccountSummary,
    is_new: bool,
}

/// New device, step 2: waits for the master's approval, then keeps the keys as
/// an account of its own. The history the master sent is kept until this
/// device reaches its home hub, where it is imported.
#[tauri::command]
pub(crate) async fn pairing_wait_complete(state: State<'_, AppState>) -> Result<Linked, String> {
    let opts = poll_opts(&state);
    let claimed = CLAIMED
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take()
        .ok_or_else(|| "pairing:aborted".to_string())?;
    let home_hubs = claimed.offer.home_hubs.clone();
    let paired = cancellable(async {
        await_pairing_complete(&claimed, &opts)
            .await
            .map_err(pairing_err)
    })
    .await?;
    let (account, is_new) = crate::accounts::save_identity(&paired.identity, None, false)?;
    let hubs = home_hubs.iter().map(|h| (h.clone(), None)).collect();
    crate::hub_session::keep_home_hubs(&account.id, hubs).await?;
    if let Some(history) = paired.history.filter(|h| !h.is_empty()) {
        let path = crate::accounts::pending_history_path(&account.id)?;
        let json = serde_json::to_string(&history).map_err(|e| e.to_string())?;
        std::fs::write(path, json).map_err(|e| e.to_string())?;
    }
    // Now, not when the app opens the account: the person is asked for a name
    // first, and a DM written meanwhile could never be read here.
    if let Ok(dir) = crate::accounts::registered_account_dir(&account.id) {
        crate::auth_creds::AuthCredentials::new(paired.identity.clone())
            .publish_device_key(&home_hubs, &state.http_client, crate::key_store::of(dir))
            .await;
    }
    // The block list follows the identity: the new device starts with the
    // one the other devices synced. Best effort; it syncs again later.
    if let Ok(mut sync) = wavvon_sdk::prefs_blob::PrefsBlobSync::new(
        paired.identity.clone(),
        None,
        home_hubs,
        opts.call,
    ) {
        if let (Ok(Some(snapshot)), Ok(dir)) = (
            sync.pull().await,
            crate::accounts::registered_account_dir(&account.id),
        ) {
            let _ =
                crate::local_store::save_blocked_users_raw(&dir, &snapshot.contents.blocked_users);
        }
    }
    Ok(Linked { account, is_new })
}
