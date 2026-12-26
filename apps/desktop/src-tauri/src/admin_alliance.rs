use crate::hub_api::{typed_body, HubApi};
use crate::state::{active_api, AppState};
use serde_json::Value;
use tauri::State;
use wavvon_sdk::generated::types::{
    AcceptPendingAllianceInviteBody, CreateAllianceBody, CreateAllianceChannelBody,
    CreateAllianceChannelMessageBody, CreateAllianceChannelPostBody,
    CreateAllianceChannelPostReactionBody, CreateAllianceChannelPostReplyBody,
    CreateAllianceChannelReplyReactionBody, CreateAlliancePushInviteBody, CreateAllianceRoleBody,
    JoinAllianceWithInviteBody, SetAlliancePeopleVisibilityBody, UpdateAllianceRoleBody,
};

#[tauri::command]
pub(crate) async fn list_alliances(state: State<'_, AppState>) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    hub.op_json(|api| async move { api.list_alliances().send().await })
        .await
}

/// The hubs in one alliance, for offering them as certification issuers.
#[tauri::command]
pub(crate) async fn get_alliance_members(
    alliance_id: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let mut detail: Value = get_alliance_detail(&hub, alliance_id).await?;
    Ok(detail["members"].take())
}

async fn get_alliance_detail(hub: &HubApi, alliance_id: String) -> Result<Value, String> {
    hub.op_json(|api| {
        let alliance_id = alliance_id.clone();
        async move { api.get_alliance().alliance_id(alliance_id).send().await }
    })
    .await
}

/// `GET /alliances/{id}/people`: one partner hub's opted-in members, paged.
#[tauri::command]
pub(crate) async fn list_alliance_people(
    alliance_id: String,
    hub: String,
    q: Option<String>,
    cursor: Option<String>,
    limit: u32,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let api = active_api(&state)?;
    let q = q.filter(|q| !q.is_empty());
    api.op_json(|api| {
        let (alliance_id, hub, q, cursor) =
            (alliance_id.clone(), hub.clone(), q.clone(), cursor.clone());
        async move {
            let mut op = api
                .list_alliance_people()
                .alliance_id(alliance_id)
                .hub(hub)
                .limit(i64::from(limit));
            if let Some(q) = q {
                op = op.q(q);
            }
            if let Some(cursor) = cursor {
                op = op.cursor(cursor);
            }
            op.send().await
        }
    })
    .await
}

/// One alliance: its member hubs with the day each joined, and the people switch.
#[tauri::command]
pub(crate) async fn get_alliance(
    alliance_id: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    get_alliance_detail(&hub, alliance_id).await
}

