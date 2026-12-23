//! The invite directory listing of this identity (invite-directory.md), read
//! by identity id. The SDK files it under the identity id with the control
//! chain and signs it with the controller key, so only the master device
//! publishes or removes it.

use tauri::State;
use wavvon_sdk::directory::{Contact, Listing, ListingKind};

use crate::state::AppState;

/// This identity's listing document, or None when it has none.
#[tauri::command]
pub(crate) async fn directory_identity_get(
    directory_url: String,
    state: State<'_, AppState>,
) -> Result<Option<serde_json::Value>, String> {
    let identity_id = crate::accounts::active_identity_id()?;
    let res = state
        .http_client
        .get(format!(
            "{}/api/identities/{identity_id}",
            directory_url.trim_end_matches('/')
        ))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if res.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    let status = res.status();
    let body: serde_json::Value = res.json().await.unwrap_or_default();
    if !status.is_success() {
        return Err(body["error"]
            .as_str()
            .map_or_else(|| format!("HTTP {status}"), str::to_owned));
    }
    Ok(Some(body["doc"].clone()))
}

/// Whether this device can publish: it holds the controller key.
#[tauri::command]
pub(crate) fn directory_identity_can_publish() -> Result<bool, String> {
    Ok(crate::accounts::active_identity()?.is_master())
}

/// Publishes (or replaces) this identity's listing as a person, with invites
/// routed to `home_hub`.
#[tauri::command]
pub(crate) async fn directory_identity_publish(
    directory_url: String,
    home_hub: String,
    name: String,
    tagline: String,
    tags: Vec<String>,
    languages: Vec<String>,
) -> Result<(), String> {
    let identity = crate::accounts::active_identity()?;
    let listing = Listing {
        tagline,
        kind: ListingKind::Person,
        tags,
        languages,
        ..Listing::new(name, Contact::HomeHub(home_hub))
    };
    wavvon_sdk::publish_listing(&identity, &listing, &directory_url)
        .await
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// Sends the signed delete. Ok even when there was no listing.
#[tauri::command]
pub(crate) async fn directory_identity_unpublish(directory_url: String) -> Result<(), String> {
    let identity = crate::accounts::active_identity()?;
    wavvon_sdk::unpublish_listing(&identity, &directory_url)
        .await
        .map(|_| ())
        .map_err(|e| e.to_string())
}
