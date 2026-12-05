use crate::state::AppState;
use tauri::State;

#[tauri::command]
pub(crate) async fn get_cert_settings(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let token = crate::state::session_for_url(&state, &hub_url)?;
    let res = state
        .http_client
        .get(format!(
            "{}/admin/settings/certs",
            hub_url.trim_end_matches('/')
        ))
        .bearer_auth(&token)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status()));
    }
    res.json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn get_audit_log(
    hub_url: String,
    cursor: Option<i64>,
    limit: Option<i64>,
    event_type: Option<String>,
    actor: Option<String>,
    staff_only: Option<bool>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let token = crate::state::session_for_url(&state, &hub_url)?;
    let mut query = format!("limit={}", limit.unwrap_or(50));
    if let Some(c) = cursor {
        query.push_str(&format!("&cursor={c}"));
    }
    // Both are hex keys or dotted event names, so they need no escaping.
    if let Some(e) = event_type {
        query.push_str(&format!("&event_type={e}"));
    }
    if let Some(a) = actor {
        query.push_str(&format!("&actor={a}"));
    }
    if staff_only == Some(true) {
        query.push_str("&staff_only=true");
    }
    let res = state
        .http_client
        .get(format!(
            "{}/admin/audit-log?{query}",
            hub_url.trim_end_matches('/')
        ))
        .bearer_auth(&token)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status()));
    }
    res.json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn list_issued_certs(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<Vec<serde_json::Value>, String> {
    let token = crate::state::session_for_url(&state, &hub_url)?;
    let rows: Vec<serde_json::Value> = crate::paging::walk_pages(
        &state.http_client,
        &token,
        &format!("{}/admin/certs", hub_url.trim_end_matches('/')),
        &[],
        |r: &serde_json::Value| r["id"].as_str().map(str::to_string),
        "list_issued_certs",
    )
    .await?;
    Ok(rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r["id"],
                "subject_pubkey": r["subject_pubkey"],
                "subject_display": serde_json::Value::Null,
                "issued_at": r["issued_at"],
                "expires_at": r["expires_at"],
                "standing": r["standing"],
                "revoked_at": r["revoked_at"],
                "payload": r["payload"],
            })
        })
        .collect())
}

#[tauri::command]
pub(crate) async fn save_cert_settings(
    hub_url: String,
    settings: serde_json::Value,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let token = crate::state::session_for_url(&state, &hub_url)?;
    // The settings go through whole, as the web client sends them: picking
    // fields one by one is how the issuer URLs were dropped here unseen.
    let body = settings;
    let res = state
        .http_client
        .patch(format!(
            "{}/admin/settings/certs",
            hub_url.trim_end_matches('/')
        ))
        .bearer_auth(&token)
        .json(&body)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status()));
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn issue_cert(
    hub_url: String,
    subject_pubkey: String,
    cert_type: Option<String>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let token = crate::state::session_for_url(&state, &hub_url)?;
    let mut req = state
        .http_client
        .post(format!(
            "{}/admin/certs/{}",
            hub_url.trim_end_matches('/'),
            subject_pubkey
        ))
        .bearer_auth(&token);
    if let Some(t) = cert_type {
        req = req.json(&serde_json::json!({ "cert_type": t }));
    }
    let res = req.send().await.map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status()));
    }
    let cert: serde_json::Value = res.json().await.map_err(|e| e.to_string())?;
    let p = &cert["payload"];
    Ok(serde_json::json!({
        "id": p["subject_pubkey"],
        "subject_pubkey": p["subject_pubkey"],
        "subject_display": serde_json::Value::Null,
        "issued_at": p["issued_at"],
        "expires_at": p["expires_at"],
        "standing": p["standing"],
    }))
}

