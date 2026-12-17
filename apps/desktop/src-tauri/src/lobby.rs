use crate::http::{public, refusal_text, url_of, ATTEMPT_TIMEOUT, MAX_ATTEMPTS};
use crate::hub_api::{read_answer, read_ok, typed_body};
use crate::state::AppState;
use serde_json::Value;
use tauri::State;
use wavvon_sdk::generated::types::{
    ListAdminSurveyResponsesStatus, PatchAdminSettingsChallengeBody, PatchAdminSettingsLobbyBody,
    SetAdminApplicationBody, SetAdminSurveyBody, SubmitApplicationBody, SubmitLobbyPowBody,
    SubmitSurveyBody,
};

// =============================================================================
// Security Level Lobby
// =============================================================================

#[tauri::command]
pub(crate) async fn lobby_status(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    read_answer(
        hub.op(|api| async move { api.get_lobby_status().send().await })
            .await,
    )
}

#[tauri::command]
pub(crate) async fn lobby_submit_proof(
    hub_url: String,
    pow_proof: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let body = SubmitLobbyPowBody { pow_proof };
    read_answer(
        hub.op(|api| {
            let body = body.clone();
            async move { api.submit_lobby_pow().body(body).send().await }
        })
        .await,
    )
}

#[tauri::command]
pub(crate) async fn lobby_get_welcome(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    read_answer(
        hub.op(|api| async move { api.get_lobby_welcome().send().await })
            .await,
    )
}

#[tauri::command]
pub(crate) async fn set_lobby_settings(
    hub_url: String,
    lobby_enabled: bool,
    welcome_md: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let body = PatchAdminSettingsLobbyBody {
        lobby_enabled: Some(lobby_enabled),
        welcome_md: welcome_md.map(Some),
    };
    read_ok(
        hub.op(|api| {
            let body = body.clone();
            async move { api.patch_admin_settings_lobby().body(body).send().await }
        })
        .await,
    )
}

// =============================================================================
// Admission challenge
// =============================================================================

#[tauri::command]
pub(crate) async fn challenge_fetch(hub_url: String, pubkey: String) -> Result<Value, String> {
    let url = url_of(&hub_url, &format!("/challenge/new?pubkey={pubkey}"));
    let hub = public(&hub_url, MAX_ATTEMPTS, ATTEMPT_TIMEOUT).map_err(|e| refusal_text(e, &url))?;
    hub.call_json(|api| {
        let pubkey = pubkey.clone();
        async move { api.get_new_challenge().pubkey(pubkey).send().await }
    })
    .await
    .map_err(|e| refusal_text(e, &url))
}

#[tauri::command]
pub(crate) async fn challenge_submit(
    hub_url: String,
    id: String,
    pubkey: String,
    answer: Option<String>,
) -> Result<Value, String> {
    let url = url_of(&hub_url, "/challenge/verify");
    let hub = public(&hub_url, MAX_ATTEMPTS, ATTEMPT_TIMEOUT).map_err(|e| refusal_text(e, &url))?;
    let body = wavvon_sdk::generated::types::VerifyChallengeBody { id, pubkey, answer };
    hub.call_json(|api| {
        let body = body.clone();
        async move { api.verify_challenge().body(body).send().await }
    })
    .await
    .map_err(|e| refusal_text(e, &url))
}

#[tauri::command]
pub(crate) async fn set_challenge_settings(
    hub_url: String,
    challenge_mode: String,
    challenge_difficulty: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let body: PatchAdminSettingsChallengeBody = typed_body(serde_json::json!({
        "challenge_mode": challenge_mode,
        "challenge_difficulty": challenge_difficulty,
    }))?;
    read_ok(
        hub.op(|api| {
            let body = body.clone();
            async move { api.patch_admin_settings_challenge().body(body).send().await }
        })
        .await,
    )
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
    read_answer(
        hub.op(|api| async move { api.get_survey_current().send().await })
            .await,
    )
}