/// `PUT /alliances/{id}/people-visibility`: the alliance-wide people switch.
#[tauri::command]
pub(crate) async fn set_alliance_people_visible(
    alliance_id: String,
    visible: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let body = SetAlliancePeopleVisibilityBody { visible };
    hub.op_ok(|api| {
        let (alliance_id, body) = (alliance_id.clone(), body.clone());
        async move {
            api.set_alliance_people_visibility()
                .alliance_id(alliance_id)
                .body(body)
                .send()
                .await
        }
    })
    .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn create_alliance(
    name: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body = CreateAllianceBody { name };
    hub.op_json(|api| {
        let body = body.clone();
        async move { api.create_alliance().body(body).send().await }
    })
    .await
}

#[tauri::command]
pub(crate) async fn create_alliance_invite(
    alliance_id: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    hub.op_json(|api| {
        let alliance_id = alliance_id.clone();
        async move {
            api.invite_to_alliance()
                .alliance_id(alliance_id)
                .send()
                .await
        }
    })
    .await
}

#[tauri::command]
pub(crate) async fn join_alliance(
    inviter_hub_url: String,
    alliance_id: String,
    invite_token: String,
    own_hub_public_url: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body = JoinAllianceWithInviteBody {
        inviter_hub_url,
        alliance_id,
        invite_token,
        own_hub_url: own_hub_public_url,
    };
    hub.op_json(|api| {
        let body = body.clone();
        async move { api.join_alliance_with_invite().body(body).send().await }
    })
    .await
}

#[tauri::command]
pub(crate) async fn leave_alliance(
    alliance_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.op_ok(|api| {
        let alliance_id = alliance_id.clone();
        async move { api.leave_alliance().alliance_id(alliance_id).send().await }
    })
    .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn send_alliance_push_invite(
    alliance_id: String,
    target_hub_url: String,
    own_hub_url: String,
    message: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let body = CreateAlliancePushInviteBody {
        target_hub_url,
        own_hub_url,
        message: message.map(Some),
    };
    hub.op_ok(|api| {
        let (alliance_id, body) = (alliance_id.clone(), body.clone());
        async move {
            api.create_alliance_push_invite()
                .alliance_id(alliance_id)
                .body(body)
                .send()
                .await
        }
    })
    .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn list_pending_alliance_invites(
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    hub.op_json(|api| async move { api.list_pending_alliance_invites().send().await })
        .await
}

#[tauri::command]
pub(crate) async fn respond_to_alliance_invite(
    invite_id: String,
    accept: bool,
    own_hub_url: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    if accept {
        let body = AcceptPendingAllianceInviteBody {
            own_hub_url: own_hub_url.unwrap_or_default(),
        };
        hub.op_ok(|api| {
            let (invite_id, body) = (invite_id.clone(), body.clone());
            async move {
                api.accept_pending_alliance_invite()
                    .invite_id(invite_id)
                    .body(body)
                    .send()
                    .await
            }
        })
        .await?;
    } else {
        hub.op_ok(|api| {
            let invite_id = invite_id.clone();
            async move {
                api.decline_pending_alliance_invite()
                    .invite_id(invite_id)
                    .send()
                    .await
            }
        })
        .await?;
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn list_alliance_shared_channels(
    alliance_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    hub.op_json(|api| {
        let alliance_id = alliance_id.clone();
        async move {
            api.list_alliance_channels()
                .alliance_id(alliance_id)
                .send()
                .await
        }
    })
    .await
}

#[tauri::command]
pub(crate) async fn get_alliance_channel_messages(
    alliance_id: String,
    channel_id: String,
    cursor: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    // The hub pages newest first; the view, like get_messages', reads oldest
    // first.
    let mut messages: Vec<Value> = hub
        .op_json(|api| {
            let (alliance_id, channel_id, cursor) =
                (alliance_id.clone(), channel_id.clone(), cursor.clone());
            async move {
                let mut op = api
                    .list_alliance_channel_messages()
                    .alliance_id(alliance_id)
                    .channel_id(channel_id)
                    .limit(50);
                if let Some(cursor) = cursor {
                    op = op.cursor(cursor);
                }
                op.send().await
            }
        })
        .await?;
    messages.reverse();
    Ok(messages)
}

#[tauri::command]
pub(crate) async fn send_alliance_channel_message(
    id: uuid::Uuid,
    alliance_id: String,
    channel_id: String,
    content: String,
    attachment_ids: Option<Vec<String>>,
    sticker_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let mut body = serde_json::json!({ "id": id, "content": content });
    if let Some(ids) = attachment_ids.filter(|ids| !ids.is_empty()) {
        body["attachment_ids"] = serde_json::json!(ids);
    }
    if let Some(id) = sticker_id {
        body["sticker_id"] = serde_json::json!(id);
    }
    let body: CreateAllianceChannelMessageBody = typed_body(body)?;
    hub.op_ok(|api| {
        let (alliance_id, channel_id, body) =
            (alliance_id.clone(), channel_id.clone(), body.clone());
        async move {
            api.create_alliance_channel_message()
                .alliance_id(alliance_id)
                .channel_id(channel_id)
                .body(body)
                .send()
                .await
        }
    })
    .await?;
    Ok(())
}

/// `POST /alliances/{id}/channels/{cid}/stickers`: has the hub that owns a
/// shared channel hold a sticker, and answers its id there (`alliance.stickers`).
#[tauri::command]
pub(crate) async fn ensure_alliance_sticker(
    alliance_id: String,
    channel_id: String,
    sha256: String,
    origin_hub_url: String,
    name: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    let body = wavvon_sdk::generated::types::EnsureAllianceChannelStickerBody {
        name: Some(name),
        origin_hub_url,
        sha256,
    };
    // `<status>:<body>`, as the hub's own sticker commands answer, so the
    // picker can say why (utils/stickers.ts, parseHubError).
    crate::hub_settings::relayed_json(&hub, |api| {
        let (alliance_id, channel_id, body) =
            (alliance_id.clone(), channel_id.clone(), body.clone());
        async move {
            api.ensure_alliance_channel_sticker()
                .alliance_id(alliance_id)
                .channel_id(channel_id)
                .body(body)
                .send()
                .await
        }
    })
    .await
}

/// `GET /alliances/{id}/channels/{cid}/posts`: an alliance-shared forum's
/// posts, read through this hub's alliance proxy.
#[tauri::command]
pub(crate) async fn alliance_forum_list_posts(
    alliance_id: String,
    channel_id: String,
    cursor: Option<String>,
    tag_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    hub.op_json(|api| {
        let (alliance_id, channel_id) = (alliance_id.clone(), channel_id.clone());
        let (cursor, tag_id) = (cursor.clone(), tag_id.clone());
        async move {
            // Matches FORUM_PAGE_SIZE in packages/ui, as forum_list_posts does.
            let mut req = api
                .list_alliance_channel_posts()
                .alliance_id(alliance_id)
                .channel_id(channel_id)
                .limit(50);
            if let Some(c) = cursor {
                req = req.cursor(c);
            }
            if let Some(t) = tag_id {
                req = req.tag(t);
            }
            req.send().await
        }
    })
    .await
}

#[tauri::command]
pub(crate) async fn alliance_forum_get_post(
    alliance_id: String,
    channel_id: String,
    post_id: String,
    after: Option<String>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    hub.op_json(|api| {
        let (alliance_id, channel_id) = (alliance_id.clone(), channel_id.clone());
        let (post_id, after) = (post_id.clone(), after.clone());
        async move {
            let mut req = api
                .get_alliance_channel_post()
                .alliance_id(alliance_id)
                .channel_id(channel_id)
                .post_id(post_id);
            if let Some(after) = after {
                req = req.after(after);
            }
            req.send().await
        }
    })
    .await
}

/// Remote writes carry no tags and no attachments (forum.md §10.4).
#[tauri::command]
pub(crate) async fn alliance_forum_create_post(
    id: uuid::Uuid,
    alliance_id: String,
    channel_id: String,
    title: String,
    body: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    let body: CreateAllianceChannelPostBody =
        typed_body(serde_json::json!({ "id": id, "title": title, "body": body }))?;
    hub.op_json(|api| {
        let (alliance_id, channel_id, body) =
            (alliance_id.clone(), channel_id.clone(), body.clone());
        async move {
            api.create_alliance_channel_post()
                .alliance_id(alliance_id)
                .channel_id(channel_id)
                .body(body)
                .send()
                .await
        }
    })
    .await
}

#[tauri::command]
pub(crate) async fn alliance_forum_create_reply(
    id: uuid::Uuid,
    alliance_id: String,
    channel_id: String,
    post_id: String,
    body: String,
    reply_to_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    let body: CreateAllianceChannelPostReplyBody =
        typed_body(serde_json::json!({ "id": id, "body": body, "reply_to_id": reply_to_id }))?;
    hub.op_json(|api| {
        let (alliance_id, channel_id, post_id, body) = (
            alliance_id.clone(),
            channel_id.clone(),
            post_id.clone(),
            body.clone(),
        );
        async move {
            api.create_alliance_channel_post_reply()
                .alliance_id(alliance_id)
                .channel_id(channel_id)
                .post_id(post_id)
                .body(body)
                .send()
                .await
        }
    })
    .await
}

#[tauri::command]
pub(crate) async fn alliance_forum_react(
    alliance_id: String,
    channel_id: String,
    post_id: String,
    reply_id: Option<String>,
    emoji: String,
    add: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let post_body = CreateAllianceChannelPostReactionBody {
        emoji: emoji.clone(),
    };
    let reply_body = CreateAllianceChannelReplyReactionBody {
        emoji: emoji.clone(),
    };
    // Four operations, one per (post or reply) x (add or take back).
    match (reply_id, add) {
        (None, true) => {
            hub.op_ok(|api| {
                let (alliance_id, channel_id, post_id, body) = (
                    alliance_id.clone(),
                    channel_id.clone(),
                    post_id.clone(),
                    post_body.clone(),
                );
                async move {
                    api.create_alliance_channel_post_reaction()
                        .alliance_id(alliance_id)
                        .channel_id(channel_id)
                        .post_id(post_id)
                        .body(body)
                        .send()
                        .await
                }
            })
            .await?
        }
        (None, false) => {
            hub.op_ok(|api| {
                let (alliance_id, channel_id, post_id, emoji) = (
                    alliance_id.clone(),
                    channel_id.clone(),
                    post_id.clone(),
                    emoji.clone(),
                );
                async move {
                    api.delete_alliance_channel_post_reaction()
                        .alliance_id(alliance_id)
                        .channel_id(channel_id)
                        .post_id(post_id)
                        .emoji(emoji)
                        .send()
                        .await
                }
            })
            .await?
        }
        (Some(reply_id), true) => {
            hub.op_ok(|api| {
                let (alliance_id, channel_id, post_id, reply_id, body) = (
                    alliance_id.clone(),
                    channel_id.clone(),
                    post_id.clone(),
                    reply_id.clone(),
                    reply_body.clone(),
                );
                async move {
                    api.create_alliance_channel_reply_reaction()
                        .alliance_id(alliance_id)
                        .channel_id(channel_id)
                        .post_id(post_id)
                        .reply_id(reply_id)
                        .body(body)
                        .send()
                        .await
                }
            })
            .await?
        }
        (Some(reply_id), false) => {
            hub.op_ok(|api| {
                let (alliance_id, channel_id, post_id, reply_id, emoji) = (
                    alliance_id.clone(),
                    channel_id.clone(),
                    post_id.clone(),
                    reply_id.clone(),
                    emoji.clone(),
                );
                async move {
                    api.delete_alliance_channel_reply_reaction()
                        .alliance_id(alliance_id)
                        .channel_id(channel_id)
                        .post_id(post_id)
                        .reply_id(reply_id)
                        .emoji(emoji)
                        .send()
                        .await
                }
            })
            .await?
        }
    };
    Ok(())
}

#[tauri::command]
pub(crate) async fn share_channel_with_alliance(
    alliance_id: String,
    channel_id: String,
    include_descendants: Option<bool>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let body = CreateAllianceChannelBody {
        channel_id,
        include_descendants: include_descendants.unwrap_or(false),
    };
    hub.op_ok(|api| {
        let (alliance_id, body) = (alliance_id.clone(), body.clone());
        async move {
            api.create_alliance_channel()
                .alliance_id(alliance_id)
                .body(body)
                .send()
                .await
        }
    })
    .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn unshare_channel_from_alliance(
    alliance_id: String,
    channel_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.op_ok(|api| {
        let (alliance_id, channel_id) = (alliance_id.clone(), channel_id.clone());
        async move {
            api.delete_alliance_channel()
                .alliance_id(alliance_id)
                .channel_id(channel_id)
                .send()
                .await
        }
    })
    .await?;
    Ok(())
}

/// The roles delegated to manage one alliance: `list` them (None on a hub
/// that predates delegation and answers 404), `grant` or `revoke` one.
#[tauri::command]
pub(crate) async fn alliance_managers(
    alliance_id: String,
    action: String,
    role_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<Option<Vec<serde_json::Value>>, String> {
    let hub = crate::state::active_api(&state)?;
    let role = || role_id.clone().ok_or("role_id required".to_string());
    let resp = match action.as_str() {
        "list" => {
            hub.op(|api| {
                let alliance_id = alliance_id.clone();
                async move {
                    api.list_alliance_managers()
                        .alliance_id(alliance_id)
                        .send()
                        .await
                }
            })
            .await
        }
        "grant" => {
            let role_id = role()?;
            hub.op(|api| {
                let (alliance_id, role_id) = (alliance_id.clone(), role_id.clone());
                async move {
                    api.set_alliance_manager()
                        .alliance_id(alliance_id)
                        .role_id(role_id)
                        .send()
                        .await
                }
            })
            .await
        }
        "revoke" => {
            let role_id = role()?;
            hub.op(|api| {
                let (alliance_id, role_id) = (alliance_id.clone(), role_id.clone());
                async move {
                    api.delete_alliance_manager()
                        .alliance_id(alliance_id)
                        .role_id(role_id)
                        .send()
                        .await
                }
            })
            .await
        }
        other => return Err(format!("unknown action: {other}")),
    }
    .map_err(String::from)?;
    if action == "list" && resp.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    if !resp.status().is_success() {
        return Err(resp.refusal());
    }
    if action != "list" {
        return Ok(None);
    }
    resp.json().map(Some).map_err(|e| format!("Invalid: {e}"))
}

/// Alliance roles (`alliance.roles`): the shared list, and which of this
/// hub's members hold each. `action` is `list`, `list_local` (without asking
/// the partner hubs), `create`, `update`, `delete`, `holders`, `add_holder` or
/// `remove_holder`. Only the fields given are sent
/// on `update`, and an empty `colour` clears it, so an omitted field is never
/// read as a cleared one.
#[tauri::command]
pub(crate) async fn alliance_roles(
    alliance_id: String,
    action: String,
    role_id: Option<String>,
    pubkey: Option<String>,
    name: Option<String>,
    colour: Option<String>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    let role = || role_id.clone().ok_or("role_id required".to_string());
    let key = || pubkey.clone().ok_or("pubkey required".to_string());
    let mut body = serde_json::Map::new();
    if let Some(n) = &name {
        body.insert("name".into(), n.clone().into());
    }
    if let Some(c) = &colour {
        body.insert("colour".into(), c.clone().into());
    }
    let resp = match action.as_str() {
        "list" | "list_local" => {
            let local_only = action == "list_local";
            hub.op(|api| {
                let alliance_id = alliance_id.clone();
                async move {
                    let op = api.list_alliance_roles().alliance_id(alliance_id);
                    if local_only {
                        op.local_only(true).send().await
                    } else {
                        op.send().await
                    }
                }
            })
            .await
        }
        "create" => {
            let body: CreateAllianceRoleBody = typed_body(body.into())?;
            hub.op(|api| {
                let (alliance_id, body) = (alliance_id.clone(), body.clone());
                async move {
                    api.create_alliance_role()
                        .alliance_id(alliance_id)
                        .body(body)
                        .send()
                        .await
                }
            })
            .await
        }
        "update" => {
            let role_id = role()?;
            let body: UpdateAllianceRoleBody = typed_body(body.into())?;
            hub.op(|api| {
                let (alliance_id, role_id, body) =
                    (alliance_id.clone(), role_id.clone(), body.clone());
                async move {
                    api.update_alliance_role()
                        .alliance_id(alliance_id)
                        .role_id(role_id)
                        .body(body)
                        .send()
                        .await
                }
            })
            .await
        }
        "delete" => {
            let role_id = role()?;
            hub.op(|api| {
                let (alliance_id, role_id) = (alliance_id.clone(), role_id.clone());
                async move {
                    api.delete_alliance_role()
                        .alliance_id(alliance_id)
                        .role_id(role_id)
                        .send()
                        .await
                }
            })
            .await
        }
        "holders" => {
            let role_id = role()?;
            hub.op(|api| {
                let (alliance_id, role_id) = (alliance_id.clone(), role_id.clone());
                async move {
                    api.list_alliance_role_holders()
                        .alliance_id(alliance_id)
                        .role_id(role_id)
                        .send()
                        .await
                }
            })
            .await
        }
        "add_holder" => {
            let (role_id, pubkey) = (role()?, key()?);
            hub.op(|api| {
                let (alliance_id, role_id, pubkey) =
                    (alliance_id.clone(), role_id.clone(), pubkey.clone());
                async move {
                    api.add_alliance_role_holder()
                        .alliance_id(alliance_id)
                        .role_id(role_id)
                        .pubkey(pubkey)
                        .send()
                        .await
                }
            })
            .await
        }
        "remove_holder" => {
            let (role_id, pubkey) = (role()?, key()?);
            hub.op(|api| {
                let (alliance_id, role_id, pubkey) =
                    (alliance_id.clone(), role_id.clone(), pubkey.clone());
                async move {
                    api.remove_alliance_role_holder()
                        .alliance_id(alliance_id)
                        .role_id(role_id)
                        .pubkey(pubkey)
                        .send()
                        .await
                }
            })
            .await
        }
        other => return Err(format!("unknown action: {other}")),
    }
    .map_err(String::from)?;
    if !resp.status().is_success() {
        return Err(resp.refusal());
    }
    if matches!(action.as_str(), "list" | "list_local" | "holders") {
        resp.json().map_err(|e| format!("Invalid: {e}"))
    } else {
        Ok(serde_json::Value::Null)
    }
}
