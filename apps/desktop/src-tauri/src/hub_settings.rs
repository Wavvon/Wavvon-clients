//! The hub-settings calls the shared admin pages make: attachments, the invite
//! landing, the crest, widgets, custom emoji, themes and languages. Each is its
//! own command over one typed operation of the SDK.
//!
//! The shared pages read a refusal as `<status>:<body>` (and the widget section
//! strips the status again), so every command here answers in that shape, and a
//! transport failure carries no status.

use serde_json::Value;
use tauri::State;
use wavvon_sdk::generated::types::{
    CreateAdminEmojiBody, CrestPolicy, PutCrestBody, RenameAdminEmojiBody, UpdateHubBody,
    WidgetInput,
};

use crate::hub_api::{typed_body, HubApi};
use crate::state::{active_api, AppState};
use crate::stickers::status_error;

/// The body of a 2xx answer, or the refusal as `<status>:<body>`.
pub(crate) async fn relayed<T, E, F, Fut>(hub: &HubApi, f: F) -> Result<String, String>
where
    F: Fn(wavvon_sdk::generated::Client) -> Fut,
    Fut: std::future::Future<
        Output = Result<wavvon_sdk::generated::ResponseValue<T>, wavvon_sdk::generated::Error<E>>,
    >,
    E: std::fmt::Debug,
{
    let resp = hub.op(f).await.map_err(|e| format!("Failed: {e}"))?;
    let status = resp.status();
    let text = resp.text();
    if !status.is_success() {
        return Err(status_error(status, text));
    }
    Ok(text)
}

/// `relayed`, with the body as the hub sent it; an empty body is `null`.
pub(crate) async fn relayed_json<T, E, F, Fut>(hub: &HubApi, f: F) -> Result<Value, String>
where
    F: Fn(wavvon_sdk::generated::Client) -> Fut,
    Fut: std::future::Future<
        Output = Result<wavvon_sdk::generated::ResponseValue<T>, wavvon_sdk::generated::Error<E>>,
    >,
    E: std::fmt::Debug,
{
    let text = relayed(hub, f).await?;
    if text.is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_str(&text).map_err(|e| format!("Invalid: {e}"))
}

#[tauri::command]
pub(crate) async fn hub_settings_get(state: State<'_, AppState>) -> Result<Value, String> {
    let hub = active_api(&state)?;
    relayed_json(
        &hub,
        |api| async move { api.get_hub_settings().send().await },
    )
    .await
}

#[tauri::command]
pub(crate) async fn hub_settings_patch(
    body: Value,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body: UpdateHubBody = typed_body(body)?;
    relayed_json(&hub, |api| {
        let body = body.clone();
        async move { api.update_hub().body(body).send().await }
    })
    .await
}

#[tauri::command]
pub(crate) async fn crest_policy_get(state: State<'_, AppState>) -> Result<Value, String> {
    let hub = active_api(&state)?;
    relayed_json(
        &hub,
        |api| async move { api.get_crest_policy().send().await },
    )
    .await
}

#[tauri::command]
pub(crate) async fn crest_policy_put(
    body: Value,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body: CrestPolicy = typed_body(body)?;
    relayed_json(&hub, |api| {
        let body = body.clone();
        async move { api.put_crest_policy().body(body).send().await }
    })
    .await
}

#[tauri::command]
pub(crate) async fn crest_get(state: State<'_, AppState>) -> Result<Value, String> {
    let hub = active_api(&state)?;
    relayed_json(&hub, |api| async move { api.get_crest().send().await }).await
}

#[tauri::command]
pub(crate) async fn crest_put(body: Value, state: State<'_, AppState>) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body: PutCrestBody = typed_body(body)?;
    relayed_json(&hub, |api| {
        let body = body.clone();
        async move { api.put_crest().body(body).send().await }
    })
    .await
}

