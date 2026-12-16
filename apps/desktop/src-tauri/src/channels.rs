use crate::state::{active_api, active_ws_tx, AppState, WsCommand};
use crate::types::ChannelInfo;
use tauri::State;

#[tauri::command]
pub(crate) async fn list_channels(state: State<'_, AppState>) -> Result<Vec<ChannelInfo>, String> {
    let hub = active_api(&state)?;
    hub.get("/channels")
        .send()
        .await
        .map_err(|e| format!("Failed: {e}"))?
        .json()
        .map_err(|e| format!("Invalid: {e}"))
}

#[tauri::command]
pub(crate) async fn list_hub_emojis(
    state: State<'_, AppState>,
) -> Result<Vec<serde_json::Value>, String> {
    let hub = active_api(&state)?;
    hub.get("/emojis")
        .send()
        .await
        .map_err(|e| e.to_string())?
        .json()
        .map_err(|e| e.to_string())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) async fn create_channel(
    name: String,
    parent_id: Option<String>,
    is_category: bool,
    description: Option<String>,
    channel_type: Option<String>,
    banner_url: Option<String>,
    spawner_name_template: Option<String>,
    nsfw: Option<bool>,
    state: State<'_, AppState>,
) -> Result<ChannelInfo, String> {
    let hub = active_api(&state)?;
    hub.post("/channels")
        .json(&serde_json::json!({
            "name": name,
            "parent_id": parent_id,
            "is_category": is_category,
            "description": description,
            "channel_type": channel_type,
            "banner_url": banner_url,
            "spawner_name_template": spawner_name_template,
            "nsfw": nsfw.unwrap_or(false),
        }))
        .send_json()
        .await
}

#[tauri::command]
pub(crate) async fn update_channel_description(
    channel_id: String,
    description: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.patch(format!("/channels/{channel_id}"))
        .json(&serde_json::json!({ "description": description }))
        .send_ok()
        .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn rename_channel(
    channel_id: String,
    name: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.patch(format!("/channels/{channel_id}"))
        .json(&serde_json::json!({ "name": name }))
        .send_ok()
        .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn move_channel(
    channel_id: String,
    parent_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let body = serde_json::json!({ "parent_id": parent_id });
    hub.patch(format!("/channels/{channel_id}"))
        .json(&body)
        .send_ok()
        .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn update_channel_appearance(
    channel_id: String,
    icon: Option<String>,
    color: Option<String>,
    custom_icon_svg: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let body =
        serde_json::json!({ "icon": icon, "color": color, "custom_icon_svg": custom_icon_svg });
    hub.patch(format!("/channels/{channel_id}"))
        .json(&body)
        .send_ok()
        .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn set_forum_require_tag(
    channel_id: String,
    require_tag: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.patch(format!("/channels/{channel_id}"))
        .json(&serde_json::json!({ "forum_require_tag": require_tag }))
        .send_ok()
        .await?;
    Ok(())
}

/// Seconds between one member's messages in this channel, 0 to turn slowmode off.
#[tauri::command]
pub(crate) async fn set_channel_slowmode(
    channel_id: String,
    secs: i32,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.patch(format!("/channels/{channel_id}"))
        .json(&serde_json::json!({ "slowmode_secs": secs }))
        .send_ok()
        .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn set_channel_nsfw(
    channel_id: String,
    nsfw: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.patch(format!("/channels/{channel_id}"))
        .json(&serde_json::json!({ "nsfw": nsfw }))
        .send_ok()
        .await?;
    Ok(())
}

/// Shown on arrival (channel-browse.md): `None` makes a channel inherit its
/// category's.
#[tauri::command]
pub(crate) async fn set_channel_default_shown(
    channel_id: String,
    default_shown: Option<bool>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.patch(format!("/channels/{channel_id}"))
        .json(&serde_json::json!({ "default_shown": default_shown }))
        .send_ok()
        .await?;
    Ok(())
}

/// The member's own choice for one channel; `None` goes back to what the hub
/// shows on arrival.
#[tauri::command]
pub(crate) async fn set_channel_visibility(
    channel_id: String,
    shown: Option<bool>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let url = format!("/channels/{channel_id}/visibility");
    let req = match shown {
        Some(shown) => hub.put(url).json(&serde_json::json!({ "shown": shown })),
        None => hub.delete(url),
    };
    req.send_ok().await?;
    Ok(())
}

/// Switch a channel between text and voice; both keep their chat.
#[tauri::command]
pub(crate) async fn set_channel_type(
    channel_id: String,
    channel_type: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.patch(format!("/channels/{channel_id}"))
        .json(&serde_json::json!({ "channel_type": channel_type }))
        .send_ok()
        .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn reorder_channels(
    channel_ids: Vec<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.post("/channels/reorder")
        .json(&serde_json::json!({ "channel_ids": channel_ids }))
        .send_ok()
        .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn delete_channel(
    channel_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.delete(format!("/channels/{channel_id}"))
        .send_ok()
        .await?;
    Ok(())
}

#[tauri::command]
pub(crate) fn subscribe_channel(
    channel_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tx = active_ws_tx(&state)?;
    tx.send(WsCommand::Subscribe(channel_id))
        .map_err(|_| "WS closed".to_string())
}

#[tauri::command]
pub(crate) fn unsubscribe_channel(
    channel_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tx = active_ws_tx(&state)?;
    tx.send(WsCommand::Unsubscribe(channel_id))
        .map_err(|_| "WS closed".to_string())
}

#[tauri::command]
pub(crate) fn set_typing(
    channel_id: String,
    typing: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tx = active_ws_tx(&state)?;
    let _ = tx.send(WsCommand::Typing { channel_id, typing });
    Ok(())
}

#[tauri::command]
pub(crate) fn set_dm_typing(
    conversation_id: String,
    typing: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tx = active_ws_tx(&state)?;
    let _ = tx.send(WsCommand::DmTyping {
        conversation_id,
        typing,
    });
    Ok(())
}

#[tauri::command]
pub(crate) async fn patch_channel_banner_file(
    channel_id: String,
    banner_file_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let resp = hub
        .patch(format!("/channels/{channel_id}"))
        .json(&serde_json::json!({ "banner_file_id": banner_file_id }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn patch_channel_banner_url(
    channel_id: String,
    banner_url: Option<String>,
    banner_file_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    // Only Some fields go in the body — the hub clears the other banner
    // source column when one is set, so sending an absent field as null
    // would wipe it (same omitted-vs-null trap as update_role).
    let mut body = serde_json::Map::new();
    if let Some(u) = banner_url {
        body.insert("banner_url".into(), serde_json::Value::String(u));
    }
    if let Some(id) = banner_file_id {
        body.insert("banner_file_id".into(), serde_json::Value::String(id));
    }
    let resp = hub
        .patch(format!("/channels/{channel_id}"))
        .json(&serde_json::Value::Object(body))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    Ok(())
}
