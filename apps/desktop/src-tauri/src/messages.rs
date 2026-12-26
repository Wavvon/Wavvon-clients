use crate::hub_api::{plain_json, plain_ok, typed_body};
use crate::state::{active_api, AppState};
use serde_json::Value;
use tauri::State;
use wavvon_sdk::generated::types::{
    CreateChannelMessageBody, CreateChannelMessageReactionBody, CreateChannelPostBody,
    CreateChannelPostReactionBody, CreateChannelPostReplyBody, CreateChannelPostReplyReactionBody,
    CreateChannelTagBody, MarkChannelReadBody, UpdateChannelMessageBody, UpdateChannelPostBody,
    UpdateChannelPostReplyBody, UpdateTagBody,
};
use wavvon_sdk::FilePart;

#[tauri::command]
pub(crate) async fn get_messages(
    channel_id: String,
    cursor: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    let res = hub
        .op(|api| {
            let (channel_id, cursor) = (channel_id.clone(), cursor.clone());
            async move {
                let mut req = api.list_channel_messages().channel_id(channel_id).limit(50);
                if let Some(c) = cursor {
                    req = req.cursor(c);
                }
                req.send().await
            }
        })
        .await;
    let mut messages: Vec<Value> = plain_json(res)?;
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
    // The status is not looked at: a refusal reads as the parse failure it
    // always did.
    hub.op(|api| {
        let (channel_id, thread_root) = (channel_id.clone(), thread_root.clone());
        async move {
            api.list_channel_messages()
                .channel_id(channel_id)
                .thread_root(thread_root)
                .limit(100)
                .send()
                .await
        }
    })
    .await
    .map_err(String::from)?
    .json()
}

#[tauri::command]
pub(crate) async fn add_reaction(
    channel_id: String,
    message_id: String,
    emoji: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let body = CreateChannelMessageReactionBody { emoji };
    plain_ok(
        hub.op(|api| {
            let (channel_id, message_id, body) =
                (channel_id.clone(), message_id.clone(), body.clone());
            async move {
                api.create_channel_message_reaction()
                    .channel_id(channel_id)
                    .message_id(message_id)
                    .body(body)
                    .send()
                    .await
            }
        })
        .await,
    )
}

#[tauri::command]
pub(crate) async fn remove_reaction(
    channel_id: String,
    message_id: String,
    emoji: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    plain_ok(
        hub.op(|api| {
            let (channel_id, message_id, emoji) =
                (channel_id.clone(), message_id.clone(), emoji.clone());
            async move {
                api.delete_channel_message_reaction()
                    .channel_id(channel_id)
                    .message_id(message_id)
                    .emoji(emoji)
                    .send()
                    .await
            }
        })
        .await,
    )
}

#[tauri::command]
pub(crate) async fn search_messages(
    channel_id: String,
    query: String,
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    let messages: Vec<Value> = hub
        .op(|api| {
            let (channel_id, query) = (channel_id.clone(), query.clone());
            async move {
                api.list_channel_messages()
                    .channel_id(channel_id)
                    .q(query)
                    .send()
                    .await
            }
        })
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
    let res = hub
        .op(|api| {
            let q = q.clone();
            async move { api.search().q(q).limit(20).send().await }
        })
        .await
        .map_err(String::from)?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status()));
    }
    res.json::<Vec<serde_json::Value>>()
}

