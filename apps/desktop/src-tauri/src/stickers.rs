//! Sticker routes (stickers.md section 5), the soundboard edits the shared
//! admin pages speak, and the theme and language packages. Each command is one
//! typed operation of the SDK (or one of its upload helpers). The shared pages
//! read a refusal as `<status>:<body>`, so every command here answers in that
//! shape, and a transport failure carries no status.

use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use serde_json::Value;
use tauri::State;
use wavvon_sdk::generated::types::{
    CreateStickerPackBody, EnsureChannelStickerBody, HoldStickerBody, RenamePackStickerBody,
    RenameStickerPackBody, UpdateSoundboardSettingsBody, UpdateSoundboardSoundBody,
};
use wavvon_sdk::FilePart;

use crate::hub_api::typed_body;
use crate::hub_settings::relayed_json;
use crate::state::{active_api, AppState};

/// Errors read `<status>:<body>` so the shared UI can map a status to a
/// sentence; a transport failure has no status and no prefix.
pub(crate) fn status_error(status: reqwest::StatusCode, body: String) -> String {
    format!("{}:{}", status.as_u16(), body)
}

/// A pack or sticker id as a path segment: the UI only ever passes the ids
/// the hub gave it.
fn checked_id<'a>(id: &'a str, what: &str) -> Result<&'a str, String> {
    if id.is_empty() || id.contains('/') {
        return Err(format!("bad {what} id"));
    }
    Ok(id)
}

#[tauri::command]
pub(crate) async fn sticker_packs_list(state: State<'_, AppState>) -> Result<Value, String> {
    let hub = active_api(&state)?;
    relayed_json(
        &hub,
        |api| async move { api.list_sticker_packs().send().await },
    )
    .await
}

#[tauri::command]
pub(crate) async fn sticker_pack_create(
    name: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body: CreateStickerPackBody = typed_body(serde_json::json!({ "name": name }))?;
    relayed_json(&hub, |api| {
        let body = body.clone();
        async move { api.create_sticker_pack().body(body).send().await }
    })
    .await
}

#[tauri::command]
pub(crate) async fn sticker_pack_rename(
    pack_id: String,
    name: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body: RenameStickerPackBody = typed_body(serde_json::json!({ "name": name }))?;
    relayed_json(&hub, |api| {
        let (pack_id, body) = (pack_id.clone(), body.clone());
        async move {
            api.rename_sticker_pack()
                .pack_id(pack_id)
                .body(body)
                .send()
                .await
        }
    })
    .await
}

#[tauri::command]
pub(crate) async fn sticker_pack_delete(
    pack_id: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    relayed_json(&hub, |api| {
        let pack_id = pack_id.clone();
        async move { api.delete_sticker_pack().pack_id(pack_id).send().await }
    })
    .await
}

#[tauri::command]
pub(crate) async fn sticker_upload(
    pack_id: String,
    name: String,
    file_b64: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    checked_id(&pack_id, "pack")?;
    let hub = active_api(&state)?;
    let bytes = B64
        .decode(file_b64)
        .map_err(|e| format!("Bad file data: {e}"))?;
    upload_answer(
        hub.client()
            .add_sticker_to_pack::<Value>(&pack_id, &FilePart::new("sticker", bytes), Some(&name))
            .await,
    )
}

/// A copy this hub already holds, added to a pack by its hash.
#[tauri::command]
pub(crate) async fn sticker_copy_to_pack(
    pack_id: String,
    sha256: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    checked_id(&pack_id, "pack")?;
    let hub = active_api(&state)?;
    upload_answer(
        hub.client()
            .copy_sticker_to_pack::<Value>(&pack_id, &sha256)
            .await,
    )
}

