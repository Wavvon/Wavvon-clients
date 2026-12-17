use crate::hub_api::{typed_body, HubApi};
use crate::state::{active_api, AppState};
use crate::types::{HubBranding, InfoResponse};
use serde_json::Value;
use tauri::State;
use wavvon_sdk::generated::types::{
    CreateHubIconBody, CreateInviteBody, CreateRoleBody, CreateRoleCategoryBody,
    RejectHubPendingBody, ReorderRolesBody, SetChannelPermissionBody, SetChannelTalkPowerBody,
    UpdateHubBody, UpdateHubIconBody, UpdateRoleBody, UpdateRoleCategoryBody,
};

// ---------------------------------------------------------------------------
// User list
// ---------------------------------------------------------------------------

/// The full member roster of one hub, walking every page: the member list
/// wants everyone, and stopping at one page while saying nothing is the bug the
/// endpoint's pagination was added to fix.
async fn all_users(hub: &HubApi) -> Result<Vec<Value>, String> {
    let users = crate::paging::walk_pages(
        hub,
        "/users",
        &[],
        crate::paging::field("public_key"),
        "list_users",
    )
    .await?;
    Ok(users
        .into_iter()
        .map(|u| with_absolute_crest(u, hub.hub_url()))
        .collect())
}

#[tauri::command]
pub(crate) async fn list_users(state: State<'_, AppState>) -> Result<Vec<Value>, String> {
    all_users(&active_api(&state)?).await
}

/// The member roster of a joined hub identified by URL rather than "whichever
/// is active", for settings pages that act on one chosen hub.
#[tauri::command]
pub(crate) async fn list_users_on_hub(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    all_users(&crate::state::api_for(&state, &hub_url)?).await
}

/// The hub sends a cached crest image as a path on itself.
fn with_absolute_crest(mut user: Value, hub_url: &str) -> Value {
    if let Some(url) = user
        .get_mut("crest")
        .and_then(|c| c.get_mut("image_url"))
        .filter(|u| u.as_str().is_some_and(|s| s.starts_with('/')))
    {
        let path = url.as_str().unwrap_or_default().to_string();
        *url = serde_json::Value::String(format!("{}{path}", hub_url.trim_end_matches('/')));
    }
    user
}

#[cfg(test)]
mod crest_tests {
    use super::*;

    #[test]
    fn a_crest_image_path_becomes_a_hub_url() {
        let user = serde_json::json!({
            "public_key": "k", "display_name": null, "online": true,
            "crest": { "kind": "image", "image_url": "/crests/image/ab" }
        });
        let user = with_absolute_crest(user, "https://hub.example/");
        assert_eq!(
            user["crest"]["image_url"],
            "https://hub.example/crests/image/ab"
        );
    }
}

// ---------------------------------------------------------------------------
// Profile / me
// ---------------------------------------------------------------------------

#[tauri::command]
pub(crate) async fn get_me(state: State<'_, AppState>) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let res = hub
        .get("/me")
        .send()
        .await
        .map_err(|e| format!("Failed: {e}"))?;
    // The status and the hub's own words, so the shell can tell a hub that
    // refuses this session (classifyHubRefusal) from one it failed to reach.
    if !res.status().is_success() {
        let status = res.status().as_u16();
        let message = res.text();
        return Err(serde_json::json!({ "status": status, "message": message }).to_string());
    }
    res.json().map_err(|e| format!("Invalid: {e}"))
}

// ---------------------------------------------------------------------------
// Hub branding
// ---------------------------------------------------------------------------

#[tauri::command]
pub(crate) async fn get_hub_branding(state: State<'_, AppState>) -> Result<HubBranding, String> {
    let hub = active_api(&state)?;
    let info: InfoResponse = hub
        .op(|api| async move { api.get_info().send().await })
        .await
        .map_err(|e| format!("Failed: {e}"))?
        .json()
        .map_err(|e| format!("Invalid: {e}"))?;
    Ok(HubBranding {
        name: info.name,
        description: info.description,
        icon: info.icon,
        timezone: info.timezone,
    })
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) async fn update_hub_branding(
    name: Option<String>,
    description: Option<String>,
    icon: Option<String>,
    require_approval: Option<bool>,
    min_security_level: Option<u32>,
    max_channel_depth: Option<u32>,
    default_invite_role_id: Option<String>,
    timezone: Option<String>,
    birthdays_enabled: Option<bool>,
    afk_channel_id: Option<String>,
    afk_timeout_secs: Option<u32>,
    name_color_mode: Option<String>,
    max_attachment_bytes: Option<u64>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let body: UpdateHubBody = typed_body(serde_json::json!({
        "name": name,
        "description": description,
        "icon": icon,
        "require_approval": require_approval,
        "min_security_level": min_security_level,
        "max_channel_depth": max_channel_depth,
        "default_invite_role_id": default_invite_role_id,
        "timezone": timezone,
        "birthdays_enabled": birthdays_enabled,
        "afk_channel_id": afk_channel_id,
        "afk_timeout_secs": afk_timeout_secs,
        "name_color_mode": name_color_mode,
        "max_attachment_bytes": max_attachment_bytes,
    }))?;
    hub.op_ok(|api| {
        let body = body.clone();
        async move { api.update_hub().body(body).send().await }
    })
    .await?;

    if let Some(active_id) = state.active_hub.lock().unwrap().clone() {
        if let Some(s) = state.hubs.lock().unwrap().get_mut(&active_id) {
            if let Some(new_name) = name {
                s.hub_name = new_name;
            }
            if let Some(new_icon) = icon {
                s.hub_icon = if new_icon.is_empty() {
                    None
                } else {
                    Some(new_icon)
                };
            }
        }
    }

    Ok(())
}

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------

