use crate::hub_api::{status_answer, typed_body, HubAnswer, NoAnswer};
use crate::state::AppState;
use tauri::State;
use wavvon_sdk::generated::types::{
    BadgeDefRequest, CreateAdminCertBadgeBody, CreateCertTypeBody, GrantBadgeBody,
    IssueAdminCertBody, UpdateAdminSettingsCertsBody, UpdateBadgeDefBody,
};

#[tauri::command]
pub(crate) async fn get_cert_settings(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    status_answer(
        hub.op(|api| async move { api.list_admin_settings_certs().send().await })
            .await,
    )?
    .json::<serde_json::Value>()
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
    let hub = crate::state::api_for(&state, &hub_url)?;
    let res = hub
        .op(|api| {
            let (event_type, actor) = (event_type.clone(), actor.clone());
            async move {
                let mut req = api.list_admin_audit_log().limit(limit.unwrap_or(50));
                if let Some(c) = cursor {
                    req = req.cursor(c);
                }
                if let Some(e) = event_type {
                    req = req.event_type(e);
                }
                if let Some(a) = actor {
                    req = req.actor(a);
                }
                if staff_only == Some(true) {
                    req = req.staff_only(true);
                }
                req.send().await
            }
        })
        .await;
    status_answer(res)?.json::<serde_json::Value>()
}