#[tauri::command]
pub(crate) async fn sticker_rename(
    pack_id: String,
    sticker_id: String,
    name: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body: RenamePackStickerBody = typed_body(serde_json::json!({ "name": name }))?;
    relayed_json(&hub, |api| {
        let (pack_id, sticker_id, body) = (pack_id.clone(), sticker_id.clone(), body.clone());
        async move {
            api.rename_pack_sticker()
                .pack_id(pack_id)
                .sticker_id(sticker_id)
                .body(body)
                .send()
                .await
        }
    })
    .await
}

#[tauri::command]
pub(crate) async fn sticker_remove(
    pack_id: String,
    sticker_id: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    relayed_json(&hub, |api| {
        let (pack_id, sticker_id) = (pack_id.clone(), sticker_id.clone());
        async move {
            api.remove_sticker_from_pack()
                .pack_id(pack_id)
                .sticker_id(sticker_id)
                .send()
                .await
        }
    })
    .await
}

#[tauri::command]
pub(crate) async fn sticker_limits(state: State<'_, AppState>) -> Result<Value, String> {
    let hub = active_api(&state)?;
    relayed_json(&hub, |api| async move {
        api.get_sticker_pack_limits().send().await
    })
    .await
}

/// Makes this hub hold a sticker so a message can reference it: a hash and an
/// origin, never bytes.
#[tauri::command]
pub(crate) async fn sticker_ensure_in_channel(
    channel_id: String,
    sha256: String,
    origin_hub_url: String,
    name: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body: EnsureChannelStickerBody = typed_body(serde_json::json!({
        "sha256": sha256,
        "origin_hub_url": origin_hub_url,
        "name": name,
    }))?;
    relayed_json(&hub, |api| {
        let (channel_id, body) = (channel_id.clone(), body.clone());
        async move {
            api.ensure_channel_sticker()
                .channel_id(channel_id)
                .body(body)
                .send()
                .await
        }
    })
    .await
}

/// `POST /stickers/hold`: the active hub holds a saved sticker whose image it
/// serves because the user never joined the origin (`stickers.hold`).
#[tauri::command]
pub(crate) async fn sticker_hold(
    sha256: String,
    origin_hub_url: String,
    name: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body: HoldStickerBody = typed_body(serde_json::json!({
        "sha256": sha256,
        "origin_hub_url": origin_hub_url,
        "name": name,
    }))?;
    relayed_json(&hub, |api| {
        let body = body.clone();
        async move { api.hold_sticker().body(body).send().await }
    })
    .await
}

#[tauri::command]
pub(crate) async fn sticker_stored_list(
    sort: String,
    limit: i64,
    cursor: Option<String>,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    relayed_json(&hub, |api| {
        let (sort, cursor) = (sort.clone(), cursor.clone());
        async move {
            let mut req = api.list_stored_stickers().sort(sort.as_str()).limit(limit);
            if let Some(c) = cursor {
                req = req.cursor(c);
            }
            req.send().await
        }
    })
    .await
}

#[tauri::command]
pub(crate) async fn sticker_usage(state: State<'_, AppState>) -> Result<Value, String> {
    let hub = active_api(&state)?;
    relayed_json(
        &hub,
        |api| async move { api.get_sticker_usage().send().await },
    )
    .await
}

#[tauri::command]
pub(crate) async fn sticker_stored_delete(
    id: String,
    block: bool,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    relayed_json(&hub, |api| {
        let id = id.clone();
        async move {
            let mut req = api.delete_stored_sticker().id(id);
            if block {
                req = req.block(true);
            }
            req.send().await
        }
    })
    .await
}

#[tauri::command]
pub(crate) async fn sticker_blocklist(state: State<'_, AppState>) -> Result<Value, String> {
    let hub = active_api(&state)?;
    relayed_json(&hub, |api| async move {
        api.list_sticker_blocklist().send().await
    })
    .await
}

#[tauri::command]
pub(crate) async fn sticker_unblock(
    sha256: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    relayed_json(&hub, |api| {
        let sha256 = sha256.clone();
        async move { api.unblock_sticker().sha256(sha256.as_str()).send().await }
    })
    .await
}