#[tauri::command]
pub(crate) async fn send_message(
    channel_id: String,
    content: String,
    attachment_ids: Option<Vec<String>>,
    reply_to: Option<String>,
    sticker_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body: CreateChannelMessageBody = typed_body(serde_json::json!({
        "content": content,
        "attachment_ids": attachment_ids.unwrap_or_default(),
        "reply_to": reply_to,
        "sticker_id": sticker_id,
    }))?;
    plain_json(
        hub.op(|api| {
            let (channel_id, body) = (channel_id.clone(), body.clone());
            async move {
                api.create_channel_message()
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
pub(crate) async fn edit_message(
    channel_id: String,
    message_id: String,
    content: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body: UpdateChannelMessageBody = typed_body(serde_json::json!({ "content": content }))?;
    plain_json(
        hub.op(|api| {
            let (channel_id, message_id, body) =
                (channel_id.clone(), message_id.clone(), body.clone());
            async move {
                api.update_channel_message()
                    .channel_id(channel_id)
                    .message_id(message_id)
                    .body(body)
                    .send()
                    .await
            }
        })
        .await,
    )
}

#[tauri::command]
pub(crate) async fn delete_message(
    channel_id: String,
    message_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    plain_ok(
        hub.op(|api| {
            let (channel_id, message_id) = (channel_id.clone(), message_id.clone());
            async move {
                api.delete_channel_message()
                    .channel_id(channel_id)
                    .message_id(message_id)
                    .send()
                    .await
            }
        })
        .await,
    )
}

#[tauri::command]
pub(crate) async fn forum_list_posts(
    channel_id: String,
    cursor: Option<String>,
    tag_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    plain_json(
        hub.op(|api| {
            let (channel_id, cursor, tag_id) = (channel_id.clone(), cursor.clone(), tag_id.clone());
            async move {
                // Matches FORUM_PAGE_SIZE in packages/ui: a full page is how
                // the UI knows to offer more.
                let mut req = api.list_channel_posts().channel_id(channel_id).limit(50);
                if let Some(c) = cursor {
                    req = req.cursor(c);
                }
                if let Some(t) = tag_id {
                    req = req.tag(t);
                }
                req.send().await
            }
        })
        .await,
    )
}

#[tauri::command]
pub(crate) async fn forum_get_post(
    channel_id: String,
    post_id: String,
    after: Option<String>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    plain_json(
        hub.op(|api| {
            let (channel_id, post_id, after) = (channel_id.clone(), post_id.clone(), after.clone());
            async move {
                let mut req = api
                    .get_channel_post()
                    .channel_id(channel_id)
                    .post_id(post_id);
                if let Some(after) = after {
                    req = req.after(after);
                }
                req.send().await
            }
        })
        .await,
    )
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
    let body = CreateChannelPostBody {
        title,
        body,
        tag_ids: tag_ids.unwrap_or_default(),
        attachment_ids: attachment_ids.unwrap_or_default(),
    };
    plain_json(
        hub.op(|api| {
            let (channel_id, body) = (channel_id.clone(), body.clone());
            async move {
                api.create_channel_post()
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
pub(crate) async fn forum_create_reply(
    channel_id: String,
    post_id: String,
    body: String,
    reply_to_id: Option<String>,
    attachment_ids: Option<Vec<String>>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    let body = CreateChannelPostReplyBody {
        body,
        reply_to_id,
        attachment_ids: attachment_ids.unwrap_or_default(),
    };
    plain_json(
        hub.op(|api| {
            let (channel_id, post_id, body) = (channel_id.clone(), post_id.clone(), body.clone());
            async move {
                api.create_channel_post_reply()
                    .channel_id(channel_id)
                    .post_id(post_id)
                    .body(body)
                    .send()
                    .await
            }
        })
        .await,
    )
}

#[tauri::command]
pub(crate) async fn forum_pin_post(
    channel_id: String,
    post_id: String,
    pin: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    plain_ok(
        hub.op(|api| {
            let (channel_id, post_id) = (channel_id.clone(), post_id.clone());
            async move {
                if pin {
                    api.pin_channel_post()
                        .channel_id(channel_id)
                        .post_id(post_id)
                        .send()
                        .await
                } else {
                    api.unpin_channel_post()
                        .channel_id(channel_id)
                        .post_id(post_id)
                        .send()
                        .await
                }
            }
        })
        .await,
    )
}

#[tauri::command]
pub(crate) async fn forum_lock_post(
    channel_id: String,
    post_id: String,
    lock: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    plain_ok(
        hub.op(|api| {
            let (channel_id, post_id) = (channel_id.clone(), post_id.clone());
            async move {
                if lock {
                    api.lock_channel_post()
                        .channel_id(channel_id)
                        .post_id(post_id)
                        .send()
                        .await
                } else {
                    api.unlock_channel_post()
                        .channel_id(channel_id)
                        .post_id(post_id)
                        .send()
                        .await
                }
            }
        })
        .await,
    )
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
    let body: UpdateChannelPostBody = typed_body(json_body)?;
    plain_ok(
        hub.op(|api| {
            let (channel_id, post_id, body) = (channel_id.clone(), post_id.clone(), body.clone());
            async move {
                api.update_channel_post()
                    .channel_id(channel_id)
                    .post_id(post_id)
                    .body(body)
                    .send()
                    .await
            }
        })
        .await,
    )
}

#[tauri::command]
pub(crate) async fn forum_delete_post(
    channel_id: String,
    post_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    plain_ok(
        hub.op(|api| {
            let (channel_id, post_id) = (channel_id.clone(), post_id.clone());
            async move {
                api.delete_channel_post()
                    .channel_id(channel_id)
                    .post_id(post_id)
                    .send()
                    .await
            }
        })
        .await,
    )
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
    let body = UpdateChannelPostReplyBody { body };
    plain_ok(
        hub.op(|api| {
            let (channel_id, post_id, reply_id, body) = (
                channel_id.clone(),
                post_id.clone(),
                reply_id.clone(),
                body.clone(),
            );
            async move {
                api.update_channel_post_reply()
                    .channel_id(channel_id)
                    .post_id(post_id)
                    .reply_id(reply_id)
                    .body(body)
                    .send()
                    .await
            }
        })
        .await,
    )
}

#[tauri::command]
pub(crate) async fn forum_delete_reply(
    channel_id: String,
    post_id: String,
    reply_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    plain_ok(
        hub.op(|api| {
            let (channel_id, post_id, reply_id) =
                (channel_id.clone(), post_id.clone(), reply_id.clone());
            async move {
                api.delete_channel_post_reply()
                    .channel_id(channel_id)
                    .post_id(post_id)
                    .reply_id(reply_id)
                    .send()
                    .await
            }
        })
        .await,
    )
}

#[tauri::command]
pub(crate) async fn forum_add_post_reaction(
    channel_id: String,
    post_id: String,
    emoji: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let body = CreateChannelPostReactionBody { emoji };
    plain_ok(
        hub.op(|api| {
            let (channel_id, post_id, body) = (channel_id.clone(), post_id.clone(), body.clone());
            async move {
                api.create_channel_post_reaction()
                    .channel_id(channel_id)
                    .post_id(post_id)
                    .body(body)
                    .send()
                    .await
            }
        })
        .await,
    )
}

#[tauri::command]
pub(crate) async fn forum_remove_post_reaction(
    channel_id: String,
    post_id: String,
    emoji: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    plain_ok(
        hub.op(|api| {
            let (channel_id, post_id, emoji) = (channel_id.clone(), post_id.clone(), emoji.clone());
            async move {
                api.delete_channel_post_reaction()
                    .channel_id(channel_id)
                    .post_id(post_id)
                    .emoji(emoji)
                    .send()
                    .await
            }
        })
        .await,
    )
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
    let body = CreateChannelPostReplyReactionBody { emoji };
    plain_ok(
        hub.op(|api| {
            let (channel_id, post_id, reply_id, body) = (
                channel_id.clone(),
                post_id.clone(),
                reply_id.clone(),
                body.clone(),
            );
            async move {
                api.create_channel_post_reply_reaction()
                    .channel_id(channel_id)
                    .post_id(post_id)
                    .reply_id(reply_id)
                    .body(body)
                    .send()
                    .await
            }
        })
        .await,
    )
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
    plain_ok(
        hub.op(|api| {
            let (channel_id, post_id, reply_id, emoji) = (
                channel_id.clone(),
                post_id.clone(),
                reply_id.clone(),
                emoji.clone(),
            );
            async move {
                api.delete_channel_post_reply_reaction()
                    .channel_id(channel_id)
                    .post_id(post_id)
                    .reply_id(reply_id)
                    .emoji(emoji)
                    .send()
                    .await
            }
        })
        .await,
    )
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
    plain_json(
        hub.op(|api| async move { api.list_unread_channels().send().await })
            .await,
    )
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
    let body = MarkChannelReadBody { message_id };
    let resp = hub
        .op(|api| {
            let (channel_id, body) = (channel_id.clone(), body.clone());
            async move {
                api.mark_channel_read()
                    .channel_id(channel_id)
                    .body(body)
                    .send()
                    .await
            }
        })
        .await
        .map_err(String::from)?;
    if !resp.status().is_success() {
        return Err(resp.refusal());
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
    plain_json(
        hub.op(|api| async move { api.list_notifications().limit(100u64).send().await })
            .await,
    )
}

#[tauri::command]
pub(crate) async fn mark_post_read(
    channel_id: String,
    post_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    plain_ok(
        hub.op(|api| {
            let (channel_id, post_id) = (channel_id.clone(), post_id.clone());
            async move {
                api.mark_channel_post_read()
                    .channel_id(channel_id)
                    .post_id(post_id)
                    .send()
                    .await
            }
        })
        .await,
    )
}

#[tauri::command]
pub(crate) async fn forum_list_tags(
    channel_id: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    plain_json(
        hub.op(|api| {
            let channel_id = channel_id.clone();
            async move { api.list_channel_tags().channel_id(channel_id).send().await }
        })
        .await,
    )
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
    // The hub reads an absent position as 0, which is what the spec defaults to.
    let body = CreateChannelTagBody {
        label,
        color: color.map(Some),
        position: position.unwrap_or(0),
    };
    plain_json(
        hub.op(|api| {
            let (channel_id, body) = (channel_id.clone(), body.clone());
            async move {
                api.create_channel_tag()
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
    let body = UpdateTagBody {
        label,
        color: color.map(Some),
        position,
    };
    plain_json(
        hub.op(|api| {
            let (tag_id, body) = (tag_id.clone(), body.clone());
            async move { api.update_tag().tag_id(tag_id).body(body).send().await }
        })
        .await,
    )
}

#[tauri::command]
pub(crate) async fn forum_delete_tag(
    tag_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    plain_ok(
        hub.op(|api| {
            let tag_id = tag_id.clone();
            async move { api.delete_tag().tag_id(tag_id).send().await }
        })
        .await,
    )
}

// The pin and unpin answers are not read: a refusal has never surfaced here.
#[tauri::command]
pub(crate) async fn pin_message(
    hub_url: String,
    channel_id: String,
    message_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    hub.op(|api| {
        let (channel_id, message_id) = (channel_id.clone(), message_id.clone());
        async move {
            api.pin_channel_message()
                .channel_id(channel_id)
                .message_id(message_id)
                .send()
                .await
        }
    })
    .await
    .map_err(String::from)?;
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
    hub.op(|api| {
        let (channel_id, message_id) = (channel_id.clone(), message_id.clone());
        async move {
            api.unpin_channel_message()
                .channel_id(channel_id)
                .message_id(message_id)
                .send()
                .await
        }
    })
    .await
    .map_err(String::from)?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn get_pinned_messages(
    hub_url: String,
    channel_id: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let rows = crate::paging::walk_pages_with(
        move |cursor, limit| {
            let (hub, channel_id) = (hub.clone(), channel_id.clone());
            async move {
                hub.op_json::<Vec<Value>, _, _, _, _>(|api| {
                    let (channel_id, cursor) = (channel_id.clone(), cursor.clone());
                    async move {
                        let mut req = api.list_channel_pins().channel_id(channel_id).limit(limit);
                        if let Some(c) = cursor {
                            req = req.cursor(c);
                        }
                        req.send().await
                    }
                })
                .await
            }
        },
        crate::paging::field("message_id"),
        "get_pinned_messages",
    )
    .await?;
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
    let part = FilePart::new(filename.clone(), bytes).mime(mime_type.clone());
    let json: serde_json::Value = hub
        .client()
        .upload_channel_file(&channel_id, &part, false)
        .await
        .map_err(|e| upload_refusal(e, false))?;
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
    let part = FilePart::new(filename.clone(), bytes).mime(mime_type.clone());
    let json: serde_json::Value = hub
        .client()
        .upload_channel_file(&channel_id, &part, false)
        .await
        .map_err(|e| upload_refusal(e, false))?;
    Ok(UploadResult {
        url: json["url"].as_str().unwrap_or("").to_string(),
        filename: json["name"].as_str().unwrap_or(&filename).to_string(),
        size_bytes: json["size"].as_u64().unwrap_or(size_bytes),
        mime_type: json["mime"].as_str().unwrap_or(&mime_type).to_string(),
        file_id: json["id"].as_str().unwrap_or("").to_string(),
    })
}

/// The most any hub takes in one upload: how a hub that does not publish its
/// cap is read.
const UPLOAD_CEILING_BYTES: u64 = 25 * 1024 * 1024;

/// The active hub's per-upload cap from its `/info` (`max_upload_bytes`), the
/// ceiling when it publishes none, `None` when it did not answer. The upload
/// wrappers refuse a file past it before sending it (Wavvon-clients#1089).
#[tauri::command]
pub(crate) async fn upload_cap(
    hub_url: Option<String>,
    state: State<'_, AppState>,
) -> Result<Option<u64>, String> {
    // Another hub's cap: the owner of a shared channel (Wavvon-clients#1098).
    let url = match hub_url {
        Some(url) => url,
        None => active_api(&state)?.hub_url().to_string(),
    };
    let info = crate::http::info(&url, 1, crate::http::ATTEMPT_TIMEOUT)
        .await
        .ok();
    Ok(info.map(|info| {
        info["max_upload_bytes"]
            .as_u64()
            .filter(|b| *b > 0)
            .unwrap_or(UPLOAD_CEILING_BYTES)
    }))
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
    let part = FilePart::new(filename, bytes).mime(mime_type);
    hub.client()
        .upload_channel_file(&channel_id, &part, as_file)
        .await
        .map_err(|e| upload_refusal(e, true))
}

/// A file for a shared channel (`alliance.attachments`): the active hub hands
/// it on to the hub that owns the channel, and answers with an `AttachmentRef`
/// whose url reads through itself.
#[tauri::command]
pub(crate) async fn upload_alliance_attachment(
    alliance_id: String,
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
    let part = FilePart::new(filename, bytes).mime(mime_type);
    hub.client()
        .upload_alliance_channel_file(&alliance_id, &channel_id, &part, as_file)
        .await
        .map_err(|e| upload_refusal(e, true))
}

/// The upload commands' old texts: "Upload failed: HTTP <status>" for a
/// refusal (the attachment upload gives the hub's own words when it has
/// some), the parse error as is, and the usual text when nothing answered.
fn upload_refusal(e: wavvon_sdk::Error, own_words: bool) -> String {
    use wavvon_sdk::Error;
    let (status, body) = match e {
        Error::Status { status, body, .. } => (status, body),
        Error::Transient {
            answer: Some(last), ..
        } => (
            last.status,
            String::from_utf8_lossy(&last.body).into_owned(),
        ),
        Error::Decode(why) => return why,
        other => return crate::hub_api::sdk_error_text(&other),
    };
    // No route behind it: an older hub. The attachment wrappers
    // (utils/uploadAttachment.ts) translate the key.
    if own_words && status == 404 && matches!(body.trim(), "" | "Not Found") {
        return "errors.hub_too_old".to_string();
    }
    if own_words && !body.trim().is_empty() {
        return body;
    }
    match reqwest::StatusCode::from_u16(status) {
        Ok(code) => format!("Upload failed: HTTP {code}"),
        Err(_) => format!("Upload failed: HTTP {status}"),
    }
}

#[cfg(test)]
mod upload_refusal_tests {
    use super::upload_refusal;
    use wavvon_sdk::Error;

    fn status(status: u16, body: &str) -> Error {
        Error::Status {
            status,
            body: body.into(),
            code: None,
            args: Vec::new(),
        }
    }

    #[test]
    fn an_older_hub_reads_as_a_key_the_attachment_wrappers_translate() {
        assert_eq!(
            upload_refusal(status(404, "Not Found"), true),
            "errors.hub_too_old"
        );
        assert_eq!(upload_refusal(status(404, ""), true), "errors.hub_too_old");
        assert_eq!(
            upload_refusal(status(404, "Channel not found"), true),
            "Channel not found"
        );
        assert_eq!(
            upload_refusal(status(404, "Not Found"), false),
            "Upload failed: HTTP 404 Not Found"
        );
    }
}
