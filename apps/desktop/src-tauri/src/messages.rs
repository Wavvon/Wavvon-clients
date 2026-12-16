use crate::hub_api::Multipart;
use crate::state::{active_api, AppState};
use crate::types::{map_http_status, AppError, MessageInfo};
use tauri::State;

pub(crate) fn urlencoding_emoji(s: &str) -> String {
    let mut out = String::with_capacity(s.len() * 3);
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => {
                out.push('%');
                out.push_str(&format!("{:02X}", b));
            }
        }
    }
    out
}

#[tauri::command]
pub(crate) async fn get_messages(
    channel_id: String,
    cursor: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<MessageInfo>, AppError> {
    let hub = active_api(&state).map_err(AppError::Internal)?;
    let mut query = vec![("limit", "50".to_string())];
    if let Some(cursor) = cursor {
        query.push(("cursor", cursor));
    }
    let resp = hub
        .get(format!("/channels/{channel_id}/messages"))
        .query(&query)
        .send()
        .await?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text();
        return Err(map_http_status(status, body));
    }
    let mut messages: Vec<MessageInfo> =
        resp.json().map_err(|e| AppError::Internal(e.to_string()))?;
    messages.reverse();
    Ok(messages)
}

#[tauri::command]
pub(crate) async fn get_thread_replies(
    channel_id: String,
    thread_root: String,
    state: State<'_, AppState>,
) -> Result<Vec<serde_json::Value>, String> {
    let hub = active_api(&state)?;
    hub.get(format!("/channels/{channel_id}/messages"))
        .query(&[("thread_root", &thread_root), ("limit", &"100".to_string())])
        .send()
        .await
        .map_err(|e| e.to_string())?
        .json()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn add_reaction(
    channel_id: String,
    message_id: String,
    emoji: String,
    state: State<'_, AppState>,
) -> Result<(), AppError> {
    let hub = active_api(&state).map_err(AppError::Internal)?;
    let resp = hub
        .post(format!(
            "/channels/{channel_id}/messages/{message_id}/reactions"
        ))
        .json(&serde_json::json!({ "emoji": emoji }))
        .send()
        .await?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text();
        return Err(map_http_status(status, body));
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn remove_reaction(
    channel_id: String,
    message_id: String,
    emoji: String,
    state: State<'_, AppState>,
) -> Result<(), AppError> {
    let hub = active_api(&state).map_err(AppError::Internal)?;
    let encoded = urlencoding_emoji(&emoji);
    let resp = hub
        .delete(format!(
            "/channels/{channel_id}/messages/{message_id}/reactions/{encoded}"
        ))
        .send()
        .await?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text();
        return Err(map_http_status(status, body));
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn search_messages(
    channel_id: String,
    query: String,
    state: State<'_, AppState>,
) -> Result<Vec<MessageInfo>, String> {
    let hub = active_api(&state)?;
    let messages: Vec<MessageInfo> = hub
        .get(format!("/channels/{channel_id}/messages"))
        .query(&[("q", query.as_str())])
        .send()
        .await
        .map_err(|e| format!("Failed: {e}"))?
        .json()
        .map_err(|e| format!("Invalid: {e}"))?;
    Ok(messages)
}

#[tauri::command]
pub(crate) async fn search_messages_global(
    q: String,
    state: State<'_, AppState>,
) -> Result<Vec<serde_json::Value>, String> {
    let hub = active_api(&state)?;
    let encoded_q = urlencoding_emoji(&q);
    let res = hub
        .get(format!("/search?q={encoded_q}&limit=20"))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status()));
    }
    res.json::<Vec<serde_json::Value>>()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn send_message(
    channel_id: String,
    content: String,
    attachment_ids: Option<Vec<String>>,
    reply_to: Option<String>,
    sticker_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<MessageInfo, AppError> {
    let hub = active_api(&state).map_err(AppError::Internal)?;
    let mut body = serde_json::json!({
        "content": content,
        "attachment_ids": attachment_ids.unwrap_or_default(),
        "reply_to": reply_to,
    });
    if let Some(id) = sticker_id {
        body["sticker_id"] = serde_json::Value::String(id);
    }
    let resp = hub
        .post(format!("/channels/{channel_id}/messages"))
        .json(&body)
        .send()
        .await?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text();
        return Err(map_http_status(status, body));
    }
    resp.json().map_err(|e| AppError::Internal(e.to_string()))
}

#[tauri::command]
pub(crate) async fn edit_message(
    channel_id: String,
    message_id: String,
    content: String,
    state: State<'_, AppState>,
) -> Result<MessageInfo, AppError> {
    let hub = active_api(&state).map_err(AppError::Internal)?;
    let resp = hub
        .patch(format!("/channels/{channel_id}/messages/{message_id}"))
        .json(&serde_json::json!({ "content": content }))
        .send()
        .await?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text();
        return Err(map_http_status(status, body));
    }
    resp.json().map_err(|e| AppError::Internal(e.to_string()))
}