#[tauri::command]
pub(crate) async fn widget_list(state: State<'_, AppState>) -> Result<Value, String> {
    let hub = active_api(&state)?;
    relayed_json(&hub, |api| async move { api.list_widgets().send().await }).await
}

#[tauri::command]
pub(crate) async fn widget_create(
    body: Value,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body: WidgetInput = typed_body(body)?;
    relayed_json(&hub, |api| {
        let body = body.clone();
        async move { api.create_widget().body(body).send().await }
    })
    .await
}

#[tauri::command]
pub(crate) async fn widget_update(
    id: String,
    body: Value,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body: WidgetInput = typed_body(body)?;
    relayed_json(&hub, |api| {
        let (id, body) = (id.clone(), body.clone());
        async move { api.update_widget().id(id).body(body).send().await }
    })
    .await
}

#[tauri::command]
pub(crate) async fn widget_remove(id: String, state: State<'_, AppState>) -> Result<Value, String> {
    let hub = active_api(&state)?;
    relayed_json(&hub, |api| {
        let id = id.clone();
        async move { api.delete_widget().id(id).send().await }
    })
    .await
}

/// The preview is HTML, relayed as text.
#[tauri::command]
pub(crate) async fn widget_preview(
    body: Value,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body: WidgetInput = typed_body(body)?;
    let text = relayed(&hub, |api| {
        let body = body.clone();
        async move { api.preview_widget().body(body).send().await }
    })
    .await?;
    Ok(if text.is_empty() {
        Value::Null
    } else {
        Value::String(text)
    })
}

#[tauri::command]
pub(crate) async fn emoji_list(state: State<'_, AppState>) -> Result<Value, String> {
    let hub = active_api(&state)?;
    relayed_json(&hub, |api| async move { api.list_emojis().send().await }).await
}

#[tauri::command]
pub(crate) async fn emoji_upload(
    name: String,
    mime: String,
    data_b64: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body = CreateAdminEmojiBody {
        name,
        mime,
        data_b64,
    };
    relayed_json(&hub, |api| {
        let body = body.clone();
        async move { api.create_admin_emoji().body(body).send().await }
    })
    .await
}

#[tauri::command]
pub(crate) async fn emoji_delete(id: String, state: State<'_, AppState>) -> Result<Value, String> {
    let hub = active_api(&state)?;
    relayed_json(&hub, |api| {
        let id = id.clone();
        async move { api.delete_admin_emoji().id(id).send().await }
    })
    .await
}

#[tauri::command]
pub(crate) async fn emoji_rename(
    id: String,
    name: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body: RenameAdminEmojiBody = typed_body(serde_json::json!({ "name": name }))?;
    relayed_json(&hub, |api| {
        let (id, body) = (id.clone(), body.clone());
        async move { api.rename_admin_emoji().id(id).body(body).send().await }
    })
    .await
}

#[tauri::command]
pub(crate) async fn hub_themes_list(state: State<'_, AppState>) -> Result<Value, String> {
    let hub = active_api(&state)?;
    relayed_json(
        &hub,
        |api| async move { api.list_hub_themes().send().await },
    )
    .await
}

#[tauri::command]
pub(crate) async fn hub_theme_use(id: String, state: State<'_, AppState>) -> Result<Value, String> {
    let hub = active_api(&state)?;
    relayed_json(&hub, |api| {
        let id = id.clone();
        async move { api.use_hub_theme().id(id).send().await }
    })
    .await
}

#[tauri::command]
pub(crate) async fn hub_theme_remove(
    id: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    relayed_json(&hub, |api| {
        let id = id.clone();
        async move { api.delete_hub_theme().id(id).send().await }
    })
    .await
}

#[tauri::command]
pub(crate) async fn hub_language_remove(
    sha256: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    relayed_json(&hub, |api| {
        let sha256 = sha256.clone();
        async move { api.delete_hub_language().sha256(sha256).send().await }
    })
    .await
}