#[tauri::command]
pub(crate) async fn list_roles(state: State<'_, AppState>) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    hub.op(|api| async move { api.list_roles().send().await })
        .await
        .map_err(|e| format!("Failed: {e}"))?
        .json()
        .map_err(|e| format!("Invalid: {e}"))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) async fn create_role(
    name: String,
    permissions: Vec<String>,
    priority: i64,
    display_separately: Option<bool>,
    color: Option<String>,
    icon: Option<String>,
    category_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let mut body = serde_json::json!({
        "name": name,
        "permissions": permissions,
        "priority": priority,
        "display_separately": display_separately.unwrap_or(false),
    });
    // The hub's role-appearance fields use a tri-state deserializer where a
    // JSON-present `null` means "clear" — unlike this file's other Option<T>
    // params, we must omit these keys entirely (not send `null`) when the
    // caller didn't touch them, or every create would blank any appearance
    // fields the caller wasn't setting.
    let obj = body.as_object_mut().unwrap();
    if let Some(c) = color {
        obj.insert("color".to_string(), serde_json::Value::String(c));
    }
    if let Some(i) = icon {
        obj.insert("icon".to_string(), serde_json::Value::String(i));
    }
    if let Some(c) = category_id {
        obj.insert("category_id".to_string(), serde_json::Value::String(c));
    }
    let body: CreateRoleBody = typed_body(body)?;
    hub.op_json(|api| {
        let body = body.clone();
        async move { api.create_role().body(body).send().await }
    })
    .await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) async fn update_role(
    role_id: String,
    name: Option<String>,
    permissions: Option<Vec<String>>,
    priority: Option<i64>,
    display_separately: Option<bool>,
    color: Option<String>,
    icon: Option<String>,
    category_id: Option<String>,
    mentionable: Option<bool>,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let mut body = serde_json::json!({
        "name": name,
        "permissions": permissions,
        "priority": priority,
        "display_separately": display_separately,
        "mentionable": mentionable,
    });
    // See create_role: only send appearance keys the caller actually set —
    // Tauri collapses "omitted" and "explicit null" into the same `None`
    // here, so an always-present `null` would silently clear the role's
    // color/icon/category on every unrelated update (e.g. a permission toggle).
    let obj = body.as_object_mut().unwrap();
    if let Some(c) = color {
        obj.insert("color".to_string(), serde_json::Value::String(c));
    }
    if let Some(i) = icon {
        obj.insert("icon".to_string(), serde_json::Value::String(i));
    }
    if let Some(c) = category_id {
        obj.insert("category_id".to_string(), serde_json::Value::String(c));
    }
    let body: UpdateRoleBody = typed_body(body)?;
    hub.op_json(|api| {
        let role_id = role_id.clone();
        let body = body.clone();
        async move { api.update_role().role_id(role_id).body(body).send().await }
    })
    .await
}

/// PUT /roles/order: every role the caller may move, highest first, in one
/// call (Wavvon-clients#286).
#[tauri::command]
pub(crate) async fn reorder_roles(
    role_ids: Vec<String>,
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    let body: ReorderRolesBody = typed_body(serde_json::json!({ "role_ids": role_ids }))?;
    hub.op_json(|api| {
        let body = body.clone();
        async move { api.reorder_roles().body(body).send().await }
    })
    .await
}

#[tauri::command]
pub(crate) async fn delete_role(role_id: String, state: State<'_, AppState>) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.op_ok(|api| {
        let role_id = role_id.clone();
        async move { api.delete_role().role_id(role_id).send().await }
    })
    .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn list_user_roles(
    target_public_key: String,
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    hub.op_json(|api| {
        let key = target_public_key.clone();
        async move { api.list_user_roles().pubkey(key).send().await }
    })
    .await
}