#[tauri::command]
pub(crate) async fn revoke_cert(
    hub_url: String,
    subject_pubkey: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let token = crate::state::session_for_url(&state, &hub_url)?;
    let res = state
        .http_client
        .delete(format!(
            "{}/admin/certs/{}",
            hub_url.trim_end_matches('/'),
            subject_pubkey
        ))
        .bearer_auth(&token)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status()));
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn grant_user_badge(
    hub_url: String,
    subject_pubkey: String,
    label: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let token = crate::state::session_for_url(&state, &hub_url)?;
    let res = state
        .http_client
        .post(format!(
            "{}/admin/certs/{}/badge",
            hub_url.trim_end_matches('/'),
            subject_pubkey
        ))
        .bearer_auth(&token)
        .json(&serde_json::json!({ "label": label }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status()));
    }
    Ok(())
}

/// The member's own certificates, read from every saved hub by the subject
/// sign-in presents. The read is public, so a hub that removed them answers
/// too, without what it revoked. Each answer updates the local copy, so
/// opening the list is how a member refreshes it. Mirrors the web
/// `listMyCertifications`.
#[tauri::command]
pub(crate) async fn fetch_my_certs(
    state: State<'_, AppState>,
) -> Result<Vec<serde_json::Value>, String> {
    let subject = crate::auth_creds::load_active_credentials()?.cert_subject();
    let path = cert_copy_path()?;
    let hubs: Vec<String> = crate::local_store::load_saved_hubs()
        .into_iter()
        .map(|h| h.hub_url.trim_end_matches('/').to_string())
        .collect();
    futures_util::future::join_all(hubs.iter().map(|hub| {
        refresh_cert_copy(
            state.http_client.clone(),
            hub.clone(),
            subject.clone(),
            path.clone(),
        )
    }))
    .await;
    let copy = load_cert_copy(&path);
    let mut out: Vec<serde_json::Value> = Vec::new();
    for cert in hubs.iter().filter_map(|h| copy.get(h)).flatten() {
        if !out.iter().any(|c| c["signature"] == cert["signature"]) {
            out.push(cert.clone());
        }
    }
    Ok(out)
}

/// A hub's certificate catalogue; public, so any hub's URL works.
#[tauri::command]
pub(crate) async fn list_cert_types(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let res = state
        .http_client
        .get(format!("{}/certs/types", hub_url.trim_end_matches('/')))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status()));
    }
    res.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn create_cert_type(
    hub_url: String,
    name: String,
    description: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let token = crate::state::session_for_url(&state, &hub_url)?;
    let res = state
        .http_client
        .post(format!(
            "{}/admin/cert-types",
            hub_url.trim_end_matches('/')
        ))
        .bearer_auth(&token)
        .json(&serde_json::json!({ "name": name, "description": description }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status()));
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn delete_cert_type(
    hub_url: String,
    id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let token = crate::state::session_for_url(&state, &hub_url)?;
    let res = state
        .http_client
        .delete(format!(
            "{}/admin/cert-types/{id}",
            hub_url.trim_end_matches('/')
        ))
        .bearer_auth(&token)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status()));
    }
    Ok(())
}

async fn badge_request(
    state: &AppState,
    hub_url: &str,
    method: reqwest::Method,
    path: &str,
    body: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let token = crate::state::session_for_url(state, hub_url)?;
    let mut req = state
        .http_client
        .request(method, format!("{}{}", hub_url.trim_end_matches('/'), path))
        .bearer_auth(&token);
    if let Some(b) = body {
        req = req.json(&b);
    }
    let res = req.send().await.map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status()));
    }
    let text = res.text().await.map_err(|e| e.to_string())?;
    if text.is_empty() {
        return Ok(serde_json::Value::Null);
    }
    serde_json::from_str(&text).map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn list_badge_defs(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    badge_request(&state, &hub_url, reqwest::Method::GET, "/badges/defs", None).await
}

#[tauri::command]
pub(crate) async fn preview_badge_def(
    hub_url: String,
    request: serde_json::Value,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    badge_request(
        &state,
        &hub_url,
        reqwest::Method::POST,
        "/admin/badge-defs/preview",
        Some(request),
    )
    .await
}

