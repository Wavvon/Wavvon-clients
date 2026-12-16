//! Sticker routes (stickers.md section 5), and the other content-settings
//! routes the shared admin pages speak (custom emoji, soundboard edits). One
//! pass-through command for the JSON routes instead of a command per route:
//! the shared admin UI speaks the hub's own shapes, so the shell only adds the
//! session's token and refuses anything that is not on the list.

use crate::http::SendRetrying;
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use tauri::State;

use crate::state::{active_session, AppState};

/// The only routes the pass-through will call. `/hub/settings` and `PATCH
/// /hub` carry the `stickers_*` settings.
fn allowed(method: &str, path: &str) -> bool {
    let path = path.split('?').next().unwrap_or(path);
    if path.contains("..") || !path.starts_with('/') {
        return false;
    }
    let segs: Vec<&str> = path.trim_matches('/').split('/').collect();
    match (method, segs.as_slice()) {
        (_, ["stickers", "packs", ..]) | (_, ["admin", "stickers", ..]) => true,
        ("GET", ["stickers", "limits"]) => true,
        ("GET", ["emojis"]) | ("POST", ["admin", "emojis"]) => true,
        ("PATCH" | "DELETE", ["admin", "emojis", id]) => !id.is_empty(),
        ("GET", ["soundboard", "settings"]) => true,
        ("PATCH", ["soundboard", id]) => !id.is_empty(),
        ("POST", ["channels", id, "stickers"]) => !id.is_empty(),
        ("GET", ["hub", "settings"]) | ("PATCH", ["hub"]) => true,
        ("GET", ["info"]) | ("GET", ["crest"]) | ("PUT", ["admin", "crest"]) => true,
        ("GET" | "PUT", ["admin", "crest", "policy"]) => true,
        ("GET" | "POST", ["admin", "widgets"]) | ("POST", ["admin", "widgets", "preview"]) => true,
        ("PUT" | "DELETE", ["admin", "widgets", id]) => !id.is_empty(),
        ("GET", ["hub", "themes"]) => true,
        ("PUT", ["hub", "themes", id, "use"]) | ("DELETE", ["hub", "themes", id]) => !id.is_empty(),
        ("DELETE", ["hub", "languages", sha]) => !sha.is_empty(),
        _ => false,
    }
}

/// Errors read `<status>:<body>` so the shared UI can map a status to a
/// sentence; a transport failure has no status and no prefix.
fn status_error(status: reqwest::StatusCode, body: String) -> String {
    format!("{}:{}", status.as_u16(), body)
}

#[tauri::command]
pub(crate) async fn sticker_api(
    method: String,
    path: String,
    body: Option<serde_json::Value>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let method = method.to_uppercase();
    if !allowed(&method, &path) {
        return Err(format!("not a sticker route: {method} {path}"));
    }
    let (hub_url, token) = active_session(&state)?;
    let verb = reqwest::Method::from_bytes(method.as_bytes()).map_err(|e| e.to_string())?;
    let mut req = state
        .http_client
        .request(verb, format!("{hub_url}{path}"))
        .bearer_auth(&token);
    if let Some(b) = body {
        req = req.json(&b);
    }
    let resp = req
        .send_retrying()
        .await
        .map_err(|e| format!("Failed: {e}"))?;
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(status_error(status, text));
    }
    if text.is_empty() {
        return Ok(serde_json::Value::Null);
    }
    if path == "/admin/widgets/preview" {
        return Ok(serde_json::Value::String(text));
    }
    serde_json::from_str(&text).map_err(|e| format!("Invalid: {e}"))
}

#[tauri::command]
pub(crate) async fn sticker_upload(
    pack_id: String,
    name: String,
    file_b64: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    if pack_id.is_empty() || pack_id.contains('/') {
        return Err("bad pack id".to_string());
    }
    let (hub_url, token) = active_session(&state)?;
    let bytes = B64
        .decode(file_b64)
        .map_err(|e| format!("Bad file data: {e}"))?;
    let part = reqwest::multipart::Part::bytes(bytes).file_name("sticker");
    let form = reqwest::multipart::Form::new()
        .text("name", name)
        .part("file", part);
    let resp = state
        .http_client
        .post(format!("{hub_url}/stickers/packs/{pack_id}/stickers"))
        .bearer_auth(&token)
        .multipart(form)
        .send_retrying()
        .await
        .map_err(|e| format!("Failed: {e}"))?;
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(status_error(status, text));
    }
    serde_json::from_str(&text).map_err(|e| format!("Invalid: {e}"))
}

/// `POST /hub/themes` (a new theme) or `PUT /hub/themes/{id}` (publish over one): the
/// raw `.wavvontheme` package as the body.
#[tauri::command]
pub(crate) async fn hub_theme_save(
    id: Option<String>,
    file_b64: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    match id {
        None => send_package(&state, reqwest::Method::POST, "/hub/themes", file_b64).await,
        Some(id) if !id.is_empty() && !id.contains('/') => {
            send_package(
                &state,
                reqwest::Method::PUT,
                &format!("/hub/themes/{id}"),
                file_b64,
            )
            .await
        }
        Some(_) => Err("bad theme id".to_string()),
    }
}