/// Sets the longest clip; answers the settings now in force.
#[tauri::command]
pub(crate) async fn soundboard_save_settings(
    max_clip_secs: i64,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body: UpdateSoundboardSettingsBody =
        typed_body(serde_json::json!({ "max_clip_secs": max_clip_secs }))?;
    relayed_json(&hub, |api| {
        let body = body.clone();
        async move { api.update_soundboard_settings().body(body).send().await }
    })
    .await
}

/// A clip's icon; null clears it.
#[tauri::command]
pub(crate) async fn soundboard_set_clip_emoji(
    id: String,
    emoji: Option<String>,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body: UpdateSoundboardSoundBody = typed_body(serde_json::json!({ "emoji": emoji }))?;
    relayed_json(&hub, |api| {
        let (id, body) = (id.clone(), body.clone());
        async move { api.update_soundboard_sound().id(id).body(body).send().await }
    })
    .await
}

/// A new theme (`id` empty) or a publish over one: the raw `.wavvontheme`
/// package as the body.
#[tauri::command]
pub(crate) async fn hub_theme_save(
    id: Option<String>,
    file_b64: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    if matches!(&id, Some(id) if id.is_empty() || id.contains('/')) {
        return Err("bad theme id".to_string());
    }
    let hub = active_api(&state)?;
    let bytes = B64
        .decode(file_b64)
        .map_err(|e| format!("Bad file data: {e}"))?;
    let saved = match id {
        None => {
            hub.client()
                .create_hub_theme::<serde_json::Value>(&bytes)
                .await
        }
        Some(id) => {
            hub.client()
                .replace_hub_theme::<serde_json::Value>(&id, &bytes)
                .await
        }
    };
    upload_answer(saved)
}

/// Any saved theme's package, base64.
#[tauri::command]
pub(crate) async fn hub_theme_package(
    id: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    if id.is_empty() || id.contains('/') {
        return Err("bad theme id".to_string());
    }
    let hub = active_api(&state)?;
    let resp = hub
        .op(|api| {
            let id = id.clone();
            async move { api.get_hub_theme_package().id(id).send().await }
        })
        .await
        .map_err(|e| format!("Failed: {e}"))?;
    let status = resp.status();
    if !status.is_success() {
        return Err(status_error(status, resp.text()));
    }
    Ok(B64.encode(resp.into_bytes()))
}

/// The raw `.wavvonlang` package as the body.
#[tauri::command]
pub(crate) async fn hub_language_upload(
    file_b64: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    let bytes = B64
        .decode(file_b64)
        .map_err(|e| format!("Bad file data: {e}"))?;
    upload_answer(
        hub.client()
            .put_hub_language::<serde_json::Value>(&bytes)
            .await,
    )
}

/// What the shared pages read: the saved entry as the hub sent it, or a
/// refusal as `<status>:<body>`.
fn upload_answer(
    saved: Result<serde_json::Value, wavvon_sdk::Error>,
) -> Result<serde_json::Value, String> {
    use wavvon_sdk::Error;
    match saved {
        Ok(entry) => Ok(entry),
        Err(Error::Status { status, body, .. }) => Err(format!("{status}:{body}")),
        Err(Error::Transient {
            answer: Some(last), ..
        }) => Err(format!("{}:{}", last.status, last.text())),
        Err(Error::Decode(why)) => Err(format!("Invalid: {why}")),
        Err(other) => Err(format!(
            "Failed: {}",
            crate::hub_api::sdk_error_text(&other)
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn status_errors_carry_the_status_first() {
        assert_eq!(
            status_error(reqwest::StatusCode::CONFLICT, "pack_full".into()),
            "409:pack_full"
        );
    }

    #[test]
    fn a_cleared_clip_icon_is_sent_as_null() {
        let body: UpdateSoundboardSoundBody =
            typed_body(serde_json::json!({ "emoji": null })).unwrap();
        assert_eq!(
            serde_json::to_value(&body).unwrap(),
            serde_json::json!({ "emoji": null })
        );
    }
}