#[tauri::command]
pub(crate) async fn create_badge_def(
    hub_url: String,
    request: serde_json::Value,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    badge_request(
        &state,
        &hub_url,
        reqwest::Method::POST,
        "/admin/badge-defs",
        Some(request),
    )
    .await
}

#[tauri::command]
pub(crate) async fn set_badge_def_hidden(
    hub_url: String,
    id: String,
    hidden: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    badge_request(
        &state,
        &hub_url,
        reqwest::Method::PATCH,
        &format!("/admin/badge-defs/{id}"),
        Some(serde_json::json!({ "hidden": hidden })),
    )
    .await
    .map(|_| ())
}

#[tauri::command]
pub(crate) async fn delete_badge_def(
    hub_url: String,
    id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    badge_request(
        &state,
        &hub_url,
        reqwest::Method::DELETE,
        &format!("/admin/badge-defs/{id}"),
        None,
    )
    .await
    .map(|_| ())
}

#[tauri::command]
pub(crate) async fn list_badge_awards(
    hub_url: String,
    id: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    badge_request(
        &state,
        &hub_url,
        reqwest::Method::GET,
        &format!("/admin/badge-defs/{id}/awards"),
        None,
    )
    .await
}

#[tauri::command]
pub(crate) async fn grant_badge_def(
    hub_url: String,
    id: String,
    subjects: Vec<String>,
    level: Option<i64>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    badge_request(
        &state,
        &hub_url,
        reqwest::Method::POST,
        &format!("/admin/badge-defs/{id}/grant"),
        Some(serde_json::json!({ "subjects": subjects, "level": level })),
    )
    .await
    .map(|_| ())
}

#[tauri::command]
pub(crate) async fn revoke_badge_award(
    hub_url: String,
    id: String,
    pubkey: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    badge_request(
        &state,
        &hub_url,
        reqwest::Method::DELETE,
        &format!("/admin/badge-defs/{id}/awards/{pubkey}"),
        None,
    )
    .await
    .map(|_| ())
}

// The certificates this account holds, kept on the device: one list per hub
// they were read from. Signing in presents from here and asks no one, so a
// saved hub that is down never holds up sign-in (Wavvon-clients#547). A stale
// copy is safe: the hub asks the issuer itself before it admits anyone.
type CertCopy = std::collections::HashMap<String, Vec<serde_json::Value>>;

pub(crate) fn cert_copy_path() -> Result<std::path::PathBuf, String> {
    Ok(crate::accounts::active_account_dir()?.join("cert_copy.json"))
}