/// `GET /hub/themes/{id}/package`: any saved theme's package, base64.
#[tauri::command]
pub(crate) async fn hub_theme_package(
    id: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    if id.is_empty() || id.contains('/') {
        return Err("bad theme id".to_string());
    }
    let (hub_url, token) = active_session(&state)?;
    let resp = state
        .http_client
        .get(format!("{hub_url}/hub/themes/{id}/package"))
        .bearer_auth(&token)
        .send_retrying()
        .await
        .map_err(|e| format!("Failed: {e}"))?;
    let status = resp.status();
    if !status.is_success() {
        return Err(status_error(status, resp.text().await.unwrap_or_default()));
    }
    let bytes = resp.bytes().await.map_err(|e| format!("Failed: {e}"))?;
    Ok(B64.encode(bytes))
}

/// `PUT /hub/languages`: the raw `.wavvonlang` package as the body.
#[tauri::command]
pub(crate) async fn hub_language_upload(
    file_b64: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    send_package(&state, reqwest::Method::PUT, "/hub/languages", file_b64).await
}

async fn send_package(
    state: &State<'_, AppState>,
    method: reqwest::Method,
    path: &str,
    file_b64: String,
) -> Result<serde_json::Value, String> {
    let (hub_url, token) = active_session(state)?;
    let bytes = B64
        .decode(file_b64)
        .map_err(|e| format!("Bad file data: {e}"))?;
    let resp = state
        .http_client
        .request(method, format!("{hub_url}{path}"))
        .bearer_auth(&token)
        .header(reqwest::header::CONTENT_TYPE, "application/zip")
        .body(bytes)
        .send_retrying()
        .await
        .map_err(|e| format!("Failed: {e}"))?;
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(status_error(status, text));
    }
    serde_json::from_str(&text).map_err(|e| format!("Invalid: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_sticker_routes_and_nothing_else() {
        assert!(allowed("GET", "/stickers/packs"));
        assert!(allowed("DELETE", "/stickers/packs/p1/stickers/s1"));
        assert!(allowed("GET", "/admin/stickers?sort=used&limit=50"));
        assert!(allowed("DELETE", "/admin/stickers/s1?block=true"));
        assert!(allowed("POST", "/channels/c1/stickers"));
        assert!(allowed("PATCH", "/hub"));
        assert!(!allowed("DELETE", "/hub"));
        assert!(allowed("GET", "/hub/themes"));
        assert!(!allowed("POST", "/hub/themes"));
        assert!(allowed("PUT", "/hub/themes/t1/use"));
        assert!(allowed("DELETE", "/hub/themes/t1"));
        assert!(!allowed("PUT", "/hub/themes/t1"));
        assert!(!allowed("DELETE", "/hub/theme"));
        assert!(allowed("DELETE", "/hub/languages/abc"));
        assert!(!allowed("PUT", "/hub/languages"));
        assert!(!allowed("GET", "/channels/c1/messages"));
        assert!(!allowed("DELETE", "/channels/c1/stickers"));
        assert!(!allowed("GET", "/stickers/packs/../../admin/users"));
        assert!(!allowed("GET", "stickers/packs"));
        assert!(allowed("GET", "/stickers/limits"));
        assert!(allowed("GET", "/emojis"));
        assert!(allowed("POST", "/admin/emojis"));
        assert!(allowed("PATCH", "/admin/emojis/e1"));
        assert!(allowed("DELETE", "/admin/emojis/e1"));
        assert!(!allowed("GET", "/admin/emojis"));
        assert!(allowed("GET", "/soundboard/settings"));
        assert!(allowed("PATCH", "/soundboard/settings"));
        assert!(allowed("GET", "/info"));
        assert!(allowed("GET", "/crest"));
        assert!(allowed("GET", "/admin/widgets"));
        assert!(allowed("POST", "/admin/widgets/preview"));
        assert!(allowed("DELETE", "/admin/widgets/w1"));
        assert!(!allowed("GET", "/admin/settings/widget"));
        assert!(allowed("PUT", "/admin/crest"));
        assert!(allowed("GET", "/admin/crest/policy"));
        assert!(allowed("PUT", "/admin/crest/policy"));
        assert!(!allowed("DELETE", "/admin/crest"));
        assert!(allowed("PATCH", "/soundboard/c1"));
        assert!(!allowed("DELETE", "/soundboard/c1"));
        assert!(!allowed("POST", "/soundboard"));
    }

    #[test]
    fn status_errors_carry_the_status_first() {
        assert_eq!(
            status_error(reqwest::StatusCode::CONFLICT, "pack_full".into()),
            "409:pack_full"
        );
    }
}
