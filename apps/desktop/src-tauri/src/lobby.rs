use crate::http::SendRetrying;
use crate::state::AppState;
use serde_json::Value;
use tauri::State;

// =============================================================================
// Security Level Lobby
// =============================================================================

#[tauri::command]
pub(crate) async fn lobby_status(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let resp = hub
        .get("/lobby/status")
        .send()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    resp.json().map_err(|e| format!("Invalid response: {e}"))
}

#[tauri::command]
pub(crate) async fn lobby_submit_proof(
    hub_url: String,
    pow_proof: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let resp = hub
        .post("/lobby/submit-pow")
        .json(&serde_json::json!({ "pow_proof": pow_proof }))
        .send()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    resp.json().map_err(|e| format!("Invalid response: {e}"))
}

#[tauri::command]
pub(crate) async fn lobby_get_welcome(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let resp = hub
        .get("/lobby/welcome")
        .send()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    resp.json().map_err(|e| format!("Invalid response: {e}"))
}

#[tauri::command]
pub(crate) async fn set_lobby_settings(
    hub_url: String,
    lobby_enabled: bool,
    welcome_md: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let resp = hub
        .patch("/admin/settings/lobby")
        .json(&serde_json::json!({ "lobby_enabled": lobby_enabled, "welcome_md": welcome_md }))
        .send()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    Ok(())
}

// =============================================================================
// Admission challenge
// =============================================================================

#[tauri::command]
pub(crate) async fn challenge_fetch(
    hub_url: String,
    pubkey: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let base = hub_url.trim_end_matches('/');
    let resp = state
        .http_client
        .get(format!("{base}/challenge/new"))
        .query(&[("pubkey", &pubkey)])
        .send_retrying()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text().await.unwrap_or_default());
    }
    resp.json()
        .await
        .map_err(|e| format!("Invalid response: {e}"))
}

#[tauri::command]
pub(crate) async fn challenge_submit(
    hub_url: String,
    id: String,
    pubkey: String,
    answer: Option<String>,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let base = hub_url.trim_end_matches('/');
    let resp = state
        .http_client
        .post(format!("{base}/challenge/verify"))
        .json(&serde_json::json!({ "id": id, "pubkey": pubkey, "answer": answer }))
        .send_retrying()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text().await.unwrap_or_default());
    }
    resp.json()
        .await
        .map_err(|e| format!("Invalid response: {e}"))
}

#[tauri::command]
pub(crate) async fn set_challenge_settings(
    hub_url: String,
    challenge_mode: String,
    challenge_difficulty: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let resp = hub
        .patch("/admin/settings/challenge")
        .json(&serde_json::json!({
            "challenge_mode": challenge_mode,
            "challenge_difficulty": challenge_difficulty,
        }))
        .send()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    Ok(())
}

// =============================================================================
// Role Questionnaire / Onboarding Survey
// =============================================================================

#[tauri::command]
pub(crate) async fn survey_current(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<Option<Value>, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let resp = hub
        .get("/survey/current")
        .send()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    resp.json().map_err(|e| format!("Invalid response: {e}"))
}

#[tauri::command]
pub(crate) async fn survey_submit(
    hub_url: String,
    survey_id: String,
    answers: Vec<Value>,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let resp = hub
        .post("/survey/submit")
        .json(&serde_json::json!({ "survey_id": survey_id, "answers": answers }))
        .send()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    resp.json().map_err(|e| format!("Invalid response: {e}"))
}

/// The hub's join application (join-forms.md), for a joiner it holds pending.
#[tauri::command]
pub(crate) async fn application_form(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<Option<Value>, String> {
    application_get(&state, &hub_url, "application").await
}

/// The join application read before joining (join-forms.md), from the public
/// `GET /application`: there is no session yet. Any failure answers `None`,
/// which only skips the preview, since the form comes back on the pending
/// screen after the join.
#[tauri::command]
pub(crate) async fn application_preview(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<Option<Value>, String> {
    let base = hub_url.trim_end_matches('/');
    let Ok(resp) = state
        .http_client
        .get(format!("{base}/application"))
        .send_retrying()
        .await
    else {
        return Ok(None);
    };
    if !resp.status().is_success() {
        return Ok(None);
    }
    Ok(resp.json().await.unwrap_or(None))
}

#[tauri::command]
pub(crate) async fn application_status(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    application_get(&state, &hub_url, "application/status").await
}

async fn application_get<T: serde::de::DeserializeOwned>(
    state: &AppState,
    hub_url: &str,
    path: &str,
) -> Result<T, String> {
    let hub = crate::state::api_for(state, hub_url)?;
    let resp = hub
        .get(format!("/{path}"))
        .send()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    resp.json().map_err(|e| format!("Invalid response: {e}"))
}

#[tauri::command]
pub(crate) async fn application_submit(
    hub_url: String,
    survey_id: String,
    answers: Vec<Value>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let resp = hub
        .post("/application")
        .json(&serde_json::json!({ "survey_id": survey_id, "answers": answers }))
        .send()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    Ok(())
}

/// Which join form an admin command edits: the onboarding survey when absent,
/// the join application when asked. Anything else is a caller bug, said so.
fn admin_form_path(form: Option<&str>) -> Result<&'static str, String> {
    match form {
        None | Some("survey") => Ok("survey"),
        Some("application") => Ok("application"),
        Some(other) => Err(format!("unknown join form '{other}'")),
    }
}

#[tauri::command]
pub(crate) async fn survey_admin_get(
    hub_url: String,
    form: Option<String>,
    state: State<'_, AppState>,
) -> Result<Option<Value>, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let resp = hub
        .get(format!("/admin/{}", admin_form_path(form.as_deref())?))
        .send()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    resp.json().map_err(|e| format!("Invalid response: {e}"))
}

#[tauri::command]
pub(crate) async fn survey_admin_put(
    hub_url: String,
    survey: Value,
    form: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let resp = hub
        .put(format!("/admin/{}", admin_form_path(form.as_deref())?))
        .json(&survey)
        .send()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn survey_admin_responses(
    hub_url: String,
    status: String,
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    crate::paging::walk_pages(
        &hub,
        "/admin/survey/responses",
        &[("status", status)],
        crate::paging::field("response_id"),
        "survey_admin_responses",
    )
    .await
}
