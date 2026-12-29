//! Sessions with the hubs of allies, one per voice room of theirs. A room, its
//! screen shares and its cameras live on the hub that owns it, which the
//! member never joined: a visit is not in `AppState::hubs`, and its id
//! (`visit:<channel>`) stands where a hub id does for events and sockets.

use crate::state::{active_api, AppState, WsCommand};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::mpsc::UnboundedSender;
use tokio::task::AbortHandle;

const PREFIX: &str = "visit:";

pub(crate) struct Visit {
    pub hub_url: String,
    pub client: wavvon_sdk::Client,
    pub ws_tx: UnboundedSender<WsCommand>,
    task: AbortHandle,
}

impl Visit {
    pub fn end(self) {
        self.task.abort();
    }
}

pub(crate) fn is_visit(id: &str) -> bool {
    id.starts_with(PREFIX)
}

/// Opens the visit to an ally's voice room: our own hub vouches for the member
/// with a grant, which the owning hub redeems for a session confined to that
/// room. Returns the visit's id. The caller has asked the member first: the
/// owning hub sees this device's address.
#[tauri::command]
pub(crate) async fn open_visit(
    alliance_id: String,
    channel_id: String,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<String, String> {
    let id = format!("{PREFIX}{channel_id}");
    if state.visits.lock().unwrap().contains_key(&id) {
        return Ok(id);
    }
    let hub = active_api(&state)?;
    let body = wavvon_sdk::generated::types::CreateAllianceVoiceGrantBody { channel_id };
    let minted: serde_json::Value = hub
        .op_ok(|api| {
            let (alliance_id, body) = (alliance_id.clone(), body.clone());
            async move {
                api.create_alliance_voice_grant()
                    .alliance_id(alliance_id)
                    .body(body)
                    .send()
                    .await
            }
        })
        .await?
        .json()
        .map_err(|e| format!("Invalid grant: {e}"))?;
    let hub_url = minted["owner_hub_url"]
        .as_str()
        .ok_or("grant names no hub")?
        .trim_end_matches('/')
        .to_string();

    // Asked before the identity signs anything for a hub the member never joined.
    let info = crate::http::info(
        &hub_url,
        crate::http::MAX_ATTEMPTS,
        crate::http::ATTEMPT_TIMEOUT,
    )
    .await
    .map_err(|e| crate::http::failure_text(&e, &crate::http::url_of(&hub_url, "/info")))?;
    let supports = info["capabilities"]
        .as_array()
        .is_some_and(|caps| caps.iter().any(|c| c == "voice.alliance"));
    if !supports {
        return Err("owner_hub_no_alliance_voice".to_string());
    }

    let creds = crate::auth_creds::load_active_credentials()?;
    let store = crate::key_store::active()?;
    let client = creds
        .visitor_client(&hub_url, &minted, &state.http_client, store)
        .await?;
    let ws = crate::ws::run_socket(id.clone(), hub_url.clone(), client, app.clone()).await?;
    if ws.parked {
        return Err("The hub refused the connection".to_string());
    }
    state.visits.lock().unwrap().insert(
        id.clone(),
        Visit {
            hub_url,
            client: ws.client,
            ws_tx: ws.cmd_tx,
            task: ws.task.abort_handle(),
        },
    );
    let ended = id.clone();
    tokio::spawn(async move {
        // An aborted task was closed on purpose, and may have a successor.
        if ws.task.await.is_ok() {
            if let Some(state) = app.try_state::<AppState>() {
                state.visits.lock().unwrap().remove(&ended);
            }
            let _ = app.emit("visit-closed", &ended);
        }
    });
    Ok(id)
}

#[tauri::command]
pub(crate) fn close_visit(visit_id: String, state: State<'_, AppState>) {
    if let Some(visit) = state.visits.lock().unwrap().remove(&visit_id) {
        visit.end();
    }
}
