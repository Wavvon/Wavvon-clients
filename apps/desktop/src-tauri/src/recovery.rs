use crate::state::AppState;
use reqwest::Method;
use tauri::State;
use wavvon_sdk::recovery::{RecoveryRequestBundle, RecoverySettings};
use wavvon_sdk::{AuthSession, Client, Error, HubCallOptions};

// This module used to be `farm.rs`. The farm commands went with the
// hub-creation flow — a client has no farm concept — but the identity
// recovery and key-rotation commands had only ever been filed here by
// accident, and they stay.

// =============================================================================
// Recovery contacts + key rotation
// =============================================================================

/// What the frontend reads: the hub's own explanation of a refusal, not the
/// SDK's wrapper around it.
fn hub_error(e: Error) -> String {
    match e {
        Error::Status { body, .. } => body,
        other => other.to_string(),
    }
}

/// An SDK client on the session this shell already holds for `hub_url`, for
/// the member-side routes the SDK exposes on `Client`.
async fn session_client(state: &AppState, hub_url: &str) -> Result<Client, String> {
    let wanted = hub_url.trim_end_matches('/');
    let (token, canonical_pubkey, hub_id) = state
        .hubs
        .lock()
        .map_err(|e| e.to_string())?
        .values()
        .find(|h| h.hub_url.trim_end_matches('/') == wanted)
        .map(|h| {
            (
                h.token.clone(),
                h.canonical_pubkey.clone(),
                h.hub_id.clone(),
            )
        })
        .ok_or_else(|| format!("No active session for hub: {hub_url}"))?;
    crate::auth_creds::load_active_credentials()?
        .adopt_session(
            wanted,
            &state.http_client,
            AuthSession {
                token,
                scope: "member".to_string(),
                canonical_pubkey,
            },
            Some(hub_id.as_str()).filter(|id| !id.is_empty() && !id.starts_with("alliance-visit:")),
            None,
            |_| {},
        )
        .await
}

/// `GET /recovery/contacts` — the full owner designation (threshold +
/// contact list) in one shot, matching the shared `RecoveryContactsSection`
/// UI's bulk-textarea-and-threshold editing model.
#[tauri::command]
pub(crate) async fn get_recovery_contacts(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<RecoverySettings, String> {
    let client = session_client(&state, &hub_url).await?;
    wavvon_sdk::recovery::get_recovery_contacts(&client)
        .await
        .map_err(hub_error)
}

/// `GET /recovery/requests/to-attest` — open requests naming this account as
/// a recovery contact. `None` when the hub lacks `recovery.attest.requests`, so the
/// caller keeps the request-id field instead of reading a 404 as "none".
#[tauri::command]
pub(crate) async fn list_recovery_requests_to_attest(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<Option<serde_json::Value>, String> {
    let client = session_client(&state, &hub_url).await?;
    let requests = wavvon_sdk::recovery::list_recovery_requests_to_attest(&client)
        .await
        .map_err(hub_error)?;
    requests
        .map(|r| serde_json::to_value(r).map_err(|e| e.to_string()))
        .transpose()
}

/// `PUT /recovery/contacts` — replaces the whole contact list + threshold.
#[tauri::command]
pub(crate) async fn set_recovery_contacts(
    hub_url: String,
    threshold: u32,
    contacts: Vec<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let client = session_client(&state, &hub_url).await?;
    wavvon_sdk::recovery::set_recovery_contacts(&client, threshold, &contacts)
        .await
        .map_err(hub_error)
}

#[tauri::command]
pub(crate) async fn remove_recovery_contact(
    hub_url: String,
    pubkey: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let client = session_client(&state, &hub_url).await?;
    wavvon_sdk::recovery::remove_recovery_contact(&client, &pubkey)
        .await
        .map_err(hub_error)
}

/// `GET /admin/recovery/pending`: the recovery requests an admin decides.
#[tauri::command]
pub(crate) async fn list_admin_recovery_requests(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let client = session_client(&state, &hub_url).await?;
    client
        .request(Method::GET, "/admin/recovery/pending", &[], None)
        .await
        .and_then(|r| r.json())
        .map_err(hub_error)
}

/// `POST /admin/recovery/{id}/approve` or `/deny`.
#[tauri::command]
pub(crate) async fn decide_recovery_request(
    hub_url: String,
    request_id: String,
    approve: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    // The id goes into the path.
    if request_id.is_empty()
        || !request_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("invalid request id".into());
    }
    let client = session_client(&state, &hub_url).await?;
    let verb = if approve { "approve" } else { "deny" };
    let path = format!("/admin/recovery/{request_id}/{verb}");
    let resp = client
        .request(Method::POST, &path, &[], None)
        .await
        .map_err(hub_error)?;
    if resp.is_success() {
        Ok(())
    } else {
        Err(resp.text())
    }
}

// The hub knows a user (and records their designated recovery contacts) by
// the pubkey they authenticate with — the identity key, NOT the derived
// multi-device master. Signing recovery envelopes with the master produced
// pubkeys the hub had never seen (attester rejected, wrong "new key"), so
// recovery operations use the active identity's seed itself.
fn active_recovery_seed() -> Result<zeroize::Zeroizing<[u8; 32]>, String> {
    crate::identity::active_seed().map_err(|e| format!("Load identity: {e}"))
}

/// `POST /recovery/rotate-key` — this device's active identity is always the
/// **new** key (identity-recovery.md: "O-new opens a rotation request").
/// `old_pubkey` is the lost identity the caller remembers/enters; unlike the
/// old inline-attestations shape, the hub now requires a `new_key_signature`
/// proof and rejects a non-empty `attestations` field outright.
#[tauri::command]
pub(crate) async fn submit_rotation_request(
    hub_url: String,
    old_pubkey: String,
    reason: Option<String>,
) -> Result<RecoveryRequestBundle, String> {
    let seed = active_recovery_seed()?;
    wavvon_sdk::recovery::open_rotation_request(
        &hub_url,
        &seed,
        &old_pubkey,
        reason.as_deref(),
        &HubCallOptions::default(),
    )
    .await
    .map_err(hub_error)
}

/// `GET /recovery/rotation-request/:id` — no auth. Used both by the
/// requester (status polling) and by a contact reviewing a pasted-in id.
#[tauri::command]
pub(crate) async fn get_rotation_request_bundle(
    hub_url: String,
    id: String,
) -> Result<RecoveryRequestBundle, String> {
    wavvon_sdk::recovery::get_rotation_request_bundle(&hub_url, &id, &HubCallOptions::default())
        .await
        .map_err(hub_error)
}

/// `POST /recovery/rotation-request/:id/attest` — this device's active
/// identity signs the bundle as the attesting contact. Crypto stays in Rust
/// (the master seed never enters the renderer).
#[tauri::command]
pub(crate) async fn attest_rotation_request(
    hub_url: String,
    id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let base = hub_url.trim_end_matches('/');
    let opts = HubCallOptions::default();
    let bundle = wavvon_sdk::recovery::get_rotation_request_bundle(base, &id, &opts)
        .await
        .map_err(hub_error)?;

    // Sign the key of the hub we authenticated to, never the one the
    // hub-supplied request carries (the SDK refuses a mismatch).
    let known = state
        .hubs
        .lock()
        .map_err(|e| e.to_string())?
        .values()
        .find(|h| h.hub_url.trim_end_matches('/') == base)
        .map(|h| h.hub_id.clone());

    let seed = active_recovery_seed()?;
    wavvon_sdk::recovery::attest_rotation_request(base, &seed, known.as_deref(), &bundle, &opts)
        .await
        .map_err(hub_error)
}