fn load_cert_copy(path: &std::path::Path) -> CertCopy {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

/// Re-read `subject`'s certificates from `hub_url` into the copy at `path`,
/// taken before the request so an account switch meanwhile cannot redirect
/// the write. A failed read keeps the old list: "could not ask" is not
/// "holds none".
pub(crate) async fn refresh_cert_copy(
    client: reqwest::Client,
    hub_url: String,
    subject: String,
    path: std::path::PathBuf,
) {
    let hub_url = hub_url.trim_end_matches('/').to_string();
    let Ok(res) = client
        .get(format!("{hub_url}/identity/{subject}/certs"))
        .timeout(std::time::Duration::from_secs(10))
        .send()
        .await
    else {
        return;
    };
    if !res.status().is_success() {
        return;
    }
    let Ok(certs) = res.json::<Vec<serde_json::Value>>().await else {
        return;
    };
    let mut copy = load_cert_copy(&path);
    copy.insert(hub_url, certs);
    if let Ok(json) = serde_json::to_string(&copy) {
        let _ = std::fs::write(&path, json);
    }
}

/// Drop a hub's list from the active account's copy, when the hub is removed
/// or left: what it issued went with the membership.
pub(crate) fn forget_cert_copy(hub_url: &str) {
    let Ok(path) = cert_copy_path() else {
        return;
    };
    let mut copy = load_cert_copy(&path);
    if copy.remove(hub_url.trim_end_matches('/')).is_some() {
        if let Ok(json) = serde_json::to_string(&copy) {
            let _ = std::fs::write(&path, json);
        }
    }
}

/// The certificates to present at `hub_url`'s `/auth/verify`: those in the
/// account's local copy that `subject` holds from an issuer the hub trusts.
/// Empty when the hub trusts no issuer (no `cert_requirement` in its
/// `/info`).
///
/// Badges are left out: a badge never opens a door, and the hub refuses one.
/// Presenting is a hint, not the proof: the hub asks the issuer itself before
/// it admits anyone. Mirrors the web `presentableCertifications`.
pub(crate) async fn presentable_certs(
    client: &reqwest::Client,
    hub_url: &str,
    subject: &str,
) -> Vec<serde_json::Value> {
    let Ok(res) = client
        .get(format!("{}/info", hub_url.trim_end_matches('/')))
        .timeout(std::time::Duration::from_secs(3))
        .send()
        .await
    else {
        return Vec::new();
    };
    let Ok(info) = res.json::<serde_json::Value>().await else {
        return Vec::new();
    };
    let copy = cert_copy_path()
        .map(|p| load_cert_copy(&p))
        .unwrap_or_default();
    usable_certs(&info, &copy, subject)
}

fn usable_certs(
    info: &serde_json::Value,
    copy: &CertCopy,
    subject: &str,
) -> Vec<serde_json::Value> {
    let req = &info["cert_requirement"];
    let mut trusted: Vec<&str> = req["trusted_issuers"]
        .as_array()
        .map(|a| a.iter().filter_map(|v| v.as_str()).collect())
        .unwrap_or_default();
    if let Some(types) = req["trusted_types"].as_array() {
        trusted.extend(types.iter().filter_map(|t| t["issuer"].as_str()));
    }
    if trusted.is_empty() {
        return Vec::new();
    }
    let mut out: Vec<serde_json::Value> = Vec::new();
    for cert in copy.values().flatten() {
        let p = &cert["payload"];
        let usable = p["subject_pubkey"] == subject
            && p["label"].is_null()
            && p["standing"] == "good"
            && p["issuer_pubkey"]
                .as_str()
                .is_some_and(|i| trusted.contains(&i));
        if usable && !out.iter().any(|c| c["signature"] == cert["signature"]) {
            out.push(cert.clone());
        }
    }
    out
}

#[cfg(test)]
mod cert_copy_tests {
    use super::*;

    #[test]
    fn presents_only_good_unlabelled_certs_of_the_subject_from_a_trusted_issuer() {
        let trusted = "11".repeat(32);
        let cert = |sig: &str, extra: serde_json::Value| {
            let mut payload = serde_json::json!({
                "issuer_pubkey": trusted, "subject_pubkey": "me", "standing": "good"
            });
            payload
                .as_object_mut()
                .unwrap()
                .extend(extra.as_object().unwrap().clone());
            serde_json::json!({ "signature": sig, "payload": payload })
        };
        let mut copy = CertCopy::new();
        copy.insert(
            "https://home.example".into(),
            vec![
                cert("ok", serde_json::json!({})),
                cert("badge", serde_json::json!({ "label": "Veteran" })),
                cert("revoked", serde_json::json!({ "standing": "revoked" })),
                cert(
                    "stranger",
                    serde_json::json!({ "issuer_pubkey": "22".repeat(32) }),
                ),
                cert("other", serde_json::json!({ "subject_pubkey": "someone" })),
            ],
        );
        copy.insert(
            "https://second.example".into(),
            vec![cert("ok", serde_json::json!({}))],
        );
        let info = serde_json::json!({ "cert_requirement": { "trusted_issuers": [trusted] } });
        let sigs: Vec<_> = usable_certs(&info, &copy, "me")
            .iter()
            .map(|c| c["signature"].clone())
            .collect();
        assert_eq!(sigs, vec![serde_json::json!("ok")]);
        assert!(usable_certs(&serde_json::json!({}), &copy, "me").is_empty());
    }
}
