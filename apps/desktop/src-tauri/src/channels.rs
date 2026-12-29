use crate::hub_api::{plain_ok, typed_body};
use crate::state::{active_api, active_ws_tx, AppState, WsCommand};
use serde_json::Value;
use tauri::State;
use wavvon_sdk::generated::types::{
    CreateChannelBody, ReorderChannelsBody, SetChannelVisibilityBody, UpdateChannelBody,
};

/// `PATCH /channels/{channel_id}` with the fields given; the answer is only
/// checked for a refusal.
async fn patch_channel(
    state: &State<'_, AppState>,
    channel_id: &str,
    body: Value,
) -> Result<(), String> {
    let hub = active_api(state)?;
    let body: UpdateChannelBody = typed_body(body)?;
    hub.op_ok(|api| {
        let (channel_id, body) = (channel_id.to_string(), body.clone());
        async move {
            api.update_channel()
                .channel_id(channel_id)
                .body(body)
                .send()
                .await
        }
    })
    .await?;
    Ok(())
}

/// The open hub's channels, or those of another joined hub.
#[tauri::command]
pub(crate) async fn list_channels(
    hub_url: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    let hub = crate::state::api_or_active(&state, hub_url)?;
    hub.op_ok(|api| async move { api.list_channels().send().await })
        .await?
        .json()
        .map_err(|e| format!("Invalid: {e}"))
}

/// What the other hubs of an alliance call `:name:`.
#[tauri::command]
pub(crate) async fn list_alliance_emojis(
    alliance_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    active_api(&state)?
        .op_ok(|api| {
            let id = alliance_id.clone();
            async move { api.list_alliance_emojis().alliance_id(id).send().await }
        })
        .await?
        .json()
}

#[tauri::command]
pub(crate) async fn list_hub_emojis(
    state: State<'_, AppState>,
) -> Result<Vec<serde_json::Value>, String> {
    let hub = active_api(&state)?;
    hub.op_ok(|api| async move { api.list_emojis().send().await })
        .await?
        .json()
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
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body: CreateChannelBody = typed_body(serde_json::json!({
        "name": name,
        "parent_id": parent_id,
        "is_category": is_category,
        "description": description,
        "channel_type": channel_type,
        "banner_url": banner_url,
        "spawner_name_template": spawner_name_template,
        "nsfw": nsfw.unwrap_or(false),
    }))?;
    hub.op_json::<Value, _, _, _, _>(|api| {
        let body = body.clone();
        async move { api.create_channel().body(body).send().await }
    })
    .await
}

#[tauri::command]
pub(crate) async fn update_channel_description(
    channel_id: String,
    description: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    patch_channel(
        &state,
        &channel_id,
        serde_json::json!({ "description": description }),
    )
    .await
}

#[tauri::command]
pub(crate) async fn rename_channel(
    channel_id: String,
    name: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    patch_channel(&state, &channel_id, serde_json::json!({ "name": name })).await
}

#[tauri::command]
pub(crate) async fn move_channel(
    channel_id: String,
    parent_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    // A null parent_id moves the channel to the top level.
    patch_channel(
        &state,
        &channel_id,
        serde_json::json!({ "parent_id": parent_id }),
    )
    .await
}

#[tauri::command]
pub(crate) async fn update_channel_appearance(
    channel_id: String,
    icon: Option<String>,
    color: Option<String>,
    custom_icon_svg: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    // A null clears that part of the appearance.
    patch_channel(
        &state,
        &channel_id,
        serde_json::json!({ "icon": icon, "color": color, "custom_icon_svg": custom_icon_svg }),
    )
    .await
}

#[tauri::command]
pub(crate) async fn set_forum_require_tag(
    channel_id: String,
    require_tag: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    patch_channel(
        &state,
        &channel_id,
        serde_json::json!({ "forum_require_tag": require_tag }),
    )
    .await
}

