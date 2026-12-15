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
    let creds = crate::auth_creds::load_active_credentials()?;

    let client = state.http_client.clone();

    let info: InfoResponse = client
        .get(format!("{hub_url}/info"))
        .send()
        .await
        .map_err(|e| format!("Failed to reach hub: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Invalid info response: {e}"))?;

    let hub_id = info.public_key.clone();
    let hub_name = info.name.clone();
    let hub_icon = info.icon.clone();
    let auth_url = farm_auth_url(info.farm_url.as_deref(), &hub_url);

    let auth = creds
        .authenticate(
            &auth_url,
            &client,
            invite_code.as_deref(),
            challenge_token.as_deref(),
            None,
        )
        .await?;
    // Off the sign-in path: the copy the next sign-in presents from.
    if let Ok(path) = crate::certs::cert_copy_path() {
        tauri::async_runtime::spawn(crate::certs::refresh_cert_copy(
            client.clone(),
            hub_url.clone(),
            creds.cert_subject(),
            path,
        ));
    }
    let token = auth.token;

    if auth_url != hub_url {
        admit_farm_token(&client, &hub_url, &token, invite_code.as_deref()).await?;
    }

    // Auth just told this hub which master we are (the cert rides on
    // /auth/verify), so the list is now findable — publish it if the identity
    // has none. Order matters: a designation stored under a master no hub can
    // resolve is a list nobody looks up.
    crate::home_hub::ensure_designation(&hub_url, &client).await;

    let profile = load_profile();
    if let Some(default_profile) = profile.default_profile.clone() {
        if let Ok(me_resp) = client
            .get(format!("{hub_url}/me"))
            .bearer_auth(&token)
            .send()
            .await
        {
            if let Ok(me) = me_resp.json::<serde_json::Value>().await {
                let mut patch = serde_json::Map::new();
                let has_name = me
                    .get("display_name")
                    .and_then(|v| v.as_str())
                    .map(|s| !s.is_empty())
                    .unwrap_or(false);
                if !has_name && !default_profile.display_name.trim().is_empty() {
                    patch.insert(
                        "display_name".to_string(),
                        serde_json::Value::String(default_profile.display_name.clone()),
                    );
                }
                let has_avatar = me
                    .get("avatar")
                    .and_then(|v| v.as_str())
                    .map(|s| !s.is_empty())
                    .unwrap_or(false);
                if !has_avatar {
                    if let Some(a) = default_profile.avatar.as_deref() {
                        if !a.is_empty() {
                            patch.insert(
                                "avatar".to_string(),
                                serde_json::Value::String(a.to_string()),
                            );
                        }
                    }
                }
                if !patch.is_empty() {
                    let _ = client
                        .patch(format!("{hub_url}/me"))
                        .bearer_auth(&token)
                        .json(&serde_json::Value::Object(patch))
                        .send()
                        .await;
                }
            }
        }
    }

    let (cmd_tx, ws_task) =
        spawn_ws_task(hub_id.clone(), hub_url.clone(), token.clone(), app.clone()).await?;

    let session = HubSession {
        hub_id: hub_id.clone(),
        hub_name: hub_name.clone(),
        hub_url: hub_url.clone(),
        hub_icon: hub_icon.clone(),
        token,
        canonical_pubkey: auth.canonical_pubkey,
        ws_tx: cmd_tx,
        ws_task,
    };

    {
        let mut hubs = state.hubs.lock().unwrap();
        hubs.insert(hub_id.clone(), session);
    }

    {
        let mut active = state.active_hub.lock().unwrap();
        if active.is_none() {
            *active = Some(hub_id.clone());
        }
    }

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

