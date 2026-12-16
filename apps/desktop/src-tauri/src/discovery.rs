use crate::state::{active_api, AppState};
use tauri::State;

#[tauri::command]
pub(crate) async fn get_discovery_settings(
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    let res = hub
        .get("/admin/settings/tags")
        .send()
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
    let mut body = serde_json::json!({ "tags": tags, "nsfw": nsfw });
    if let Some(emoji) = emoji {
        body["emoji"] = serde_json::json!(emoji);
    }
    let res = hub
        .patch("/admin/settings/tags")
        .json(&body)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status()));
    }
    Ok(())
}

#[derive(Debug, serde::Serialize, serde::Deserialize)]
pub(crate) struct LinkPreviewInfo {
    pub url: String,
    pub title: Option<String>,
    pub description: Option<String>,
    pub image_url: Option<String>,
}

#[tauri::command]
pub(crate) async fn fetch_link_preview(
    hub_url: String,
    url: String,
    state: State<'_, AppState>,
) -> Result<LinkPreviewInfo, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let encoded = crate::messages::urlencoding_emoji(&url);
    let resp = hub
        .get(format!("/preview?url={}", encoded))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status()));
    }
    resp.json::<LinkPreviewInfo>().map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn set_hub_listed(
    hub_url: String,
    listed: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let res = hub
        .patch("/admin/settings/listing")
        .json(&serde_json::json!({ "listed": listed }))
        .send()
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
    let res = hub.get("/badges").send().await.map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status()));
    }
    res.json::<serde_json::Value>().map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn list_pending_badges(
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    let res = hub
        .get("/badges/pending")
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status()));
    }
    res.json::<serde_json::Value>().map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn accept_badge(
    badge_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let res = hub
        .post(format!("/badges/pending/{}/accept", badge_id))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status()));
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn decline_badge(
    badge_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let res = hub
        .post(format!("/badges/pending/{}/decline", badge_id))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status()));
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn remove_badge(
    badge_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let res = hub
        .delete(format!("/badges/{}", badge_id))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status()));
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn grant_badge(
    target_hub_url: String,
    label: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let res = hub
        .post("/admin/badges/issued")
        .json(&serde_json::json!({ "recipient_hub_url": target_hub_url, "label": label }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status()));
    }
    Ok(())
}
