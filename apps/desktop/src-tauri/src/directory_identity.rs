//! The invite directory listing of this identity (invite-directory.md), read by
//! identity id. Publishing a listing is signed by a key the directory checks
//! against the identity, and the directory does not verify an identity id
//! through its control chain yet: the frontend shows publishing disabled with
//! the reason (`findable.unavailable`), as web does.

use tauri::State;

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