#[tauri::command]
pub(crate) async fn assign_role(
    target_public_key: String,
    role_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.op_ok(|api| {
        let key = target_public_key.clone();
        let role_id = role_id.clone();
        async move {
            api.set_user_role()
                .pubkey(key)
                .role_id(role_id)
                .send()
                .await
        }
    })
    .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn unassign_role(
    target_public_key: String,
    role_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.op_ok(|api| {
        let key = target_public_key.clone();
        let role_id = role_id.clone();
        async move {
            api.delete_user_role()
                .pubkey(key)
                .role_id(role_id)
                .send()
                .await
        }
    })
    .await?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Role categories (display-only grouping containers for roles)
// ---------------------------------------------------------------------------

#[tauri::command]
pub(crate) async fn list_role_categories(state: State<'_, AppState>) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    hub.op(|api| async move { api.list_role_categories().send().await })
        .await
        .map_err(|e| format!("Failed: {e}"))?
        .json()
        .map_err(|e| format!("Invalid: {e}"))
}

#[tauri::command]
pub(crate) async fn create_role_category(
    name: String,
    position: i64,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body: CreateRoleCategoryBody =
        typed_body(serde_json::json!({ "name": name, "position": position }))?;
    hub.op_json(|api| {
        let body = body.clone();
        async move { api.create_role_category().body(body).send().await }
    })
    .await
}

#[tauri::command]
pub(crate) async fn update_role_category(
    category_id: String,
    name: Option<String>,
    color: Option<String>,
    icon: Option<String>,
    position: Option<i64>,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    // Tri-state fields on the hub side (`Some(None)` clears, absent leaves
    // untouched) — Tauri collapses "omitted" and "explicit null" into the
    // same `None`, so only send keys the caller actually set (same pattern
    // as create_role/update_role's color/icon/category_id above).
    let mut body = serde_json::json!({});
    let obj = body.as_object_mut().unwrap();
    if let Some(n) = name {
        obj.insert("name".to_string(), serde_json::Value::String(n));
    }
    if let Some(c) = color {
        obj.insert("color".to_string(), serde_json::Value::String(c));
    }
    if let Some(i) = icon {
        obj.insert("icon".to_string(), serde_json::Value::String(i));
    }
    if let Some(p) = position {
        obj.insert("position".to_string(), serde_json::json!(p));
    }
    let body: UpdateRoleCategoryBody = typed_body(body)?;
    hub.op_json(|api| {
        let category_id = category_id.clone();
        let body = body.clone();
        async move {
            api.update_role_category()
                .category_id(category_id)
                .body(body)
                .send()
                .await
        }
    })
    .await
}

#[tauri::command]
pub(crate) async fn delete_role_category(
    category_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.op_ok(|api| {
        let category_id = category_id.clone();
        async move {
            api.delete_role_category()
                .category_id(category_id)
                .send()
                .await
        }
    })
    .await?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Hub settings / members / icons
// ---------------------------------------------------------------------------

#[tauri::command]
pub(crate) async fn get_hub_settings(state: State<'_, AppState>) -> Result<Value, String> {
    let hub = active_api(&state)?;
    hub.op_json(|api| async move { api.get_hub_settings().send().await })
        .await
}

#[tauri::command]
pub(crate) async fn list_pending_members(state: State<'_, AppState>) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    crate::paging::walk_pages_with(
        move |cursor, limit| {
            let hub = hub.clone();
            async move {
                hub.op_json::<Vec<Value>, _, _, _, _>(|api| {
                    let cursor = cursor.clone();
                    async move {
                        let mut req = api.list_hub_pending().limit(limit);
                        if let Some(c) = cursor {
                            req = req.cursor(c);
                        }
                        req.send().await
                    }
                })
                .await
            }
        },
        crate::paging::field("public_key"),
        "list_pending_members",
    )
    .await
}

#[tauri::command]
pub(crate) async fn approve_member(
    target_public_key: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.op_ok(|api| {
        let key = target_public_key.clone();
        async move { api.approve_hub_pending().pubkey(key).send().await }
    })
    .await?;
    Ok(())
}

/// A pending joiner's application answers (join-forms.md). Returned as the
/// hub sent them: the view reads them, nothing here re-serialises them.
#[tauri::command]
pub(crate) async fn application_response(
    target_public_key: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    hub.op_json(|api| {
        let key = target_public_key.clone();
        async move {
            api.get_admin_application_response()
                .pubkey(key)
                .send()
                .await
        }
    })
    .await
}

/// Reject a pending joiner's application, with a reason they will read.
#[tauri::command]
pub(crate) async fn reject_member(
    target_public_key: String,
    reason: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let body = RejectHubPendingBody { reason };
    hub.op_ok(|api| {
        let key = target_public_key.clone();
        let body = body.clone();
        async move { api.reject_hub_pending().pubkey(key).body(body).send().await }
    })
    .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn list_hub_icons(state: State<'_, AppState>) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    let resp = hub
        .op_ok(|api| async move { api.list_hub_icons().send().await })
        .await?;
    resp.json::<Vec<Value>>()
        .map_err(|e| format!("Parse error: {e}"))
}

#[tauri::command]
pub(crate) async fn create_hub_icon(
    name: String,
    svg_content: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body = CreateHubIconBody { name, svg_content };
    let resp = hub
        .op_ok(|api| {
            let body = body.clone();
            async move { api.create_hub_icon().body(body).send().await }
        })
        .await?;
    resp.json::<Value>()
        .map_err(|e| format!("Parse error: {e}"))
}

#[tauri::command]
pub(crate) async fn rename_hub_icon(
    icon_id: String,
    name: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let body = UpdateHubIconBody { name };
    hub.op_ok(|api| {
        let (id, body) = (icon_id.clone(), body.clone());
        async move { api.update_hub_icon().icon_id(id).body(body).send().await }
    })
    .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn delete_hub_icon(
    icon_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.op_ok(|api| {
        let id = icon_id.clone();
        async move { api.delete_hub_icon().icon_id(id).send().await }
    })
    .await?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Member admin structs + moderation
// ---------------------------------------------------------------------------

/// Public keys of the members whose display name or key matches `q`
/// (`GET /users?q=`); the hub caps the query, this only forwards it.
#[tauri::command]
pub(crate) async fn search_member_keys(
    q: String,
    state: State<'_, AppState>,
) -> Result<Vec<String>, String> {
    let hub = active_api(&state)?;
    let users: Vec<Value> = crate::paging::walk_pages_with(
        move |cursor, limit| {
            let (hub, q) = (hub.clone(), q.clone());
            async move {
                hub.op_json::<Vec<Value>, _, _, _, _>(|api| {
                    let (q, cursor) = (q.clone(), cursor.clone());
                    async move {
                        let mut req = api.list_users().q(q).limit(limit);
                        if let Some(c) = cursor {
                            req = req.cursor(c);
                        }
                        req.send().await
                    }
                })
                .await
            }
        },
        crate::paging::field("public_key"),
        "search_member_keys",
    )
    .await?;
    Ok(users
        .iter()
        .filter_map(crate::paging::field("public_key"))
        .collect())
}

#[tauri::command]
pub(crate) async fn list_hub_members(state: State<'_, AppState>) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    crate::paging::walk_pages_with(
        move |cursor, limit| {
            let hub = hub.clone();
            async move {
                hub.op_json::<Vec<Value>, _, _, _, _>(|api| {
                    let cursor = cursor.clone();
                    async move {
                        let mut req = api.list_hub_members().limit(limit as i64);
                        if let Some(c) = cursor {
                            req = req.cursor(c);
                        }
                        req.send().await
                    }
                })
                .await
            }
        },
        crate::paging::field("public_key"),
        "list_hub_members",
    )
    .await
}

pub(crate) async fn post_moderation(
    state: &State<'_, AppState>,
    path: &str,
    body: serde_json::Value,
) -> Result<(), String> {
    let hub = active_api(state)?;
    hub.post(format!("/{path}")).json(&body).send_ok().await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn kick_user_cmd(
    target_public_key: String,
    reason: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    post_moderation(
        &state,
        "moderation/kick",
        serde_json::json!({
            "target_public_key": target_public_key,
            "reason": reason,
        }),
    )
    .await
}

#[tauri::command]
pub(crate) async fn voice_kick_cmd(
    channel_id: String,
    target_public_key: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    // Works without being in a room: a moderator removes someone from a room
    // they are only watching.
    active_api(&state)?
        .client()
        .kick_voice(&channel_id, &target_public_key)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn ban_user_cmd(
    target_public_key: String,
    reason: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    post_moderation(
        &state,
        "moderation/bans",
        serde_json::json!({
            "target_public_key": target_public_key,
            "reason": reason,
        }),
    )
    .await
}

#[tauri::command]
pub(crate) async fn report_message(
    message_id: String,
    reason: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    post_moderation(
        &state,
        &format!("messages/{message_id}/report"),
        serde_json::json!({ "reason": reason }),
    )
    .await
}

#[tauri::command]
pub(crate) async fn mute_user_cmd(
    target_public_key: String,
    reason: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    post_moderation(
        &state,
        "moderation/mutes",
        serde_json::json!({
            "target_public_key": target_public_key,
            "reason": reason,
        }),
    )
    .await
}

#[tauri::command]
pub(crate) async fn unmute_user_cmd(
    target_public_key: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.delete(format!("/moderation/mutes/{target_public_key}"))
        .send_ok()
        .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn list_mutes(state: State<'_, AppState>) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    crate::paging::fetch_all_pages_as(&hub, "/moderation/mutes", "target_public_key", "list_mutes")
        .await
}

#[tauri::command]
pub(crate) async fn timeout_user_cmd(
    target_public_key: String,
    duration_seconds: u64,
    reason: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    post_moderation(
        &state,
        "moderation/timeout",
        serde_json::json!({
            "target_public_key": target_public_key,
            "duration_seconds": duration_seconds,
            "reason": reason,
        }),
    )
    .await
}

#[tauri::command]
pub(crate) async fn channel_ban_user(
    channel_id: String,
    target_public_key: String,
    reason: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.post(format!("/channels/{channel_id}/bans"))
        .json(&serde_json::json!({
            "pubkey": target_public_key,
            "reason": reason,
        }))
        .send_ok()
        .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn channel_unban_user(
    channel_id: String,
    target_public_key: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.delete(format!("/channels/{channel_id}/bans/{target_public_key}"))
        .send_ok()
        .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn list_channel_bans(
    channel_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    hub.get(format!("/channels/{channel_id}/bans"))
        .send_json()
        .await
}

// ---------------------------------------------------------------------------
// Channel permission overwrites (Nested Channels §3.6)
// ---------------------------------------------------------------------------

#[tauri::command]
pub(crate) async fn get_channel_permissions(
    channel_id: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    hub.op_json(|api| {
        let channel_id = channel_id.clone();
        async move {
            api.list_channel_permissions()
                .channel_id(channel_id)
                .send()
                .await
        }
    })
    .await
}

#[tauri::command]
pub(crate) async fn set_channel_role_permissions(
    channel_id: String,
    role_id: String,
    allow: Vec<String>,
    deny: Vec<String>,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body: SetChannelPermissionBody =
        typed_body(serde_json::json!({ "allow": allow, "deny": deny }))?;
    hub.op_json(|api| {
        let channel_id = channel_id.clone();
        let role_id = role_id.clone();
        let body = body.clone();
        async move {
            api.set_channel_permission()
                .channel_id(channel_id)
                .role_id(role_id)
                .body(body)
                .send()
                .await
        }
    })
    .await
}

#[tauri::command]
pub(crate) async fn clear_channel_role_permissions(
    channel_id: String,
    role_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.op_ok(|api| {
        let channel_id = channel_id.clone();
        let role_id = role_id.clone();
        async move {
            api.delete_channel_permission()
                .channel_id(channel_id)
                .role_id(role_id)
                .send()
                .await
        }
    })
    .await?;
    Ok(())
}

#[derive(serde::Deserialize)]
struct PermissionCatalogueResponse {
    #[serde(default)]
    permissions: Vec<Value>,
}

/// GET /permissions — the permission catalogue this hub can express.
///
/// A hub too old to serve one has no such route and answers 404. The honest
/// reading of that is an empty catalogue rather than an error: its ids are the
/// older snake_case set, which share no spelling with these, so there is
/// nothing this build could offer against it anyway. **Any other failure stays
/// an error** — "could not ask" must not come back as "there are none".
#[tauri::command]
pub(crate) async fn list_permission_catalogue(
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    let resp = hub
        .op(|api| async move { api.list_permissions().send().await })
        .await
        .map_err(|e| format!("Failed: {e}"))?;
    if resp.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(Vec::new());
    }
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    let body: PermissionCatalogueResponse = resp.json().map_err(|e| format!("Invalid: {e}"))?;
    Ok(body.permissions)
}

#[tauri::command]
pub(crate) async fn voice_mute_user_cmd(
    target_public_key: String,
    reason: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    post_moderation(
        &state,
        "moderation/voice-mutes",
        serde_json::json!({
            "target_public_key": target_public_key,
            "reason": reason,
        }),
    )
    .await
}

#[tauri::command]
pub(crate) async fn voice_unmute_user_cmd(
    target_public_key: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.delete(format!("/moderation/voice-mutes/{target_public_key}"))
        .send_ok()
        .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn list_voice_mutes(state: State<'_, AppState>) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    hub.get("/moderation/voice-mutes").send_json().await
}

#[tauri::command]
pub(crate) async fn get_talk_power(
    channel_id: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    hub.op_json(|api| {
        let channel_id = channel_id.clone();
        async move {
            api.get_channel_talk_power()
                .channel_id(channel_id)
                .send()
                .await
        }
    })
    .await
}

#[tauri::command]
pub(crate) async fn set_talk_power_cmd(
    channel_id: String,
    min_talk_power: i64,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let body: SetChannelTalkPowerBody =
        typed_body(serde_json::json!({ "min_talk_power": min_talk_power }))?;
    hub.op_ok(|api| {
        let channel_id = channel_id.clone();
        let body = body.clone();
        async move {
            api.set_channel_talk_power()
                .channel_id(channel_id)
                .body(body)
                .send()
                .await
        }
    })
    .await?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Bans + invites
// ---------------------------------------------------------------------------

#[tauri::command]
pub(crate) async fn list_bans(state: State<'_, AppState>) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    crate::paging::fetch_all_pages_as(&hub, "/moderation/bans", "target_public_key", "list_bans")
        .await
}

#[tauri::command]
pub(crate) async fn unban_user(
    target_public_key: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.delete(format!("/moderation/bans/{target_public_key}"))
        .send_ok()
        .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn list_invites(state: State<'_, AppState>) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    crate::paging::walk_pages_with(
        move |cursor, limit| {
            let hub = hub.clone();
            async move {
                hub.op_json::<Vec<Value>, _, _, _, _>(|api| {
                    let cursor = cursor.clone();
                    async move {
                        let mut req = api.list_invites().limit(limit);
                        if let Some(c) = cursor {
                            req = req.cursor(c);
                        }
                        req.send().await
                    }
                })
                .await
            }
        },
        crate::paging::field("code"),
        "list_invites",
    )
    .await
}

#[tauri::command]
pub(crate) async fn create_invite(
    max_uses: Option<i64>,
    expires_in_seconds: Option<i64>,
    grant_role_id: Option<String>,
    bound_pubkey: Option<String>,
    code: Option<String>,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body: CreateInviteBody = typed_body(serde_json::json!({
        "max_uses": max_uses,
        "expires_in_seconds": expires_in_seconds,
        "grant_role_id": grant_role_id,
        "bound_pubkey": bound_pubkey,
        "code": code,
    }))?;
    hub.op_json(|api| {
        let body = body.clone();
        async move { api.create_invite().body(body).send().await }
    })
    .await
}

#[tauri::command]
pub(crate) async fn revoke_invite(code: String, state: State<'_, AppState>) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.op_ok(|api| {
        let code = code.clone();
        async move { api.delete_invite().code(code).send().await }
    })
    .await?;
    Ok(())
}

// ---------------------------------------------------------------------------
// User profile card (hub_url parameterized)
// ---------------------------------------------------------------------------

#[tauri::command]
pub(crate) async fn get_user_profile(
    hub_url: String,
    pubkey: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let url = format!("/users/{}/profile", pubkey);
    let res = hub.get(&url).send().await.map_err(|e| e.to_string())?;
    res.json().map_err(|e| e.to_string())
}

/// GET /me on a hub identified by URL, for the per-hub switches the profile
/// editor shows beside the profile itself.
#[tauri::command]
pub(crate) async fn get_me_on_hub(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let resp = hub.get("/me").send_ok().await?;
    resp.json().map_err(|e| e.to_string())
}

/// PATCH /me on a hub identified by URL rather than "whichever is active" —
/// the shared profile editor (packages/ui ProfileEditorSection) can write to
/// any joined hub with a live session, not just the active one.
#[tauri::command]
pub(crate) async fn update_my_profile_on_hub(
    hub_url: String,
    profile: serde_json::Value,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    hub.patch("/me").json(&profile).send_ok().await?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Content reports (moderation queue)
//
// Web has had these since the moderation suite shipped; desktop had no surface
// for them at all, so a moderator on desktop could not see what members had
// flagged. Parity pass 2026-09-08 — the UI is the shared
// `ReportsPage`, and this is the transport half.
// ---------------------------------------------------------------------------

#[tauri::command]
pub(crate) async fn list_reports(
    status: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    // The vocabulary is ours ("pending", "reviewed"), so this validates rather
    // than escapes: anything else is a caller bug, and silently encoding it
    // would send the hub a filter nobody meant.
    let query = match status.as_deref() {
        None | Some("") => String::new(),
        Some(s) if s.chars().all(|c| c.is_ascii_lowercase() || c == '_') => {
            format!("?status={s}")
        }
        Some(other) => return Err(format!("unsupported report status: {other}")),
    };
    let resp = hub
        .get(format!("/admin/reports{query}"))
        .send()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    resp.json().map_err(|e| format!("Invalid response: {e}"))
}

#[tauri::command]
pub(crate) async fn review_report(
    report_id: String,
    action: String,
    note: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let resp = hub
        .post(format!("/admin/reports/{report_id}/review"))
        .json(&serde_json::json!({ "action": action, "note": note }))
        .send()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    Ok(())
}

#[derive(serde::Deserialize)]
struct MemberHistoryResponse {
    #[serde(default)]
    entries: Vec<Value>,
}

#[tauri::command]
pub(crate) async fn fetch_member_history(
    pubkey: String,
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    let body: MemberHistoryResponse = hub
        .get(format!("/moderation/history/{pubkey}"))
        .send_json()
        .await?;
    Ok(body.entries)
}

#[tauri::command]
pub(crate) async fn list_banlist_flags(
    status: String,
    cursor: Option<String>,
    limit: Option<i64>,
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    let mut query = vec![("status", status)];
    if let Some(c) = cursor {
        query.push(("cursor", c));
    }
    if let Some(l) = limit {
        query.push(("limit", l.to_string()));
    }
    hub.get("/moderation/banlist-flags")
        .query(&query)
        .send_json()
        .await
}

#[tauri::command]
pub(crate) async fn dismiss_banlist_flag(
    id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.post(format!("/moderation/banlist-flags/{id}/dismiss"))
        .send_ok()
        .await?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Federated ban lists (federated-bans.md)
//
// Opt-in per hub: which peers' lists this hub subscribes to, whether it
// publishes its own, and the local overrides that win over both. Desktop had
// no surface for any of it.
// ---------------------------------------------------------------------------

/// Every banlist call is the same shape: admin auth on the active session, a
/// JSON body or none, and the hub's own message on failure.
async fn banlist_request<T: serde::de::DeserializeOwned>(
    state: &AppState,
    method: reqwest::Method,
    path: &str,
    body: Option<serde_json::Value>,
) -> Result<T, String> {
    let hub = active_api(state)?;
    let mut req = hub.request(method, path);
    if let Some(b) = body {
        req = req.json(&b);
    }
    let resp = req
        .send()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    // A 204 has no body.
    let text = resp.text();
    serde_json::from_str(if text.trim().is_empty() {
        "null"
    } else {
        &text
    })
    .map_err(|e| format!("Invalid response: {e}"))
}

/// A write whose answer nobody reads: some routes send back the row, some nothing.
async fn banlist_send(
    state: &AppState,
    method: reqwest::Method,
    path: &str,
    body: Option<serde_json::Value>,
) -> Result<(), String> {
    banlist_request::<serde::de::IgnoredAny>(state, method, path, body)
        .await
        .map(drop)
}

#[tauri::command]
pub(crate) async fn get_banlist_settings(state: State<'_, AppState>) -> Result<Value, String> {
    banlist_request(
        &state,
        reqwest::Method::GET,
        "/admin/settings/banlist",
        None,
    )
    .await
}

#[tauri::command]
pub(crate) async fn get_banlist_entries(
    source: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    let query: Vec<(&str, String)> = source
        .filter(|s| !s.is_empty())
        .map(|s| ("source", s))
        .into_iter()
        .collect();
    crate::paging::walk_pages(
        &hub,
        "/admin/banlist/entries",
        &query,
        // An entry is keyed by the pair, so the cursor is too.
        |e: &Value| {
            Some(format!(
                "{}:{}",
                e["source_hub_pubkey"].as_str()?,
                e["target_master_pubkey"].as_str()?
            ))
        },
        "get_banlist_entries",
    )
    .await
}

#[tauri::command]
pub(crate) async fn get_banlist_overrides(
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    banlist_request(
        &state,
        reqwest::Method::GET,
        "/admin/banlist/overrides",
        None,
    )
    .await
}

#[tauri::command]
pub(crate) async fn add_banlist_source(
    url: String,
    policy: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    banlist_send(
        &state,
        reqwest::Method::POST,
        "/admin/banlist/sources",
        Some(serde_json::json!({ "url": url, "policy": policy })),
    )
    .await
}

#[tauri::command]
pub(crate) async fn remove_banlist_source(
    url: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    banlist_send(
        &state,
        reqwest::Method::DELETE,
        "/admin/banlist/sources",
        Some(serde_json::json!({ "url": url })),
    )
    .await
}

#[tauri::command]
pub(crate) async fn update_banlist_source_policy(
    url: String,
    policy: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    banlist_send(
        &state,
        reqwest::Method::PATCH,
        "/admin/banlist/sources",
        Some(serde_json::json!({ "url": url, "policy": policy })),
    )
    .await
}

#[tauri::command]
pub(crate) async fn add_banlist_override(
    target_pubkey: String,
    override_type: String,
    reason: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    banlist_send(
        &state,
        reqwest::Method::POST,
        "/admin/banlist/overrides",
        Some(serde_json::json!({
            "target_pubkey": target_pubkey,
            "override_type": override_type,
            "reason": reason,
        })),
    )
    .await
}

#[tauri::command]
pub(crate) async fn remove_banlist_override(
    target_pubkey: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let path = format!(
        "/admin/banlist/overrides/{}",
        percent_encode(&target_pubkey)
    );
    banlist_send(&state, reqwest::Method::DELETE, &path, None).await
}

#[tauri::command]
pub(crate) async fn set_banlist_publish(
    publish: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    banlist_send(
        &state,
        reqwest::Method::PATCH,
        "/admin/settings/banlist",
        Some(serde_json::json!({ "publish_banlist": publish })),
    )
    .await
}

/// Percent-encode everything outside the unreserved set. A hub URL used as a
/// query value carries `:` and `/`, and a pubkey is hex — but both arrive from
/// a text field, so neither is worth trusting to be what it should.
fn percent_encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.as_bytes() {
        if b.is_ascii_alphanumeric() || b"-_.~".contains(b) {
            out.push(*b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

// ── Outgoing webhooks (webhooks.md "Outgoing webhooks") ─────────────────────
//
// The last section of the admin surface that was web-only. Nine routes, all
// on the active session like the rest of the moderation tab. Shapes are
// deserialized straight through: the hub owns them, and re-declaring the
// fields here would be a second place to keep in sync for no gain — the
// section reads them in TypeScript.

#[tauri::command]
pub(crate) async fn admin_list_outgoing_webhooks(
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    let resp = hub
        .get("/admin/outgoing-webhooks")
        .send()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    resp.json().map_err(|e| format!("Invalid response: {e}"))
}

#[tauri::command]
pub(crate) async fn admin_create_outgoing_webhook(
    url: String,
    display_name: Option<String>,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let resp = hub
        .post("/admin/outgoing-webhooks")
        .json(&serde_json::json!({ "url": url, "display_name": display_name }))
        .send()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    resp.json().map_err(|e| format!("Invalid response: {e}"))
}

/// PATCH with a hand-built body: Tauri gives the same `None` for an omitted argument and an explicit
/// null, and this endpoint reads an absent field as "leave it alone". Sending
/// nulls for the two fields the caller did not touch would clear them.
#[tauri::command]
pub(crate) async fn admin_update_outgoing_webhook(
    id: String,
    url: Option<String>,
    display_name: Option<String>,
    active: Option<bool>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let mut body = serde_json::Map::new();
    if let Some(url) = url {
        body.insert("url".into(), serde_json::Value::String(url));
    }
    if let Some(name) = display_name {
        body.insert("display_name".into(), serde_json::Value::String(name));
    }
    if let Some(active) = active {
        body.insert("active".into(), serde_json::Value::Bool(active));
    }
    let resp = hub
        .patch(format!("/admin/outgoing-webhooks/{id}"))
        .json(&serde_json::Value::Object(body))
        .send()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn admin_delete_outgoing_webhook(
    id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let resp = hub
        .delete(format!("/admin/outgoing-webhooks/{id}"))
        .send()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn admin_get_outgoing_webhook_subscriptions(
    id: String,
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    let resp = hub
        .get(format!("/admin/outgoing-webhooks/{id}/subscriptions"))
        .send()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    resp.json().map_err(|e| format!("Invalid response: {e}"))
}

#[tauri::command]
pub(crate) async fn admin_set_outgoing_webhook_subscriptions(
    id: String,
    subscriptions: Vec<Value>,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let resp = hub
        .put(format!("/admin/outgoing-webhooks/{id}/subscriptions"))
        .json(&serde_json::json!({ "subscriptions": subscriptions }))
        .send()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    resp.json().map_err(|e| format!("Invalid response: {e}"))
}

#[tauri::command]
pub(crate) async fn admin_rotate_outgoing_webhook_secret(
    id: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let resp = hub
        .post(format!("/admin/outgoing-webhooks/{id}/rotate-secret"))
        .json(&serde_json::json!({}))
        .send()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    resp.json().map_err(|e| format!("Invalid response: {e}"))
}

#[tauri::command]
pub(crate) async fn admin_enable_outgoing_webhook(
    id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let resp = hub
        .post(format!("/admin/outgoing-webhooks/{id}/enable"))
        .json(&serde_json::json!({}))
        .send()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn admin_list_outgoing_webhook_deliveries(
    id: String,
    limit: Option<u32>,
    cursor: Option<String>,
    event_type: Option<String>,
    success: Option<bool>,
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    let hub = active_api(&state)?;
    let mut query: Vec<(&str, String)> = Vec::new();
    if let Some(limit) = limit {
        query.push(("limit", limit.to_string()));
    }
    if let Some(cursor) = cursor {
        query.push(("cursor", cursor));
    }
    if let Some(event_type) = event_type.as_deref() {
        query.push(("event_type", event_type.to_string()));
    }
    if let Some(success) = success {
        query.push(("success", success.to_string()));
    }
    let resp = hub
        .get(format!("/admin/outgoing-webhooks/{id}/deliveries"))
        .query(&query)
        .send()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    resp.json().map_err(|e| format!("Invalid response: {e}"))
}

/// The hub's raid lockdown settings, as `/admin/settings/lockdown` returns them.
#[tauri::command]
pub(crate) async fn get_lockdown(state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    let resp = hub.get("/admin/settings/lockdown").send_ok().await?;
    resp.json().map_err(|e| format!("Invalid response: {e}"))
}

/// Replace the raid lockdown settings; answers with what is now in force.
#[tauri::command]
pub(crate) async fn put_lockdown(
    settings: serde_json::Value,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    let resp = hub
        .put("/admin/settings/lockdown")
        .json(&settings)
        .send_ok()
        .await?;
    resp.json().map_err(|e| format!("Invalid response: {e}"))
}