#[tauri::command]
pub(crate) async fn survey_submit(
    hub_url: String,
    survey_id: String,
    answers: Vec<Value>,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let body: SubmitSurveyBody =
        typed_body(serde_json::json!({ "survey_id": survey_id, "answers": answers }))?;
    read_answer(
        hub.op(|api| {
            let body = body.clone();
            async move { api.submit_survey().body(body).send().await }
        })
        .await,
    )
}

/// The hub's join application (join-forms.md), for a joiner it holds pending.
#[tauri::command]
pub(crate) async fn application_form(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<Option<Value>, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    read_answer(
        hub.op(|api| async move { api.get_application().send().await })
            .await,
    )
}

/// The join application read before joining (join-forms.md), from the public
/// `GET /application`: there is no session yet. Any failure answers `None`,
/// which only skips the preview, since the form comes back on the pending
/// screen after the join.
#[tauri::command]
pub(crate) async fn application_preview(hub_url: String) -> Result<Option<Value>, String> {
    let Ok(hub) = public(&hub_url, MAX_ATTEMPTS, ATTEMPT_TIMEOUT) else {
        return Ok(None);
    };
    let Ok(survey) = hub
        .call_json(|api| async move { api.get_application().send().await })
        .await
    else {
        return Ok(None);
    };
    Ok((!survey.is_null()).then_some(survey))
}

#[tauri::command]
pub(crate) async fn application_status(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    read_answer(
        hub.op(|api| async move { api.get_application_status().send().await })
            .await,
    )
}

#[tauri::command]
pub(crate) async fn application_submit(
    hub_url: String,
    survey_id: String,
    answers: Vec<Value>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let body: SubmitApplicationBody =
        typed_body(serde_json::json!({ "survey_id": survey_id, "answers": answers }))?;
    read_ok(
        hub.op(|api| {
            let body = body.clone();
            async move { api.submit_application().body(body).send().await }
        })
        .await,
    )
}

/// Which join form an admin command edits: the onboarding survey when absent,
/// the join application when asked. Anything else is a caller bug, said so.
/// True for the application.
fn is_application_form(form: Option<&str>) -> Result<bool, String> {
    match form {
        None | Some("survey") => Ok(false),
        Some("application") => Ok(true),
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
    let res = if is_application_form(form.as_deref())? {
        hub.op(|api| async move { api.get_admin_application().send().await })
            .await
    } else {
        hub.op(|api| async move { api.get_admin_survey().send().await })
            .await
    };
    read_answer(res)
}

#[tauri::command]
pub(crate) async fn survey_admin_put(
    hub_url: String,
    survey: Value,
    form: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let res = if is_application_form(form.as_deref())? {
        let body: SetAdminApplicationBody = typed_body(survey)?;
        hub.op(|api| {
            let body = body.clone();
            async move { api.set_admin_application().body(body).send().await }
        })
        .await
    } else {
        let body: SetAdminSurveyBody = typed_body(survey)?;
        hub.op(|api| {
            let body = body.clone();
            async move { api.set_admin_survey().body(body).send().await }
        })
        .await
    };
    read_ok(res)
}

#[tauri::command]
pub(crate) async fn survey_admin_responses(
    hub_url: String,
    status: String,
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let status: ListAdminSurveyResponsesStatus = status
        .parse()
        .map_err(|_| format!("unsupported response status: {status}"))?;
    crate::paging::walk_pages_with(
        move |cursor, limit| {
            let hub = hub.clone();
            async move {
                hub.op_json::<Vec<Value>, _, _, _, _>(|api| {
                    let cursor = cursor.clone();
                    async move {
                        let mut req = api
                            .list_admin_survey_responses()
                            .limit(limit as i64)
                            .status(status);
                        if let Some(c) = cursor {
                            req = req.cursor(c);
                        }
                        req.send().await
                    }
                })
                .await
            }
        },
        crate::paging::field("response_id"),
        "survey_admin_responses",
    )
    .await
}
