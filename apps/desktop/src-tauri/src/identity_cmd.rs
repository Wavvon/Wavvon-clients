use crate::identity::Identity;
use crate::state::{active_api, AppState};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

#[tauri::command]
pub(crate) async fn get_recovery_phrase(app: AppHandle) -> Result<String, String> {
    let confirmed = app
        .dialog()
        .message(
            "Your recovery phrase unlocks every identity on this device. \
             Reveal it only if nobody can see your screen.",
        )
        .title("Reveal recovery phrase?")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Reveal".into(),
            "Cancel".into(),
        ))
        .blocking_show();
    if !confirmed {
        return Err("Cancelled".to_string());
    }
    let path = crate::identity::default_path().map_err(|e| e.to_string())?;
    let identity = Identity::load(&path).map_err(|e| e.to_string())?;
    Ok(identity.recovery_phrase().to_string())
}

/// Recovering a phrase brings that identity onto this device as an account of
/// its own (or finds it, if it is already here) and returns its id; the caller
/// switches to it. It never touches the active account: overwriting its
/// `identity.json` destroyed a seed that might never have been backed up,
/// and left the registry id naming a key the account no longer held.
#[tauri::command]
pub(crate) fn recover_identity_from_phrase(phrase: String) -> Result<String, String> {
    crate::accounts::account_from_phrase(&phrase)
}

/// This device's own signing pubkey, whatever any hub calls us.
pub(crate) fn device_public_key() -> Result<String, String> {
    let path = crate::identity::default_path().map_err(|e| e.to_string())?;
    let (identity, _) = Identity::load_or_create(&path).map_err(|e| e.to_string())?;
    Ok(identity.public_key_hex())
}

/// Who we are *to the hub we are looking at* — the pubkey that appears in its
/// roster, authors our messages and names our conversations. It is this
/// device's own key on most hubs and the master on any hub that first met this
/// identity through its self-signed cert (see HubSession::canonical_pubkey),
/// so the UI cannot use the device key to answer "is this mine". Web does the
/// same thing with IdentityRecord::canonical_pubkey (App.tsx).
#[tauri::command]
pub(crate) fn get_my_public_key(state: State<'_, AppState>) -> Result<String, String> {
    if let Some(canonical) = crate::state::active_canonical_pubkey(&state) {
        return Ok(canonical);
    }
    device_public_key()
}

// ---------------------------------------------------------------------------
// Public profile / directory
// ---------------------------------------------------------------------------

#[tauri::command]
pub(crate) async fn fetch_public_profile(
    hub_url: String,
    pubkey: String,
) -> Result<Option<serde_json::Value>, String> {
    let url = crate::http::url_of(&hub_url, &format!("/profile/{pubkey}"));
    let hub = crate::http::public(&hub_url, 1, crate::http::ATTEMPT_TIMEOUT)
        .map_err(|e| format!("Request failed: {}", crate::http::failure_text(&e, &url)))?;
    match hub
        .call_json(|api| {
            let pubkey = pubkey.clone();
            async move { api.get_profile().pubkey(pubkey).send().await }
        })
        .await
    {
        Ok(profile) => Ok(Some(profile)),
        Err(wavvon_sdk::Error::Status { status: 404, .. }) => Ok(None),
        Err(wavvon_sdk::Error::Decode(_)) => Err(format!(
            "Parse response: {}",
            crate::http::undecodable(&url)
        )),
        Err(e) if crate::http::refused_status(&e).is_some() => Err(format!(
            "Hub returned error: {}",
            crate::http::refusal_text(e, &url)
        )),
        Err(e) => Err(format!(
            "Request failed: {}",
            crate::http::failure_text(&e, &url)
        )),
    }
}

#[tauri::command]
pub(crate) async fn submit_to_directory(
    directory_url: String,
    tags: Vec<String>,
    languages: Vec<String>,
    bio: String,
    invite_code: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let hub_url = hub.hub_url().to_string();

    let body = wavvon_sdk::generated::types::SignAdminDirectoryListingBody {
        hub_url: hub_url.clone(),
        tags: tags.clone(),
        languages: languages.clone(),
        bio: bio.clone(),
        invite_code: Some(invite_code.clone()),
    };
    let sign_resp = hub
        .op(|api| {
            let body = body.clone();
            async move { api.sign_admin_directory_listing().body(body).send().await }
        })
        .await
        .map_err(|e| format!("Sign request failed: {e}"))?;

    if !sign_resp.status().is_success() {
        return Err(format!("Hub refused to sign: {}", sign_resp.text()));
    }

    let signed: serde_json::Value = sign_resp
        .json()
        .map_err(|e| format!("Sign response decode: {e}"))?;

    let dir_base = directory_url.trim_end_matches('/');
    let submit_resp = state
        .http_client
        .post(format!("{dir_base}/api/hubs"))
        .json(&serde_json::json!({
            "hub_url": hub_url,
            "tags": tags,
            "languages": languages,
            "bio": bio,
            "invite_code": invite_code,
            "canonical_payload": signed["canonical_payload"],
            "hub_pubkey": signed["hub_pubkey"],
            "signature": signed["signature"],
        }))
        .send()
        .await
        .map_err(|e| format!("Directory submit failed: {e}"))?;

    if !submit_resp.status().is_success() {
        return Err(format!(
            "Directory rejected submission: {}",
            submit_resp.text().await.unwrap_or_default()
        ));
    }

    Ok(())
}
