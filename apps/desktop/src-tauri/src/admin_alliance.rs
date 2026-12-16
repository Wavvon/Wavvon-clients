use crate::http::SendRetrying;
use crate::state::{active_session, AppState};
use tauri::State;

#[derive(serde::Serialize, serde::Deserialize, Clone)]
pub(crate) struct AllianceInfo {
    pub id: String,
    pub name: String,
    pub created_by: String,
    pub created_at: i64,
    /// The other member hubs, oldest first (`links.names`).
    #[serde(default)]
    pub member_hub_names: Vec<String>,
}

#[derive(serde::Serialize, serde::Deserialize, Clone)]
pub(crate) struct AllianceMemberInfo {
    pub hub_public_key: String,
    pub hub_name: String,
    pub hub_url: String,
    pub joined_at: i64,
}

#[derive(serde::Serialize, serde::Deserialize, Clone)]
pub(crate) struct AllianceDetail {
    pub id: String,
    pub name: String,
    pub created_by: String,
    pub created_at: i64,
    pub members: Vec<AllianceMemberInfo>,
    /// Whether this hub lists its opted-in members to the partners (`alliance.people`).
    #[serde(default)]
    pub people_visible: bool,
}

#[derive(serde::Serialize, serde::Deserialize, Clone)]
pub(crate) struct AllianceInvite {
    pub token: String,
    pub alliance_id: String,
    pub alliance_name: String,
    pub hub_url: String,
}

#[derive(serde::Serialize, serde::Deserialize, Clone)]
pub(crate) struct AllianceSharedChannel {
    pub channel_id: String,
    pub channel_name: String,
    pub hub_public_key: String,
    pub hub_name: String,
    pub channel_type: String,
    pub parent_id: Option<String>,
    pub is_category: bool,
}

#[derive(serde::Serialize, serde::Deserialize, Clone)]
pub(crate) struct PendingAllianceInvite {
    pub id: String,
    pub alliance_id: String,
    pub alliance_name: String,
    pub from_hub_url: String,
    pub from_hub_name: String,
    pub from_hub_public_key: String,
    pub invite_token: String,
    pub created_at: i64,
    pub message: Option<String>,
    /// What the inviter stated about the alliance (`links.names`).
    #[serde(default)]
    pub member_hub_names: Option<Vec<String>>,
    #[serde(default)]
    pub shared_channel_count: Option<i64>,
}

#[derive(serde::Serialize, serde::Deserialize, Clone)]
pub(crate) struct ProxiedMessage {
    pub id: String,
    pub channel_id: String,
    pub sender: String,
    pub sender_name: Option<String>,
    pub content: String,
    pub created_at: i64,
    pub edited_at: Option<i64>,
    #[serde(default)]
    pub attachments: Vec<serde_json::Value>,
}

#[tauri::command]
pub(crate) async fn list_alliances(
    state: State<'_, AppState>,
) -> Result<Vec<AllianceInfo>, String> {
    let (hub_url, token) = active_session(&state)?;
    let client = state.http_client.clone();
    crate::http::send_json(
        client
            .get(format!("{hub_url}/alliances"))
            .bearer_auth(&token),
    )
    .await
}

