use crate::hub_api::{read_answer, read_ok, typed_body};
use crate::state::{AppState, WsCommand};
use serde_json::Value;
use tauri::State;
use wavvon_sdk::generated::types::{AppNeed, CreateAdminWebhookBody};

/// GET /apps -- the apps registered on this hub, with the slash commands
/// each one answers. Readable by any member; registering is the gated act.
#[tauri::command]
pub(crate) async fn list_apps(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    read_answer(
        hub.op(|api| async move { api.list_apps().send().await })
            .await,
    )
}

/// The admin side of programs (`apps.needs`, roles.manage): `list` is
/// `GET /admin/apps`, `grant` grants one declared need, `grant_all` every
/// missing one. The hub's own shapes pass through.
#[tauri::command]
pub(crate) async fn admin_apps(
    action: String,
    pubkey: Option<String>,
    need: Option<serde_json::Value>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = crate::state::active_api(&state)?;
    let key = || {
        pubkey
            .clone()
            .filter(|k| !k.is_empty() && k.chars().all(|c| c.is_ascii_hexdigit()))
            .ok_or("pubkey required".to_string())
    };
    match action.as_str() {
        "list" => {
            hub.op_json::<Value, _, _, _, _>(
                |api| async move { api.admin_list_apps().send().await },
            )
            .await
        }
        "grant" => {
            let key = key()?;
            let need: AppNeed = typed_body(need.ok_or("need required".to_string())?)?;
            hub.op_json::<Value, _, _, _, _>(|api| {
                let (key, need) = (key.clone(), need.clone());
                async move {
                    api.admin_grant_app_need()
                        .pubkey(key)
                        .body(need)
                        .send()
                        .await
                }
            })
            .await
        }
        "grant_all" => {
            let key = key()?;
            hub.op_json::<Value, _, _, _, _>(|api| {
                let key = key.clone();
                async move { api.admin_grant_all_app_needs().pubkey(key).send().await }
            })
            .await
        }
        other => Err(format!("unknown action: {other}")),
    }
}

// ---------------------------------------------------------------------------
// Component interactions
// ---------------------------------------------------------------------------

#[tauri::command]
pub(crate) async fn send_component_interaction(
    hub_url: String,
    message_id: String,
    custom_id: String,
    values: Vec<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hubs = state.hubs.lock().unwrap();
    let session = hubs
        .values()
        .find(|s| s.hub_url.trim_end_matches('/') == hub_url.trim_end_matches('/'))
        .ok_or_else(|| format!("No active session for hub: {hub_url}"))?;
    let tx = session.ws_tx.clone();
    drop(hubs);
    let payload = serde_json::json!({
        "type": "component_interaction",
        "message_id": message_id,
        "custom_id": custom_id,
        "values": values,
    });
    tx.send(WsCommand::Raw(payload.to_string()))
        .map_err(|_| "WS closed".to_string())
}

// ---------------------------------------------------------------------------
// Webhooks
// ---------------------------------------------------------------------------

#[tauri::command]
pub(crate) async fn admin_list_webhooks(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    read_answer(
        hub.op(|api| async move { api.list_admin_webhooks().send().await })
            .await,
    )
}

#[tauri::command]
pub(crate) async fn admin_create_webhook(
    hub_url: String,
    channel_id: String,
    display_name: String,
    avatar_url: Option<String>,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let body: CreateAdminWebhookBody = typed_body(serde_json::json!({
        "channel_id": channel_id,
        "display_name": display_name,
        "avatar_url": avatar_url,
    }))?;
    read_answer(
        hub.op(|api| {
            let body = body.clone();
            async move { api.create_admin_webhook().body(body).send().await }
        })
        .await,
    )
}

#[tauri::command]
pub(crate) async fn admin_regenerate_webhook(
    hub_url: String,
    webhook_id: String,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    read_answer(
        hub.op(|api| {
            let id = webhook_id.clone();
            async move { api.regenerate_admin_webhook().id(id).send().await }
        })
        .await,
    )
}

#[tauri::command]
pub(crate) async fn admin_delete_webhook(
    hub_url: String,
    webhook_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    read_ok(
        hub.op(|api| {
            let id = webhook_id.clone();
            async move { api.delete_admin_webhook().id(id).send().await }
        })
        .await,
    )
}