#[tauri::command]
pub(crate) async fn list_issued_certs(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<Vec<serde_json::Value>, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let rows: Vec<serde_json::Value> = crate::paging::walk_pages_with(
        move |cursor, limit| {
            let hub = hub.clone();
            async move {
                hub.op_json::<Vec<serde_json::Value>, _, _, _, _>(|api| {
                    let cursor = cursor.clone();
                    async move {
                        let mut req = api.list_admin_certs().limit(limit as i64);
                        if let Some(c) = cursor {
                            req = req.cursor(c);
                        }
                        req.send().await
                    }
                })
                .await
            }
        },
        crate::paging::field("id"),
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
    let hub = crate::state::api_for(&state, &hub_url)?;
    // The settings go through whole, as the web client sends them: picking
    // fields one by one is how the issuer URLs were dropped here unseen.
    let body: UpdateAdminSettingsCertsBody = typed_body(settings)?;
    let res = hub
        .op(|api| {
            let body = body.clone();
            async move { api.update_admin_settings_certs().body(body).send().await }
        })
        .await;
    status_answer(res).map(|_| ())
}

#[tauri::command]
pub(crate) async fn issue_cert(
    hub_url: String,
    subject_pubkey: String,
    cert_type: Option<String>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let body: IssueAdminCertBody = typed_body(serde_json::json!({ "cert_type": cert_type }))?;
    let res = hub
        .op(|api| {
            let (pubkey, body) = (subject_pubkey.clone(), body.clone());
            async move {
                api.issue_admin_cert()
                    .pubkey(pubkey)
                    .body(body)
                    .send()
                    .await
            }
        })
        .await;
    let cert: serde_json::Value = status_answer(res)?.json()?;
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
    let hub = crate::state::api_for(&state, &hub_url)?;
    let res = hub
        .op(|api| {
            let pubkey = subject_pubkey.clone();
            async move { api.revoke_admin_cert().pubkey(pubkey).send().await }
        })
        .await;
    status_answer(res).map(|_| ())
}

/// An achievement badge as the admin typed it. An empty description or icon
/// is left out, as web sends it, so the hub keeps its own default.
fn badge_body(
    label: String,
    description: Option<String>,
    icon: Option<String>,
) -> serde_json::Value {
    let mut body = serde_json::json!({ "label": label });
    for (key, value) in [("description", description), ("icon", icon)] {
        if let Some(value) = value.filter(|v| !v.is_empty()) {
            body[key] = value.into();
        }
    }
    body
}

#[tauri::command]
pub(crate) async fn grant_user_badge(
    hub_url: String,
    subject_pubkey: String,
    label: String,
    description: Option<String>,
    icon: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let body: CreateAdminCertBadgeBody = typed_body(badge_body(label, description, icon))?;
    let res = hub
        .op(|api| {
            let (pubkey, body) = (subject_pubkey.clone(), body.clone());
            async move {
                api.create_admin_cert_badge()
                    .pubkey(pubkey)
                    .body(body)
                    .send()
                    .await
            }
        })
        .await;
    status_answer(res).map(|_| ())
}

/// The member's own certificates, read from every saved hub by the subject
/// sign-in presents. The read is public, so a hub that removed them answers
/// too, without what it revoked. Each answer updates the local copy, so
/// opening the list is how a member refreshes it. Mirrors the web
/// `listMyCertifications`.
#[tauri::command]
pub(crate) async fn fetch_my_certs() -> Result<Vec<serde_json::Value>, String> {
    let subject = crate::auth_creds::load_active_credentials()?.cert_subject();
    let path = cert_copy_path()?;
    let hubs: Vec<String> = crate::local_store::load_saved_hubs()
        .into_iter()
        .map(|h| h.hub_url.trim_end_matches('/').to_string())
        .collect();
    futures_util::future::join_all(
        hubs.iter()
            .map(|hub| refresh_cert_copy(hub.clone(), subject.clone(), path.clone())),
    )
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
pub(crate) async fn list_cert_types(hub_url: String) -> Result<serde_json::Value, String> {
    let hub = crate::http::public(&hub_url, 1, crate::http::ATTEMPT_TIMEOUT).map_err(|e| {
        crate::http::failure_text(&e, &crate::http::url_of(&hub_url, "/certs/types"))
    })?;
    hub.call_json(|api| async move { api.list_cert_types().send().await })
        .await
        .map_err(|e| match crate::http::refused_status(&e) {
            Some(status) => format!("HTTP {}", crate::http::status_line(status)),
            None => crate::http::failure_text(&e, &crate::http::url_of(&hub_url, "/certs/types")),
        })
}

#[tauri::command]
pub(crate) async fn create_cert_type(
    hub_url: String,
    name: String,
    description: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let body: CreateCertTypeBody =
        typed_body(serde_json::json!({ "name": name, "description": description }))?;
    let res = hub
        .op(|api| {
            let body = body.clone();
            async move { api.create_cert_type().body(body).send().await }
        })
        .await;
    status_answer(res).map(|_| ())
}

#[tauri::command]
pub(crate) async fn delete_cert_type(
    hub_url: String,
    id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let res = hub
        .op(|api| {
            let id = id.clone();
            async move { api.delete_cert_type().id(id).send().await }
        })
        .await;
    status_answer(res).map(|_| ())
}

/// A badge-catalogue answer: its JSON, or null when the hub answered with an
/// empty body.
fn badge_answer(res: Result<HubAnswer, NoAnswer>) -> Result<serde_json::Value, String> {
    let text = status_answer(res)?.text();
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
    let hub = crate::state::api_for(&state, &hub_url)?;
    badge_answer(
        hub.op(|api| async move { api.list_badge_defs().send().await })
            .await,
    )
}

#[tauri::command]
pub(crate) async fn preview_badge_def(
    hub_url: String,
    request: serde_json::Value,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let body: BadgeDefRequest = typed_body(request)?;
    badge_answer(
        hub.op(|api| {
            let body = body.clone();
            async move { api.preview_badge_def().body(body).send().await }
        })
        .await,
    )
}

#[tauri::command]
pub(crate) async fn create_badge_def(
    hub_url: String,
    request: serde_json::Value,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let body: BadgeDefRequest = typed_body(request)?;
    badge_answer(
        hub.op(|api| {
            let body = body.clone();
            async move { api.create_badge_def().body(body).send().await }
        })
        .await,
    )
}

#[tauri::command]
pub(crate) async fn set_badge_def_hidden(
    hub_url: String,
    id: String,
    hidden: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let body: UpdateBadgeDefBody = typed_body(serde_json::json!({ "hidden": hidden }))?;
    badge_answer(
        hub.op(|api| {
            let (id, body) = (id.clone(), body.clone());
            async move { api.update_badge_def().id(id).body(body).send().await }
        })
        .await,
    )
    .map(|_| ())
}

#[tauri::command]
pub(crate) async fn delete_badge_def(
    hub_url: String,
    id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    badge_answer(
        hub.op(|api| {
            let id = id.clone();
            async move { api.delete_badge_def().id(id).send().await }
        })
        .await,
    )
    .map(|_| ())
}

#[tauri::command]
pub(crate) async fn list_badge_awards(
    hub_url: String,
    id: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    badge_answer(
        hub.op(|api| {
            let id = id.clone();
            async move { api.list_badge_awards().id(id).send().await }
        })
        .await,
    )
}

#[tauri::command]
pub(crate) async fn grant_badge_def(
    hub_url: String,
    id: String,
    subjects: Vec<String>,
    level: Option<i64>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let body: GrantBadgeBody =
        typed_body(serde_json::json!({ "subjects": subjects, "level": level }))?;
    badge_answer(
        hub.op(|api| {
            let (id, body) = (id.clone(), body.clone());
            async move { api.grant_badge().id(id).body(body).send().await }
        })
        .await,
    )
    .map(|_| ())
}

#[tauri::command]
pub(crate) async fn revoke_badge_award(
    hub_url: String,
    id: String,
    pubkey: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    badge_answer(
        hub.op(|api| {
            let (id, pubkey) = (id.clone(), pubkey.clone());
            async move { api.revoke_badge_award().id(id).pubkey(pubkey).send().await }
        })
        .await,
    )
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
pub(crate) async fn refresh_cert_copy(hub_url: String, subject: String, path: std::path::PathBuf) {
    let hub_url = hub_url.trim_end_matches('/').to_string();
    let Ok(hub) = crate::http::public(&hub_url, 1, std::time::Duration::from_secs(10)) else {
        return;
    };
    let Ok(serde_json::Value::Array(certs)) = hub
        .call_json(|api| {
            let subject = subject.clone();
            async move { api.list_identity_certs().pubkey(subject).send().await }
        })
        .await
    else {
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
pub(crate) async fn presentable_certs(hub_url: &str, subject: &str) -> Vec<serde_json::Value> {
    let Ok(info) = crate::http::info(hub_url, 1, std::time::Duration::from_secs(3)).await else {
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
    fn emptied_trust_lists_are_sent_so_the_hub_clears_them() {
        let emptied = serde_json::json!({
            "cert_trusted_issuers": [],
            "cert_trusted_types": [],
            "cert_issuer_urls": {},
        });
        let body: UpdateAdminSettingsCertsBody = typed_body(emptied.clone()).unwrap();
        assert_eq!(serde_json::to_value(&body).unwrap(), emptied);
    }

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

#[cfg(test)]
mod tests {
    use super::badge_body;

    #[test]
    fn a_badge_carries_its_description_and_icon() {
        let body = badge_body(
            "Helper".into(),
            Some("Answered 100 questions".into()),
            Some("star".into()),
        );
        assert_eq!(
            body,
            serde_json::json!({
                "label": "Helper",
                "description": "Answered 100 questions",
                "icon": "star",
            })
        );
    }

    #[test]
    fn an_empty_description_or_icon_is_left_out() {
        let body = badge_body("Helper".into(), Some(String::new()), None);
        assert_eq!(body, serde_json::json!({ "label": "Helper" }));
    }
}