/// Seconds between one member's messages in this channel, 0 to turn slowmode off.
#[tauri::command]
pub(crate) async fn set_channel_slowmode(
    channel_id: String,
    secs: i32,
    state: State<'_, AppState>,
) -> Result<(), String> {
    patch_channel(
        &state,
        &channel_id,
        serde_json::json!({ "slowmode_secs": secs }),
    )
    .await
}

#[tauri::command]
pub(crate) async fn set_channel_nsfw(
    channel_id: String,
    nsfw: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    patch_channel(&state, &channel_id, serde_json::json!({ "nsfw": nsfw })).await
}

/// Shown on arrival (channel-browse.md): `None` makes a channel inherit its
/// category's.
#[tauri::command]
pub(crate) async fn set_channel_default_shown(
    channel_id: String,
    default_shown: Option<bool>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    patch_channel(
        &state,
        &channel_id,
        serde_json::json!({ "default_shown": default_shown }),
    )
    .await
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
    match shown {
        Some(shown) => {
            let body = SetChannelVisibilityBody { shown };
            hub.op_ok(|api| {
                let (channel_id, body) = (channel_id.clone(), body.clone());
                async move {
                    api.set_channel_visibility()
                        .channel_id(channel_id)
                        .body(body)
                        .send()
                        .await
                }
            })
            .await?;
        }
        None => {
            hub.op_ok(|api| {
                let channel_id = channel_id.clone();
                async move {
                    api.reset_channel_visibility()
                        .channel_id(channel_id)
                        .send()
                        .await
                }
            })
            .await?;
        }
    }
    Ok(())
}

/// Switch a channel between text and voice; both keep their chat.
#[tauri::command]
pub(crate) async fn set_channel_type(
    channel_id: String,
    channel_type: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    patch_channel(
        &state,
        &channel_id,
        serde_json::json!({ "channel_type": channel_type }),
    )
    .await
}

#[tauri::command]
pub(crate) async fn reorder_channels(
    channel_ids: Vec<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let body = ReorderChannelsBody { channel_ids };
    hub.op_ok(|api| {
        let body = body.clone();
        async move { api.reorder_channels().body(body).send().await }
    })
    .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn delete_channel(
    channel_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.op_ok(|api| {
        let channel_id = channel_id.clone();
        async move { api.delete_channel().channel_id(channel_id).send().await }
    })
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
    let body: UpdateChannelBody =
        typed_body(serde_json::json!({ "banner_file_id": banner_file_id }))?;
    plain_ok(
        hub.op(|api| {
            let (channel_id, body) = (channel_id.clone(), body.clone());
            async move {
                api.update_channel()
                    .channel_id(channel_id)
                    .body(body)
                    .send()
                    .await
            }
        })
        .await,
    )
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
    let body: UpdateChannelBody = typed_body(serde_json::Value::Object(body))?;
    plain_ok(
        hub.op(|api| {
            let (channel_id, body) = (channel_id.clone(), body.clone());
            async move {
                api.update_channel()
                    .channel_id(channel_id)
                    .body(body)
                    .send()
                    .await
            }
        })
        .await,
    )
}

/// Everyone who can read a channel shared in an alliance, over every hub of it.
#[tauri::command]
pub(crate) async fn get_channel_members(
    channel_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    let members: Vec<Value> = hub
        .op_ok(|api| {
            let channel_id = channel_id.clone();
            async move {
                api.list_channel_members()
                    .channel_id(channel_id)
                    .send()
                    .await
            }
        })
        .await?
        .json()?;
    Ok(members
        .into_iter()
        .map(|m| crate::admin::with_absolute_crest(m, hub.hub_url()))
        .collect())
}

/// What the member may do in a channel, as the hub that owns it resolves it.
#[tauri::command]
pub(crate) async fn get_my_channel_permissions(
    channel_id: String,
    hub_url: Option<String>,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    crate::state::api_or_active(&state, hub_url)?
        .op_ok(|api| {
            let channel_id = channel_id.clone();
            async move {
                api.get_channel_my_permissions()
                    .channel_id(channel_id)
                    .send()
                    .await
            }
        })
        .await?
        .json()
}