#[tauri::command]
pub(crate) async fn delete_message(
    channel_id: String,
    message_id: String,
    state: State<'_, AppState>,
) -> Result<(), AppError> {
    let hub = active_api(&state).map_err(AppError::Internal)?;
    let resp = hub
        .delete(format!("/channels/{channel_id}/messages/{message_id}"))
        .send()
        .await?;
    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text();
        return Err(map_http_status(status, body));
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn forum_list_posts(
    channel_id: String,
    cursor: Option<String>,
    tag_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    // Matches FORUM_PAGE_SIZE in packages/ui: a full page is how the UI
    // knows to offer more.
    let mut query = vec![("limit", "50".to_string())];
    if let Some(c) = cursor {
        query.push(("cursor", c));
    }
    if let Some(t) = tag_id {
        query.push(("tag", t));
    }
    let resp = hub
        .get(format!("/channels/{channel_id}/posts"))
        .query(&query)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    resp.json().map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn forum_get_post(
    channel_id: String,
    post_id: String,
    after: Option<String>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    let mut req = hub.get(format!("/channels/{channel_id}/posts/{post_id}"));
    if let Some(after) = after {
        req = req.query(&[("after", after)]);
    }
    let resp = req.send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    resp.json().map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn forum_create_post(
    channel_id: String,
    title: String,
    body: String,
    tag_ids: Option<Vec<String>>,
    attachment_ids: Option<Vec<String>>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    let resp = hub
        .post(format!("/channels/{channel_id}/posts"))
        .json(&serde_json::json!({ "title": title, "body": body, "tag_ids": tag_ids, "attachment_ids": attachment_ids }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    resp.json().map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn forum_create_reply(
    channel_id: String,
    post_id: String,
    body: String,
    reply_to_id: Option<String>,
    attachment_ids: Option<Vec<String>>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    let resp = hub
        .post(format!(
            "/channels/{channel_id}/posts/{post_id}/replies"
        ))
        .json(&serde_json::json!({ "body": body, "reply_to_id": reply_to_id, "attachment_ids": attachment_ids }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    resp.json().map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn forum_pin_post(
    channel_id: String,
    post_id: String,
    pin: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let url = format!("/channels/{channel_id}/posts/{post_id}/pin");
    let resp = if pin {
        hub.post(&url).send().await
    } else {
        hub.delete(&url).send().await
    }
    .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn forum_lock_post(
    channel_id: String,
    post_id: String,
    lock: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let url = format!("/channels/{channel_id}/posts/{post_id}/lock");
    let resp = if lock {
        hub.post(&url).send().await
    } else {
        hub.delete(&url).send().await
    }
    .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn forum_edit_post(
    channel_id: String,
    post_id: String,
    title: Option<String>,
    body: String,
    tag_ids: Option<Vec<String>>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    // tag_ids omitted means "unchanged" (forum.md §10.2 -- the omitted-vs-null
    // trap, CLAUDE.md); only include it in the body when the caller passed one.
    let mut json_body = serde_json::json!({ "title": title, "body": body });
    if let Some(ids) = tag_ids {
        json_body["tag_ids"] = serde_json::json!(ids);
    }
    let resp = hub
        .patch(format!("/channels/{channel_id}/posts/{post_id}"))
        .json(&json_body)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn forum_delete_post(
    channel_id: String,
    post_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let resp = hub
        .delete(format!("/channels/{channel_id}/posts/{post_id}"))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn forum_edit_reply(
    channel_id: String,
    post_id: String,
    reply_id: String,
    body: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let resp = hub
        .patch(format!(
            "/channels/{channel_id}/posts/{post_id}/replies/{reply_id}"
        ))
        .json(&serde_json::json!({ "body": body }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn forum_delete_reply(
    channel_id: String,
    post_id: String,
    reply_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let resp = hub
        .delete(format!(
            "/channels/{channel_id}/posts/{post_id}/replies/{reply_id}"
        ))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn forum_add_post_reaction(
    channel_id: String,
    post_id: String,
    emoji: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let resp = hub
        .post(format!("/channels/{channel_id}/posts/{post_id}/reactions"))
        .json(&serde_json::json!({ "emoji": emoji }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn forum_remove_post_reaction(
    channel_id: String,
    post_id: String,
    emoji: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let encoded = urlencoding_emoji(&emoji);
    let resp = hub
        .delete(format!(
            "/channels/{channel_id}/posts/{post_id}/reactions/{encoded}"
        ))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn forum_add_reply_reaction(
    channel_id: String,
    post_id: String,
    reply_id: String,
    emoji: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let resp = hub
        .post(format!(
            "/channels/{channel_id}/posts/{post_id}/replies/{reply_id}/reactions"
        ))
        .json(&serde_json::json!({ "emoji": emoji }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn forum_remove_reply_reaction(
    channel_id: String,
    post_id: String,
    reply_id: String,
    emoji: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let encoded = urlencoding_emoji(&emoji);
    let resp = hub
        .delete(format!(
            "/channels/{channel_id}/posts/{post_id}/replies/{reply_id}/reactions/{encoded}"
        ))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    Ok(())
}

/// Per-channel unread counts a hub holds for us (the active one unless
/// `hub_url` names another), so messages that arrived while the app was
/// closed, or were read on another device, count.
#[tauri::command]
pub(crate) async fn get_unread_counts(
    hub_url: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<serde_json::Value>, String> {
    let hub = crate::state::api_or_active(&state, hub_url)?;
    let resp = hub
        .get("/channels/unread")
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    resp.json().map_err(|e| e.to_string())
}

/// Marks a channel read, or with `message_id` unread from that message, on
/// the active hub unless `hub_url` names another. Answers the marker the hub
/// held before the call (unix ms, 0 = never read), or `None` from a hub that
/// predates returning it.
#[tauri::command]
pub(crate) async fn mark_channel_read(
    channel_id: String,
    message_id: Option<String>,
    hub_url: Option<String>,
    state: State<'_, AppState>,
) -> Result<Option<i64>, String> {
    let hub = crate::state::api_or_active(&state, hub_url)?;
    let body = match message_id {
        Some(id) => serde_json::json!({ "message_id": id }),
        None => serde_json::json!({}),
    };
    let resp = hub
        .post(format!("/channels/{channel_id}/read"))
        .json(&body)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    let json: Option<serde_json::Value> = resp.json().ok();
    Ok(json.and_then(|v| v["previous_last_read_at"].as_i64()))
}

/// One hub's mentions and replies for the Activity panel, newest first
/// (capability `notifications.inbox`).
#[tauri::command]
pub(crate) async fn list_notifications(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<Vec<serde_json::Value>, String> {
    let hub = crate::state::api_or_active(&state, Some(hub_url))?;
    let resp = hub
        .get("/notifications?limit=100")
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    resp.json().map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn mark_post_read(
    channel_id: String,
    post_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let resp = hub
        .post(format!("/channels/{channel_id}/posts/{post_id}/read"))
        .json(&serde_json::json!({}))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn forum_list_tags(
    channel_id: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    let resp = hub
        .get(format!("/channels/{channel_id}/tags"))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    resp.json().map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn forum_create_tag(
    channel_id: String,
    label: String,
    color: Option<String>,
    position: Option<i64>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    let resp = hub
        .post(format!("/channels/{channel_id}/tags"))
        .json(&serde_json::json!({ "label": label, "color": color, "position": position }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    resp.json().map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn forum_edit_tag(
    tag_id: String,
    label: Option<String>,
    color: Option<String>,
    position: Option<i64>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    // Only Some fields ride the PATCH -- an omitted field must stay
    // unchanged (the tag editor calls this once per touched field), same
    // omitted-vs-null trap as update_role.
    let mut body = serde_json::Map::new();
    if let Some(l) = label {
        body.insert("label".into(), serde_json::Value::String(l));
    }
    if let Some(c) = color {
        body.insert("color".into(), serde_json::Value::String(c));
    }
    if let Some(p) = position {
        body.insert("position".into(), serde_json::json!(p));
    }
    let resp = hub
        .patch(format!("/tags/{tag_id}"))
        .json(&serde_json::Value::Object(body))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    resp.json().map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn forum_delete_tag(
    tag_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let resp = hub
        .delete(format!("/tags/{tag_id}"))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn pin_message(
    hub_url: String,
    channel_id: String,
    message_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let url = format!("/channels/{}/pins/{}", channel_id, message_id);
    hub.post(&url).send().await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn unpin_message(
    hub_url: String,
    channel_id: String,
    message_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let url = format!("/channels/{}/pins/{}", channel_id, message_id);
    hub.delete(&url).send().await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn get_pinned_messages(
    hub_url: String,
    channel_id: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let url = format!("/channels/{}/pins", channel_id);
    let rows =
        crate::paging::fetch_all_pages(&hub, &url, "message_id", "get_pinned_messages").await?;
    Ok(serde_json::Value::Array(rows))
}

#[derive(serde::Serialize, serde::Deserialize)]
pub(crate) struct UploadResult {
    pub url: String,
    pub filename: String,
    pub size_bytes: u64,
    pub mime_type: String,
    pub file_id: String,
}

#[tauri::command]
pub(crate) async fn upload_file(
    hub_url: String,
    channel_id: String,
    file_path: String,
    state: State<'_, AppState>,
) -> Result<UploadResult, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let path = std::path::Path::new(&file_path);
    let filename = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file")
        .to_string();
    let bytes = tokio::fs::read(path).await.map_err(|e| e.to_string())?;
    let size_bytes = bytes.len() as u64;
    let mime_type = mime_guess::from_path(path)
        .first_or_octet_stream()
        .to_string();
    let form = Multipart::new().file("file", &filename, Some(&mime_type), &bytes)?;
    let url = format!("/channels/{}/upload", channel_id);
    let res = hub
        .post(&url)
        .multipart(form)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("Upload failed: HTTP {}", res.status()));
    }
    let json: serde_json::Value = res.json().map_err(|e| e.to_string())?;
    Ok(UploadResult {
        url: json["url"].as_str().unwrap_or("").to_string(),
        filename: json["name"].as_str().unwrap_or(&filename).to_string(),
        size_bytes: json["size"].as_u64().unwrap_or(size_bytes),
        mime_type: json["mime"].as_str().unwrap_or(&mime_type).to_string(),
        file_id: json["id"].as_str().unwrap_or("").to_string(),
    })
}

/// Like `upload_file`, but takes the bytes directly (base64) — for content
/// the webview holds as a browser `File` with no filesystem path (e.g. the
/// shared ChannelSettingsModal's banner picker).
#[tauri::command]
pub(crate) async fn upload_file_bytes(
    hub_url: String,
    channel_id: String,
    filename: String,
    mime_type: String,
    bytes_b64: String,
    state: State<'_, AppState>,
) -> Result<UploadResult, String> {
    use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
    let hub = crate::state::api_for(&state, &hub_url)?;
    let bytes = B64.decode(&bytes_b64).map_err(|e| e.to_string())?;
    let size_bytes = bytes.len() as u64;
    let form = Multipart::new().file("file", &filename, Some(&mime_type), &bytes)?;
    let url = format!("/channels/{}/upload", channel_id);
    let res = hub
        .post(&url)
        .multipart(form)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("Upload failed: HTTP {}", res.status()));
    }
    let json: serde_json::Value = res.json().map_err(|e| e.to_string())?;
    Ok(UploadResult {
        url: json["url"].as_str().unwrap_or("").to_string(),
        filename: json["name"].as_str().unwrap_or(&filename).to_string(),
        size_bytes: json["size"].as_u64().unwrap_or(size_bytes),
        mime_type: json["mime"].as_str().unwrap_or(&mime_type).to_string(),
        file_id: json["id"].as_str().unwrap_or("").to_string(),
    })
}

/// Uploads one message/post attachment to the active hub and returns the
/// hub's `AttachmentRef` untouched; the ids then ride in `attachment_ids`.
#[tauri::command]
pub(crate) async fn upload_attachment(
    channel_id: String,
    filename: String,
    mime_type: String,
    bytes_b64: String,
    as_file: bool,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
    let hub = active_api(&state)?;
    let bytes = B64.decode(&bytes_b64).map_err(|e| e.to_string())?;
    let mut form = Multipart::new().file("file", &filename, Some(&mime_type), &bytes)?;
    if as_file {
        form = form.text("as_file", "true");
    }
    let res = hub
        .post(format!("/channels/{channel_id}/upload"))
        .multipart(form)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        let status = res.status();
        let body = res.text();
        return Err(format!("Upload failed: HTTP {status} {body}"));
    }
    res.json().map_err(|e| e.to_string())
}