/// The hubs in one alliance, for offering them as certification issuers.
#[tauri::command]
pub(crate) async fn get_alliance_members(
    alliance_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<AllianceMemberInfo>, String> {
    let (hub_url, token) = active_session(&state)?;
    let resp = crate::http::send_ok(
        state
            .http_client
            .get(format!("{hub_url}/alliances/{alliance_id}"))
            .bearer_auth(&token),
    )
    .await?;
    let detail: AllianceDetail = resp.json().await.map_err(|e| format!("Invalid: {e}"))?;
    Ok(detail.members)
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
    let (hub_url, token) = active_session(&state)?;
    let mut query = vec![("hub", hub), ("limit", limit.to_string())];
    if let Some(q) = q.filter(|q| !q.is_empty()) {
        query.push(("q", q));
    }
    if let Some(c) = cursor {
        query.push(("cursor", c));
    }
    crate::http::send_json(
        state
            .http_client
            .get(format!("{hub_url}/alliances/{alliance_id}/people"))
            .query(&query)
            .bearer_auth(&token),
    )
    .await
}

/// One alliance: its member hubs with the day each joined, and the people switch.
#[tauri::command]
pub(crate) async fn get_alliance(
    alliance_id: String,
    state: State<'_, AppState>,
) -> Result<AllianceDetail, String> {
    let (hub_url, token) = active_session(&state)?;
    crate::http::send_json(
        state
            .http_client
            .get(format!("{hub_url}/alliances/{alliance_id}"))
            .bearer_auth(&token),
    )
    .await
}

/// `PUT /alliances/{id}/people-visibility`: the alliance-wide people switch.
#[tauri::command]
pub(crate) async fn set_alliance_people_visible(
    alliance_id: String,
    visible: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let (hub_url, token) = active_session(&state)?;
    crate::http::send_ok(
        state
            .http_client
            .put(format!(
                "{hub_url}/alliances/{alliance_id}/people-visibility"
            ))
            .bearer_auth(&token)
            .json(&serde_json::json!({ "visible": visible })),
    )
    .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn create_alliance(
    name: String,
    state: State<'_, AppState>,
) -> Result<AllianceInfo, String> {
    let (hub_url, token) = active_session(&state)?;
    let client = state.http_client.clone();
    crate::http::send_json(
        client
            .post(format!("{hub_url}/alliances"))
            .bearer_auth(&token)
            .json(&serde_json::json!({ "name": name })),
    )
    .await
}

#[tauri::command]
pub(crate) async fn create_alliance_invite(
    alliance_id: String,
    state: State<'_, AppState>,
) -> Result<AllianceInvite, String> {
    let (hub_url, token) = active_session(&state)?;
    let client = state.http_client.clone();
    crate::http::send_json(
        client
            .post(format!("{hub_url}/alliances/{alliance_id}/invite"))
            .bearer_auth(&token),
    )
    .await
}

#[tauri::command]
pub(crate) async fn join_alliance(
    inviter_hub_url: String,
    alliance_id: String,
    invite_token: String,
    own_hub_public_url: String,
    state: State<'_, AppState>,
) -> Result<AllianceDetail, String> {
    let (hub_url, token) = active_session(&state)?;
    let client = state.http_client.clone();
    crate::http::send_json(
        client
            .post(format!("{hub_url}/alliances/join"))
            .bearer_auth(&token)
            .json(&serde_json::json!({
                "inviter_hub_url": inviter_hub_url,
                "alliance_id": alliance_id,
                "invite_token": invite_token,
                "own_hub_url": own_hub_public_url,
            })),
    )
    .await
}

#[tauri::command]
pub(crate) async fn leave_alliance(
    alliance_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let (hub_url, token) = active_session(&state)?;
    let client = state.http_client.clone();
    crate::http::send_ok(
        client
            .delete(format!("{hub_url}/alliances/{alliance_id}/leave"))
            .bearer_auth(&token),
    )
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
    let (hub_url, token) = active_session(&state)?;
    let client = state.http_client.clone();
    crate::http::send_ok(
        client
            .post(format!("{hub_url}/alliances/{alliance_id}/push-invite"))
            .bearer_auth(&token)
            .json(&serde_json::json!({
                "target_hub_url": target_hub_url,
                "own_hub_url": own_hub_url,
                "message": message,
            })),
    )
    .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn list_pending_alliance_invites(
    state: State<'_, AppState>,
) -> Result<Vec<PendingAllianceInvite>, String> {
    let (hub_url, token) = active_session(&state)?;
    let client = state.http_client.clone();
    crate::http::send_json(
        client
            .get(format!("{hub_url}/alliances/pending-invites"))
            .bearer_auth(&token),
    )
    .await
}

#[tauri::command]
pub(crate) async fn respond_to_alliance_invite(
    invite_id: String,
    accept: bool,
    own_hub_url: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let (hub_url, token) = active_session(&state)?;
    let client = state.http_client.clone();
    if accept {
        let url_val = own_hub_url.unwrap_or_default();
        crate::http::send_ok(
            client
                .post(format!(
                    "{hub_url}/alliances/pending-invites/{invite_id}/accept"
                ))
                .bearer_auth(&token)
                .json(&serde_json::json!({ "own_hub_url": url_val })),
        )
        .await?;
    } else {
        crate::http::send_ok(
            client
                .delete(format!("{hub_url}/alliances/pending-invites/{invite_id}"))
                .bearer_auth(&token),
        )
        .await?;
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn list_alliance_shared_channels(
    alliance_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<AllianceSharedChannel>, String> {
    let (hub_url, token) = active_session(&state)?;
    let client = state.http_client.clone();
    crate::http::send_json(
        client
            .get(format!("{hub_url}/alliances/{alliance_id}/channels"))
            .bearer_auth(&token),
    )
    .await
}

#[tauri::command]
pub(crate) async fn get_alliance_channel_messages(
    alliance_id: String,
    channel_id: String,
    cursor: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<ProxiedMessage>, String> {
    let (hub_url, token) = active_session(&state)?;
    let client = state.http_client.clone();
    let mut query = vec![("limit", "50".to_string())];
    if let Some(cursor) = cursor {
        query.push(("cursor", cursor));
    }
    let resp = crate::http::send_ok(
        client
            .get(format!(
                "{hub_url}/alliances/{alliance_id}/channels/{channel_id}/messages"
            ))
            .query(&query)
            .bearer_auth(&token),
    )
    .await?;
    // The hub pages newest first; the view, like get_messages', reads oldest
    // first.
    let mut messages: Vec<ProxiedMessage> =
        resp.json().await.map_err(|e| format!("Invalid: {e}"))?;
    messages.reverse();
    Ok(messages)
}

#[tauri::command]
pub(crate) async fn send_alliance_channel_message(
    alliance_id: String,
    channel_id: String,
    content: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let (hub_url, token) = active_session(&state)?;
    let client = state.http_client.clone();
    crate::http::send_ok(
        client
            .post(format!(
                "{hub_url}/alliances/{alliance_id}/channels/{channel_id}/messages"
            ))
            .bearer_auth(&token)
            .json(&serde_json::json!({ "content": content })),
    )
    .await?;
    Ok(())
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
    let (hub_url, token) = active_session(&state)?;
    // Matches FORUM_PAGE_SIZE in packages/ui, as forum_list_posts does.
    let mut query = vec![("limit", "50".to_string())];
    if let Some(c) = cursor {
        query.push(("cursor", c));
    }
    if let Some(t) = tag_id {
        query.push(("tag", t));
    }
    crate::http::send_json(
        state
            .http_client
            .get(format!(
                "{hub_url}/alliances/{alliance_id}/channels/{channel_id}/posts"
            ))
            .query(&query)
            .bearer_auth(&token),
    )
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
    let (hub_url, token) = active_session(&state)?;
    let mut req = state.http_client.get(format!(
        "{hub_url}/alliances/{alliance_id}/channels/{channel_id}/posts/{post_id}"
    ));
    if let Some(after) = after {
        req = req.query(&[("after", after)]);
    }
    crate::http::send_json(req.bearer_auth(&token)).await
}

/// Remote writes carry no tags and no attachments (forum.md §10.4).
#[tauri::command]
pub(crate) async fn alliance_forum_create_post(
    alliance_id: String,
    channel_id: String,
    title: String,
    body: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let (hub_url, token) = active_session(&state)?;
    crate::http::send_json(
        state
            .http_client
            .post(format!(
                "{hub_url}/alliances/{alliance_id}/channels/{channel_id}/posts"
            ))
            .bearer_auth(&token)
            .json(&serde_json::json!({ "title": title, "body": body })),
    )
    .await
}

#[tauri::command]
pub(crate) async fn alliance_forum_create_reply(
    alliance_id: String,
    channel_id: String,
    post_id: String,
    body: String,
    reply_to_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let (hub_url, token) = active_session(&state)?;
    crate::http::send_json(
        state
            .http_client
            .post(format!(
                "{hub_url}/alliances/{alliance_id}/channels/{channel_id}/posts/{post_id}/replies"
            ))
            .bearer_auth(&token)
            .json(&serde_json::json!({ "body": body, "reply_to_id": reply_to_id })),
    )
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
    let (hub_url, token) = active_session(&state)?;
    let mut url =
        format!("{hub_url}/alliances/{alliance_id}/channels/{channel_id}/posts/{post_id}");
    if let Some(reply_id) = reply_id {
        url.push_str(&format!("/replies/{reply_id}"));
    }
    url.push_str("/reactions");
    let request = if add {
        state
            .http_client
            .post(url)
            .json(&serde_json::json!({ "emoji": emoji }))
    } else {
        let encoded = crate::messages::urlencoding_emoji(&emoji);
        state.http_client.delete(format!("{url}/{encoded}"))
    };
    crate::http::send_ok(request.bearer_auth(&token)).await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn share_channel_with_alliance(
    alliance_id: String,
    channel_id: String,
    include_descendants: Option<bool>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let (hub_url, token) = active_session(&state)?;
    let client = state.http_client.clone();
    crate::http::send_ok(
        client
            .post(format!("{hub_url}/alliances/{alliance_id}/channels"))
            .bearer_auth(&token)
            .json(&serde_json::json!({
                "channel_id": channel_id,
                "include_descendants": include_descendants.unwrap_or(false),
            })),
    )
    .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn unshare_channel_from_alliance(
    alliance_id: String,
    channel_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let (hub_url, token) = active_session(&state)?;
    let client = state.http_client.clone();
    crate::http::send_ok(
        client
            .delete(format!(
                "{hub_url}/alliances/{alliance_id}/channels/{channel_id}"
            ))
            .bearer_auth(&token),
    )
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
    let (hub_url, token) = crate::state::active_session(&state)?;
    let base = format!("{hub_url}/alliances/{alliance_id}/managers");
    let role = || role_id.clone().ok_or("role_id required".to_string());
    let req = match action.as_str() {
        "list" => state.http_client.get(&base),
        "grant" => state.http_client.put(format!("{base}/{}", role()?)),
        "revoke" => state.http_client.delete(format!("{base}/{}", role()?)),
        other => return Err(format!("unknown action: {other}")),
    };
    let resp = req
        .bearer_auth(&token)
        .send_retrying()
        .await
        .map_err(|e| format!("Failed: {e}"))?;
    if action == "list" && resp.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    if !resp.status().is_success() {
        return Err(resp.text().await.unwrap_or_default());
    }
    if action != "list" {
        return Ok(None);
    }
    resp.json()
        .await
        .map(Some)
        .map_err(|e| format!("Invalid: {e}"))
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
    let (hub_url, token) = active_session(&state)?;
    let base = format!("{hub_url}/alliances/{alliance_id}/roles");
    let role = || role_id.clone().ok_or("role_id required".to_string());
    let key = || pubkey.clone().ok_or("pubkey required".to_string());
    let mut body = serde_json::Map::new();
    if let Some(n) = &name {
        body.insert("name".into(), n.clone().into());
    }
    if let Some(c) = &colour {
        body.insert("colour".into(), c.clone().into());
    }
    let client = &state.http_client;
    let req = match action.as_str() {
        "list" => client.get(&base),
        "list_local" => client.get(&base).query(&[("local_only", "true")]),
        "create" => client.post(&base).json(&body),
        "update" => client.put(format!("{base}/{}", role()?)).json(&body),
        "delete" => client.delete(format!("{base}/{}", role()?)),
        "holders" => client.get(format!("{base}/{}/holders", role()?)),
        "add_holder" => client.put(format!("{base}/{}/holders/{}", role()?, key()?)),
        "remove_holder" => client.delete(format!("{base}/{}/holders/{}", role()?, key()?)),
        other => return Err(format!("unknown action: {other}")),
    };
    let resp = crate::http::send_ok(req.bearer_auth(&token)).await?;
    if matches!(action.as_str(), "list" | "list_local" | "holders") {
        resp.json().await.map_err(|e| format!("Invalid: {e}"))
    } else {
        Ok(serde_json::Value::Null)
    }
}