#[tauri::command]
pub(crate) async fn ping_hub(hub_id: String, state: State<'_, AppState>) -> Result<u64, String> {
    let hub_url = {
        let hubs = state.hubs.lock().unwrap();
        hubs.get(&hub_id).map(|s| s.hub_url.clone())
    }
    .ok_or("Hub not connected")?;

    let client = state.http_client.clone();
    let start = std::time::Instant::now();
    let resp = client
        .get(format!("{hub_url}/health"))
        .timeout(std::time::Duration::from_secs(3))
        .send()
        .await
        .map_err(|e| format!("Failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status()));
    }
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
    let (hub_url, token) = {
        let hubs = state.hubs.lock().unwrap();
        let s = hubs.get(&hub_id).ok_or("Hub not connected")?;
        (s.hub_url.clone(), s.token.clone())
    };
    crate::http::send_ok(
        state
            .http_client
            .delete(format!("{hub_url}/me"))
            .bearer_auth(&token),
    )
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
    hub_name: String,
    hub_url: String,
    error: String,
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

/// Where to sign in for a hub whose /info names a `farm_url`: the farm only
/// when it shares the hub's origin, as a farm hosting the hub does
/// (`<farm>/hub/<slug>`). Any other address is one a hostile hub chose, and a
/// token from there would work on every hub of that farm (Wavvon-server#294).
pub(crate) fn farm_auth_url(farm_url: Option<&str>, hub_url: &str) -> String {
    let origin = |u: &str| {
        let (scheme, rest) = u.split_once("://")?;
        let host = rest.split(['/', '?', '#']).next()?;
        Some(format!(
            "{}://{}",
            scheme.to_ascii_lowercase(),
            host.to_ascii_lowercase()
        ))
    };
    match farm_url {
        Some(f) if origin(f).is_some() && origin(f) == origin(hub_url) => f.to_string(),
        _ => hub_url.to_string(),
    }
}

#[tauri::command]
pub(crate) async fn auto_connect_saved(
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<AutoConnectResult, String> {
    let saved = load_saved_hubs();
    let mut unreachable = Vec::new();
    let mut reinstalled = Vec::new();
    for hub in &saved {
        // A saved hub now presenting a key its old one never endorsed was
        // reinstalled: a new hub at a familiar address. Signing in would seat
        // us there as a stranger and file it under the old hub's name, so it
        // is forgotten instead and offered to the member as a new hub.
        if let Ok(info) = preview_hub_info(hub.hub_url.clone()).await {
            let endorsed = info
                .rotation
                .as_ref()
                .is_some_and(|r| r.endorses(&hub.hub_id, &info.public_key));
            if info.public_key != hub.hub_id && !endorsed {
                let _ = remove_hub(hub.hub_id.clone(), state.clone());
                reinstalled.push(ReinstalledHub {
                    hub_name: hub.hub_name.clone(),
                    hub_url: hub.hub_url.clone(),
                });
                continue;
            }
        }
        if let Err(error) =
            add_hub(hub.hub_url.clone(), None, None, state.clone(), app.clone()).await
        {
            // A hub that no longer lets us in still answers the public read,
            // without what it revoked, so the copy stops claiming it
            // (Wavvon-clients#565). add_hub refreshed it on success.
            if let (Ok(creds), Ok(path)) = (
                crate::auth_creds::load_active_credentials(),
                crate::certs::cert_copy_path(),
            ) {
                tauri::async_runtime::spawn(crate::certs::refresh_cert_copy(
                    state.http_client.clone(),
                    hub.hub_url.clone(),
                    creds.cert_subject(),
                    path,
                ));
            }
            unreachable.push(UnreachableHub {
                hub_name: hub.hub_name.clone(),
                hub_url: hub.hub_url.clone(),
                error,
            });
        }
    }

    if let Some(persisted) = load_active_hub_id() {
        let hubs = state.hubs.lock().unwrap();
        if hubs.contains_key(&persisted) {
            drop(hubs);
            *state.active_hub.lock().unwrap() = Some(persisted);
        }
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

#[tauri::command]
pub(crate) async fn preview_hub_info(url: String) -> Result<InfoResponse, String> {
    let base = url.trim().trim_end_matches('/');
    if base.is_empty() {
        return Err("Empty URL".to_string());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .build()
        .map_err(|e| format!("client: {e}"))?;
    let resp = client
        .get(format!("{base}/info"))
        .send()
        .await
        .map_err(|e| format!("Cannot reach hub: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Hub returned {}", resp.status()));
    }
    resp.json().await.map_err(|e| format!("Invalid /info: {e}"))
}

#[tauri::command]
pub(crate) async fn get_hub_ws_info(
    hub_id: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hubs = state.hubs.lock().unwrap();
    let s = hubs.get(&hub_id).ok_or("Hub not connected")?;
    Ok(serde_json::json!({
        "hub_id": s.hub_id,
        "hub_name": s.hub_name,
        "hub_url": s.hub_url,
        "hub_icon": s.hub_icon,
        "token": s.token,
    }))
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
                    let (rtt, jitter, n) = entry.rtt();
                    (rtt, jitter, n, entry.outbound_loss_pct)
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

// A farm token carries no invite, and an invite-only hub refuses a non-member
// holding one. Probe first: /join/{code} spends an invite use even for a
// member. Other probe failures are left for the first real request to report.
async fn admit_farm_token(
    client: &reqwest::Client,
    hub_url: &str,
    token: &str,
    invite_code: Option<&str>,
) -> Result<(), String> {
    let Ok(probe) = client
        .get(format!("{hub_url}/me"))
        .bearer_auth(token)
        .send()
        .await
    else {
        return Ok(());
    };
    if probe.status() != reqwest::StatusCode::FORBIDDEN {
        return Ok(());
    }
    let body = probe.text().await.unwrap_or_default();
    if !body.contains("requires an invite code") {
        return Ok(());
    }
    let Some(code) = invite_code else {
        return Err(body);
    };
    let mut join = reqwest::Url::parse(hub_url).map_err(|e| format!("hub url: {e}"))?;
    join.path_segments_mut()
        .map_err(|_| "hub url cannot take a path".to_string())?
        .pop_if_empty()
        .extend(["join", code]);
    let resp = client
        .post(join)
        .bearer_auth(token)
        .send()
        .await
        .map_err(|e| format!("join: {e}"))?;
    if resp.status().is_success() {
        return Ok(());
    }
    Err(resp.text().await.unwrap_or_default())
}

#[cfg(test)]
mod farm_auth_url_tests {
    use super::farm_auth_url;

    #[test]
    fn only_a_farm_on_the_hubs_origin_is_followed() {
        assert_eq!(
            farm_auth_url(Some("https://farm.example"), "https://farm.example/hub/x"),
            "https://farm.example"
        );
        assert_eq!(
            farm_auth_url(Some("https://evil.example"), "https://hub.example"),
            "https://hub.example"
        );
        assert_eq!(
            farm_auth_url(None, "https://hub.example"),
            "https://hub.example"
        );
    }
}
