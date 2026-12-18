use crate::hub_api::status_answer;
use crate::state::{active_api, AppState};
use serde_json::Value;
use tauri::State;
use wavvon_sdk::generated::types::{
    IssueAdminBadgeBody, UpdateAdminSettingsListingBody, UpdateAdminSettingsTagsBody,
};

#[tauri::command]
pub(crate) async fn get_discovery_settings(
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    let res = hub
        .op(|api| async move { api.get_admin_settings_tags().send().await })
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status()));
    }
    let body: serde_json::Value = res.json().map_err(|e| e.to_string())?;
    let tags = body["tags"].clone();
    let nsfw = body["nsfw"].as_bool().unwrap_or(false);
    Ok(serde_json::json!({ "self_tags": tags, "nsfw": nsfw, "emoji": body["emoji"] }))
}

#[tauri::command]
pub(crate) async fn set_discovery_tags(
    tags: Vec<String>,
    nsfw: bool,
    emoji: Option<std::collections::HashMap<String, String>>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let body = UpdateAdminSettingsTagsBody {
        tags,
        nsfw: Some(nsfw),
        emoji: emoji.map(Some),
    };
    let res = hub
        .op(|api| {
            let body = body.clone();
            async move { api.update_admin_settings_tags().body(body).send().await }
        })
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status()));
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn fetch_link_preview(
    hub_url: String,
    url: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let resp = hub
        .op(|api| {
            let url = url.clone();
            async move { api.get_preview().url(url).send().await }
        })
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status()));
    }
    resp.json::<Value>().map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn set_hub_listed(
    hub_url: String,
    listed: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let res = hub
        .op(|api| async move {
            api.update_admin_settings_listing()
                .body(UpdateAdminSettingsListingBody { listed })
                .send()
                .await
        })
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status()));
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Badges
// ---------------------------------------------------------------------------

#[tauri::command]
pub(crate) async fn list_badges(state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    status_answer(
        hub.op(|api| async move { api.list_badges().send().await })
            .await,
    )?
    .json::<serde_json::Value>()
}

#[tauri::command]
pub(crate) async fn list_pending_badges(
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    status_answer(
        hub.op(|api| async move { api.list_pending_badges().send().await })
            .await,
    )?
    .json::<serde_json::Value>()
}

#[tauri::command]
pub(crate) async fn accept_badge(
    badge_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let res = hub
        .op(|api| {
            let id = badge_id.clone();
            async move { api.accept_pending_badge().id(id).send().await }
        })
        .await;
    status_answer(res).map(|_| ())
}

#[tauri::command]
pub(crate) async fn decline_badge(
    badge_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let res = hub
        .op(|api| {
            let id = badge_id.clone();
            async move { api.decline_pending_badge().id(id).send().await }
        })
        .await;
    status_answer(res).map(|_| ())
}

#[tauri::command]
pub(crate) async fn remove_badge(
    badge_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let res = hub
        .op(|api| {
            let id = badge_id.clone();
            async move { api.delete_badge().id(id).send().await }
        })
        .await;
    status_answer(res).map(|_| ())
}

#[tauri::command]
pub(crate) async fn grant_badge(
    target_hub_url: String,
    label: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let body: IssueAdminBadgeBody = crate::hub_api::typed_body(
        serde_json::json!({ "recipient_hub_url": target_hub_url, "label": label }),
    )?;
    let res = hub
        .op(|api| {
            let body = body.clone();
            async move { api.issue_admin_badge().body(body).send().await }
        })
        .await;
    status_answer(res).map(|_| ())
}
