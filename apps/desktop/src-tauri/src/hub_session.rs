use crate::auth_creds::{LoginError, LoginOptions};
use crate::local_store::{
    load_active_hub_id, load_profile, load_saved_hubs, save_active_hub_id, save_hubs_list,
};
use crate::state::{AppState, HubSession};
use crate::types::{HubInfo, InfoResponse, SavedHub};
use crate::ws::spawn_ws_task;
use tauri::{AppHandle, State};

#[tauri::command]
pub(crate) async fn add_hub(
    hub_url: String,
    invite_code: Option<String>,
    challenge_token: Option<String>,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<HubInfo, String> {
    Ok(connect_hub(
        hub_url,
        invite_code,
        challenge_token,
        None,
        false,
        &state,
        &app,
    )
    .await?)
}

/// Sign in to a hub and seat the session. `known_hub_key` is the key a saved
/// hub is stored under: a hub presenting another one its old key never
/// endorsed is refused as `LoginError::HubIdentityChanged`. With `still_saved` a
/// hub removed while it was signing in is not seated.
async fn connect_hub(
    hub_url: String,
    invite_code: Option<String>,
    challenge_token: Option<String>,
    known_hub_key: Option<&str>,
    still_saved: bool,
    state: &State<'_, AppState>,
    app: &AppHandle,
) -> Result<HubInfo, LoginError> {
    let creds = crate::auth_creds::load_active_credentials()?;
    let account = crate::accounts::active_identity_id()?;

    let client = state.http_client.clone();

    let info = crate::http::info(&hub_url, 1, crate::http::ATTEMPT_TIMEOUT)
        .await
        .map_err(|e| match e {
            e if not_a_hub(&e) => NOT_A_HUB.to_string(),
            e if matches!(e, wavvon_sdk::Error::Decode(_))
                || crate::http::refused_status(&e).is_some() =>
            {
                format!(
                    "Invalid info response: {}",
                    crate::http::undecodable(&crate::http::url_of(&hub_url, "/info"))
                )
            }
            other => crate::http::unreachable_text(&other),
        })?;
    let info: InfoResponse =
        serde_json::from_value(info).map_err(|e| format!("Invalid info response: {e}"))?;

    let hub_id = info.public_key.clone();
    let hub_name = info.name.clone();
    let hub_icon = info.icon.clone();

    let auth = creds
        .authenticate(
            &hub_url,
            &client,
            LoginOptions {
                invite_code: invite_code.as_deref(),
                challenge_token: challenge_token.as_deref(),
                known_hub_key,
                ..Default::default()
            },
        )
        .await?;
    // Off the sign-in path: the copy the next sign-in presents from.
    if let Ok(path) = crate::certs::cert_copy_path() {
        tauri::async_runtime::spawn(crate::certs::refresh_cert_copy(
            hub_url.clone(),
            creds.cert_subject(),
            path,
        ));
    }

    let ws = spawn_ws_task(hub_id.clone(), hub_url.clone(), auth, app.clone()).await?;

    let session = HubSession {
        hub_id: hub_id.clone(),
        hub_name: hub_name.clone(),
        hub_url: hub_url.clone(),
        hub_icon: hub_icon.clone(),
        client: ws.client,
        ws_tx: ws.cmd_tx,
        ws_task: ws.task,
        socket_parked: ws.parked,
    };

    // The account may have been switched while this hub was signing in.
    if crate::accounts::active_identity_id().is_ok_and(|now| now == account) {
        let profile = load_profile();
        let hub = session.api();
        if let Ok(me_resp) = hub
            .op_ok(|api| async move { api.get_me().send().await })
            .await
        {
            if let Ok(me) = me_resp.json::<serde_json::Value>() {
                let patch = match &profile.default_profile {
                    Some(default) => profile_on_join(default, &me),
                    None => {
                        if let Some(seed) = default_from_hub(&me) {
                            let _ = crate::local_store::save_profile_to_disk(
                                &crate::local_store::LocalProfile {
                                    default_profile: Some(seed),
                                    ..profile
                                },
                            );
                        }
                        serde_json::Map::new()
                    }
                };
                let body = crate::hub_api::typed_body::<wavvon_sdk::generated::types::UpdateMeBody>(
                    serde_json::Value::Object(patch.clone()),
                );
                if let (false, Ok(body)) = (patch.is_empty(), body) {
                    let _ = hub
                        .op(|api| {
                            let body = body.clone();
                            async move { api.update_me().body(body).send().await }
                        })
                        .await;
                }
            }
        }
    }

    if still_saved && !load_saved_hubs().iter().any(|h| h.hub_url == hub_url) {
        session.ws_task.abort();
        return Err("removed while signing in".to_string().into());
    }
    {
        let mut hubs = state.hubs.lock().unwrap();
        // The page connects again after a reload, and the hub counts sockets.
        if let Some(previous) = hubs.insert(hub_id.clone(), session) {
            previous.ws_task.abort();
        }
    }

    {
        let mut active = state.active_hub.lock().unwrap();
        if active.is_none() {
            *active = Some(hub_id.clone());
        }
    }

    // The device layer runs on a home hub: this one may be the first of them
    // this client reached. Nothing here picks a home hub (identity-control-ux.md §1).
    let layer_app = app.clone();
    tauri::async_runtime::spawn(async move {
        use tauri::Manager;
        let state = layer_app.state::<AppState>();
        crate::identity_layer::spawn_share_home_hubs(&layer_app);
        if let Err(e) = crate::identity_layer::start(&state, &layer_app).await {
            eprintln!("identity: the device layer did not start: {e}");
        }
    });

    let mut saved = load_saved_hubs();
    if !saved.iter().any(|h| h.hub_id == hub_id) {
        saved.push(SavedHub {
            hub_id: hub_id.clone(),
            hub_name: hub_name.clone(),
            hub_url: hub_url.clone(),
        });
        let _ = save_hubs_list(&saved);
    }

    let active = state.active_hub.lock().unwrap().clone();
    Ok(HubInfo {
        hub_id: hub_id.clone(),
        hub_name,
        hub_url,
        hub_icon,
        is_active: active.as_deref() == Some(hub_id.as_str()),
    })
}

/// The default profile of an account that has none on this device, taken from
/// a hub that knows the person: a linked device or a restored identity never
/// went through onboarding, and would enter the next hub as nobody. Badges are
/// hidden hub by hub, so that list is left behind.
fn default_from_hub(me: &serde_json::Value) -> Option<crate::local_store::DefaultProfileFields> {
    let mut card: crate::local_store::DefaultProfileFields =
        serde_json::from_value(me.clone()).ok()?;
    card.hidden_badges.clear();
    (!card.display_name.trim().is_empty()).then_some(card)
}

/// What the account's default profile says to a hub just entered: all of it
/// where the hub has no name for this person yet. A hub that has one keeps its
/// card as it is, also a picture removed there.
fn profile_on_join(
    default: &crate::local_store::DefaultProfileFields,
    me: &serde_json::Value,
) -> serde_json::Map<String, serde_json::Value> {
    let named = me
        .get("display_name")
        .and_then(|v| v.as_str())
        .is_some_and(|s| !s.is_empty());
    let mut patch = serde_json::Map::new();
    if named || default.display_name.trim().is_empty() {
        return patch;
    }
    let mut text = |key: &str, value: Option<&str>| {
        if let Some(v) = value.map(str::trim).filter(|v| !v.is_empty()) {
            patch.insert(key.to_string(), v.into());
        }
    };
    text("display_name", Some(&default.display_name));
    text("avatar", default.avatar.as_deref());
    text("bio", default.bio.as_deref());
    text("pronouns", default.pronouns.as_deref());
    text("status_message", default.status_message.as_deref());
    text("activities", default.activities.as_deref());
    text("accent_color", default.accent_color.as_deref());
    text("name_color", default.name_color.as_deref());
    text("cover", default.cover.as_deref());
    text("birthday", default.birthday.as_deref());
    patch.insert("show_hubs".into(), default.show_hubs.into());
    patch.insert(
        "favorite_hubs".into(),
        serde_json::json!(default.favorite_hubs),
    );
    patch
}

#[tauri::command]
pub(crate) async fn ping_hub(hub_id: String, state: State<'_, AppState>) -> Result<u64, String> {
    let hub_url = {
        let hubs = state.hubs.lock().unwrap();
        hubs.get(&hub_id).map(|s| s.hub_url.clone())
    }
    .ok_or("Hub not connected")?;

    let hub = crate::http::public(&hub_url, 1, std::time::Duration::from_secs(3))
        .map_err(|e| format!("Failed: {e}"))?;
    let start = std::time::Instant::now();
    hub.call(|api| async move { api.get_health().send().await })
        .await
        .map_err(|e| match e {
            wavvon_sdk::Error::Status { status, .. } => format!("HTTP {status}"),
            other => format!("Failed: {other}"),
        })?;
    Ok(start.elapsed().as_millis() as u64)
}

#[tauri::command]
pub(crate) fn list_hubs(state: State<'_, AppState>) -> Vec<HubInfo> {
    let hubs = state.hubs.lock().unwrap();
    let active = state.active_hub.lock().unwrap().clone();
    hubs.values()
        .map(|s| HubInfo {
            hub_id: s.hub_id.clone(),
            hub_name: s.hub_name.clone(),
            hub_url: s.hub_url.clone(),
            hub_icon: s.hub_icon.clone(),
            is_active: active.as_deref() == Some(s.hub_id.as_str()),
        })
        .collect()
}

#[tauri::command]
pub(crate) fn set_active_hub(hub_id: String, state: State<'_, AppState>) -> Result<(), String> {
    let hubs = state.hubs.lock().unwrap();
    if !hubs.contains_key(&hub_id) {
        return Err("Hub not connected".to_string());
    }
    drop(hubs);
    *state.active_hub.lock().unwrap() = Some(hub_id.clone());
    save_active_hub_id(Some(&hub_id));
    Ok(())
}

/// Ask the hub to delete this identity's membership, then forget it locally.
///
/// Distinct from `remove_hub`, which only forgets: this one is not reversible
/// and the hub drops the profile and the roles. Gated at the call site on the
/// `hub.leave` capability — a hub without it answers 404, and offering the
/// action there would leave someone believing they left.
///
/// Ordering matters on failure: the hub goes first, so a refusal (the owner
/// gets 409) leaves this client untouched rather than half-left.
#[tauri::command]
pub(crate) async fn leave_hub(hub_id: String, state: State<'_, AppState>) -> Result<(), String> {
    let hub = {
        let hubs = state.hubs.lock().unwrap();
        hubs.get(&hub_id).ok_or("Hub not connected")?.api()
    };
    hub.op_ok(|api| async move { api.delete_me().send().await })
        .await?;
    remove_hub(hub_id, state)
}

#[tauri::command]
pub(crate) fn remove_hub(hub_id: String, state: State<'_, AppState>) -> Result<(), String> {
    if let Some(session) = state.hubs.lock().unwrap().remove(&hub_id) {
        session.ws_task.abort();
    }
    {
        let mut active = state.active_hub.lock().unwrap();
        if active.as_deref() == Some(hub_id.as_str()) {
            *active = None;
            save_active_hub_id(None);
        }
    }
    let mut saved = load_saved_hubs();
    if let Some(hub) = saved.iter().find(|h| h.hub_id == hub_id) {
        crate::certs::forget_cert_copy(&hub.hub_url);
    }
    saved.retain(|h| h.hub_id != hub_id);
    let _ = save_hubs_list(&saved);
    Ok(())
}

/// A saved hub that could not be reconnected at startup. It stays saved; the
/// app says so instead of the hub vanishing from the sidebar -- and, when it
/// was the only one, instead of the welcome screen coming back as if there
/// were no hubs at all.
#[derive(serde::Serialize)]
pub(crate) struct UnreachableHub {
    hub_id: String,
    hub_name: String,
    hub_url: String,
    error: String,
    /// It answered, and `error` is why it will not let this person in.
    refused: bool,
}

impl UnreachableHub {
    pub(crate) fn of(hub: &SavedHub, error: String) -> Self {
        UnreachableHub {
            hub_id: hub.hub_id.clone(),
            hub_name: hub.hub_name.clone(),
            hub_url: hub.hub_url.clone(),
            error,
            refused: false,
        }
    }
}

/// A saved hub that came back under an unendorsed key: forgotten, and for the
/// member to join as a new hub if they want to.
#[derive(serde::Serialize)]
pub(crate) struct ReinstalledHub {
    hub_name: String,
    hub_url: String,
}

#[derive(serde::Serialize)]
pub(crate) struct AutoConnectResult {
    hubs: Vec<HubInfo>,
    unreachable: Vec<UnreachableHub>,
    reinstalled: Vec<ReinstalledHub>,
}

/// The home hubs of an identity that just arrived on this device, by recovery
/// or by linking, become its saved hubs: it signs in to them like to any hub it
/// had joined. One that does not answer is kept when its key is known.
pub(crate) async fn keep_home_hubs(
    account_id: &str,
    hubs: Vec<(String, Option<String>)>,
) -> Result<(), String> {
    let path =
        crate::accounts::registered_account_dir(account_id)?.join(crate::accounts::SAVED_HUBS_FILE);
    let mut saved: Vec<SavedHub> = std::fs::read_to_string(&path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    for (url, key) in hubs {
        let hub_url = url.trim().trim_end_matches('/').to_string();
        let info = crate::http::info(&hub_url, 1, std::time::Duration::from_secs(8))
            .await
            .ok()
            .and_then(|v| serde_json::from_value::<InfoResponse>(v).ok());
        let (hub_id, hub_name) = match (info, key) {
            (Some(i), _) => (i.public_key, i.name),
            (None, Some(key)) => (key, hub_url.clone()),
            (None, None) => continue,
        };
        if saved.iter().all(|h| h.hub_id != hub_id) {
            saved.push(SavedHub {
                hub_id,
                hub_name,
                hub_url,
            });
        }
    }
    let json = serde_json::to_string_pretty(&saved).map_err(|e| e.to_string())?;
    std::fs::write(&path, json).map_err(|e| format!("Write failed: {e}"))
}

/// Signs in to a hub another device of this person already joined.
pub(crate) async fn connect_saved_hub(
    hub: &SavedHub,
    state: &State<'_, AppState>,
    app: &AppHandle,
) -> Result<(), String> {
    match connect_hub(
        hub.hub_url.clone(),
        None,
        None,
        Some(&hub.hub_id),
        false,
        state,
        app,
    )
    .await
    {
        Ok(_) => Ok(()),
        Err(LoginError::Refused(error) | LoginError::Failed(error)) => Err(error),
        // The next start offers it again as the new hub it is.
        Err(LoginError::HubIdentityChanged) => Err("the hub was reinstalled".to_string()),
    }
}

/// Signs in to each of `saved` and files what came of it.
enum Restored {
    In,
    Away(UnreachableHub),
    Reinstalled(ReinstalledHub),
}

/// How long the start waits for every hub: once one of them is in, and while
/// none is.
const PATIENCE_WITH_ONE: std::time::Duration = std::time::Duration::from_secs(3);
const PATIENCE_WITH_NONE: std::time::Duration = std::time::Duration::from_secs(6);

/// Tries every saved hub at once: one that never answers must not keep the
/// others off screen. After a while whoever is in shows, and the rest are given
/// as away while their attempt goes on. Without `hurry` it waits for them all.
async fn restore_hubs(
    saved: &[SavedHub],
    hurry: bool,
    app: &AppHandle,
) -> (Vec<UnreachableHub>, Vec<ReinstalledHub>) {
    use futures_util::stream::{FuturesUnordered, StreamExt};
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
    let (tries, tries_app) = (saved.to_vec(), app.clone());
    // One task, so two hubs never write the saved list at the same moment.
    tauri::async_runtime::spawn(async move {
        use tauri::Manager;
        let state = tries_app.state::<AppState>();
        let mut running: FuturesUnordered<_> = tries
            .iter()
            .enumerate()
            .map(|(i, hub)| {
                let (state, app) = (&state, &tries_app);
                async move { (i, restore_hub(hub, state, app).await) }
            })
            .collect();
        while let Some(done) = running.next().await {
            let _ = tx.send(done);
        }
    });

    let mut found: Vec<Option<Restored>> = saved.iter().map(|_| None).collect();
    let start = tokio::time::Instant::now();
    loop {
        let until = if found.iter().any(|r| matches!(r, Some(Restored::In))) {
            PATIENCE_WITH_ONE
        } else {
            PATIENCE_WITH_NONE
        };
        tokio::select! {
            done = rx.recv() => match done {
                Some((i, restored)) => found[i] = Some(restored),
                None => break,
            },
            () = tokio::time::sleep_until(start + until), if hurry => break,
        }
    }
    let mut unreachable = Vec::new();
    let mut reinstalled = Vec::new();
    for (hub, restored) in saved.iter().zip(found) {
        match restored {
            Some(Restored::In) => {}
            Some(Restored::Away(away)) => unreachable.push(away),
            Some(Restored::Reinstalled(hub)) => reinstalled.push(hub),
            None => unreachable.push(UnreachableHub::of(hub, "no answer yet".to_string())),
        }
    }
    (unreachable, reinstalled)
}

async fn restore_hub(hub: &SavedHub, state: &State<'_, AppState>, app: &AppHandle) -> Restored {
    // A saved hub now presenting a key its old one never endorsed was
    // reinstalled: a new hub at a familiar address. Signing in would seat
    // us there as a stranger and file it under the old hub's name, so the
    // SDK refuses and it is forgotten instead, offered to the member as a
    // new hub. Any other failure (a 429 included) keeps the hub saved.
    let (error, refused) = match connect_hub(
        hub.hub_url.clone(),
        None,
        None,
        Some(&hub.hub_id),
        true,
        state,
        app,
    )
    .await
    {
        Ok(_) => return Restored::In,
        Err(LoginError::HubIdentityChanged) => {
            let _ = remove_hub(hub.hub_id.clone(), state.clone());
            return Restored::Reinstalled(ReinstalledHub {
                hub_name: hub.hub_name.clone(),
                hub_url: hub.hub_url.clone(),
            });
        }
        Err(LoginError::Refused(error)) => (error, true),
        Err(LoginError::Failed(error)) => (error, false),
    };
    // A hub that no longer lets us in still answers the public read,
    // without what it revoked, so the copy stops claiming it
    // (Wavvon-clients#565). add_hub refreshed it on success.
    if let (Ok(creds), Ok(path)) = (
        crate::auth_creds::load_active_credentials(),
        crate::certs::cert_copy_path(),
    ) {
        tauri::async_runtime::spawn(crate::certs::refresh_cert_copy(
            hub.hub_url.clone(),
            creds.cert_subject(),
            path,
        ));
    }
    Restored::Away(UnreachableHub {
        refused,
        ..UnreachableHub::of(hub, error)
    })
}

/// Asks one saved hub again: it did not answer, or refused, when the app started.
#[tauri::command]
pub(crate) async fn retry_saved_hub(
    hub_id: String,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<AutoConnectResult, String> {
    let connected = state.hubs.lock().unwrap().contains_key(&hub_id);
    let saved: Vec<SavedHub> = load_saved_hubs()
        .into_iter()
        .filter(|h| h.hub_id == hub_id && !connected)
        .collect();
    let (unreachable, reinstalled) = restore_hubs(&saved, false, &app).await;
    Ok(AutoConnectResult {
        hubs: list_hubs(state),
        unreachable,
        reinstalled,
    })
}

#[tauri::command]
pub(crate) async fn auto_connect_saved(
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<AutoConnectResult, String> {
    let saved = load_saved_hubs();
    let (unreachable, reinstalled) = restore_hubs(&saved, true, &app).await;

    // Not whichever answered first.
    let opened = {
        let hubs = state.hubs.lock().unwrap();
        load_active_hub_id()
            .into_iter()
            .chain(saved.into_iter().map(|h| h.hub_id))
            .find(|id| hubs.contains_key(id))
    };
    if opened.is_some() {
        *state.active_hub.lock().unwrap() = opened;
    }

    Ok(AutoConnectResult {
        hubs: list_hubs(state),
        unreachable,
        reinstalled,
    })
}

#[tauri::command]
pub(crate) async fn reconnect_hub(
    hub_id: String,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<(), String> {
    crate::ws::reauth_session(&state, &app, &hub_id).await?;
    Ok(())
}

/// Something answers at the address, but it is no hub. The frontend words it.
const NOT_A_HUB: &str = "not_a_hub";

fn not_a_hub(e: &wavvon_sdk::Error) -> bool {
    matches!(e, wavvon_sdk::Error::Decode(_)) || crate::http::refused_status(e) == Some(404)
}

#[tauri::command]
pub(crate) async fn preview_hub_info(url: String) -> Result<serde_json::Value, String> {
    let base = url.trim().trim_end_matches('/');
    if base.is_empty() {
        return Err("Empty URL".to_string());
    }
    crate::http::info(base, 1, std::time::Duration::from_secs(8))
        .await
        .map_err(|e| match e {
            e if not_a_hub(&e) => NOT_A_HUB.to_string(),
            e => match crate::http::refused_status(&e) {
                Some(status) => format!("Hub returned {}", crate::http::status_line(status)),
                None => crate::http::unreachable_text(&e),
            },
        })
}

/// Opens the socket of a session the hub refused one (`WsTask::parked`), once
/// the frontend has seen it leave the lobby or get approved. Does nothing for
/// a session that has its socket, so it can be called on every load.
#[tauri::command]
pub(crate) async fn open_parked_socket(
    hub_id: String,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<(), String> {
    let parked = {
        let hubs = state.hubs.lock().unwrap();
        hubs.get(&hub_id).is_some_and(|s| s.socket_parked)
    };
    if parked {
        crate::ws::reauth_session(&state, &app, &hub_id).await?;
    }
    Ok(())
}

/// The base URL of a connected hub, or of a visited one. Never the session
/// token: the webview's own sockets take a URL from `get_hub_socket_url`.
#[tauri::command]
pub(crate) async fn get_hub_url(
    hub_id: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    Ok(crate::state::link(&state, &hub_id)?.0)
}

/// The socket URL the SDK would open for this hub's session: a single-use
/// ticket where the hub offers one (an error if that request fails, never a
/// fallback to the token), else the token. The webview's second
/// socket (streams, screen share) connects with it; ask again per connection.
#[tauri::command]
pub(crate) async fn get_hub_socket_url(
    hub_id: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let (_, client, _) = crate::state::link(&state, &hub_id)?;
    client.socket_url().await.map_err(|e| e.to_string())
}

/// What the connection chip shows: latency to the active hub with its
/// spread, inbound voice loss as this client measured it, and outbound loss
/// as the relay measured it.
///
/// Polled rather than pushed, like web's: all three sources already keep
/// rolling state, so a subscription would mean re-rendering on every pong and
/// every audio frame to move a number that changes on a human timescale.
///
/// Every field is nullable and a null means "no number", never zero. Latency
/// is null before the first pong; inbound loss is null when we are not in
/// voice or are hearing nobody; outbound loss is null on a hub that does not
/// measure it. A reassuring 0.0% on a hub measuring nothing is exactly the
/// fabricated number this readout exists to avoid.
#[derive(serde::Serialize)]
pub(crate) struct ConnectionStats {
    pub rtt_ms: Option<u32>,
    pub jitter_ms: Option<f32>,
    pub samples: usize,
    pub inbound_loss_percent: Option<f32>,
    pub outbound_loss_percent: Option<f32>,
}

#[tauri::command]
pub(crate) async fn connection_stats(
    state: State<'_, AppState>,
) -> Result<ConnectionStats, String> {
    let active_id = state.active_hub.lock().unwrap().clone();
    let (rtt_ms, jitter_ms, samples, outbound_loss_percent) = match active_id {
        Some(id) => {
            let stats = state.conn_stats.lock().unwrap();
            match stats.get(&id) {
                Some(entry) => {
                    let rtt = entry.rtt.as_ref();
                    (
                        rtt.and_then(|r| r.rtt_ms).map(|ms| ms.round() as u32),
                        rtt.and_then(|r| r.jitter_ms).map(|ms| ms as f32),
                        rtt.map_or(0, |r| r.samples),
                        entry.outbound_loss_pct,
                    )
                }
                None => (None, None, 0, None),
            }
        }
        None => (None, None, 0, None),
    };

    // The worst sender rather than the average: one badly-reaching
    // participant is the thing you want to see, and averaging it against
    // three clean streams hides it.
    // The Arc comes out from under the lock before anything is awaited: a
    // std MutexGuard held across an await makes the whole command future
    // non-Send, and Tauri will not take it.
    let loss_handle = state
        .voice
        .lock()
        .unwrap()
        .as_ref()
        .map(|session| session.inbound_loss.clone());
    let inbound_loss_percent = match loss_handle {
        Some(handle) => {
            let losses = handle.read().await;
            losses
                .values()
                .filter_map(|t| t.percent())
                .fold(None::<f32>, |worst, pct| {
                    Some(worst.map_or(pct, |w: f32| w.max(pct)))
                })
        }
        None => None,
    };

    Ok(ConnectionStats {
        rtt_ms,
        jitter_ms,
        samples,
        inbound_loss_percent,
        outbound_loss_percent,
    })
}

#[cfg(test)]
mod tests {
    use super::{default_from_hub, profile_on_join};
    use crate::local_store::DefaultProfileFields;
    use serde_json::json;

    fn default_profile() -> DefaultProfileFields {
        serde_json::from_value(json!({
            "display_name": "Dana", "avatar": "data:a", "bio": "hello", "pronouns": "they/them",
            "status_message": "here", "activities": "chess", "accent_color": "#112233",
            "name_color": "#445566", "cover": "data:c", "birthday": "03-14", "show_hubs": true,
            "favorite_hubs": [{ "url": "https://a", "name": "A" }],
        }))
        .unwrap()
    }

    #[test]
    fn a_hub_just_entered_gets_the_whole_profile() {
        let patch = profile_on_join(&default_profile(), &json!({ "display_name": null }));
        for key in [
            "display_name",
            "avatar",
            "bio",
            "pronouns",
            "status_message",
            "activities",
            "accent_color",
            "name_color",
            "cover",
            "birthday",
            "show_hubs",
            "favorite_hubs",
        ] {
            assert!(patch.contains_key(key), "{key} is missing");
        }
        assert!(
            crate::hub_api::typed_body::<wavvon_sdk::generated::types::UpdateMeBody>(
                serde_json::Value::Object(patch)
            )
            .is_ok()
        );
    }

    #[test]
    fn a_hub_that_knows_this_person_keeps_its_own_card() {
        let me = json!({ "display_name": "Dana on A", "avatar": null, "bio": null });
        assert!(profile_on_join(&default_profile(), &me).is_empty());
    }

    #[test]
    fn a_device_without_a_default_takes_it_from_a_hub_that_knows_the_person() {
        let me = json!({
            "public_key": "p", "display_name": "Dana", "bio": "hello", "avatar": null,
            "hidden_badges": ["b1"], "show_hubs": true, "roles": [],
            "favorite_hubs": [{ "url": "https://a", "name": "A" }],
        });
        let card = default_from_hub(&me).expect("a named card");
        assert_eq!(card.display_name, "Dana");
        assert_eq!(card.bio.as_deref(), Some("hello"));
        assert_eq!(card.favorite_hubs.len(), 1);
        assert!(card.hidden_badges.is_empty());
        assert!(default_from_hub(&json!({ "display_name": null })).is_none());
        assert!(default_from_hub(&json!({ "bio": "no name yet" })).is_none());
    }
}
