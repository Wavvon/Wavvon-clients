//! Sticker routes (stickers.md section 5), and the soundboard edits the shared
//! admin pages speak. One pass-through command for the JSON routes instead of
//! a command per route: the shared admin UI speaks the hub's own shapes, so the
//! shell only adds the session's token and refuses anything that is not on the
//! list. The other hub settings have a command each, in `hub_settings`.

use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use tauri::State;

use crate::hub_api::Multipart;
use crate::state::{active_api, AppState};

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
        ("GET", ["soundboard", "settings"]) => true,
        ("PATCH", ["soundboard", id]) => !id.is_empty(),
        ("POST", ["channels", id, "stickers"]) => !id.is_empty(),
        ("GET", ["hub", "settings"]) | ("PATCH", ["hub"]) => true,
        _ => false,
    }
}

/// Errors read `<status>:<body>` so the shared UI can map a status to a
/// sentence; a transport failure has no status and no prefix.
pub(crate) fn status_error(status: reqwest::StatusCode, body: String) -> String {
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
    let hub = active_api(&state)?;
    let verb = reqwest::Method::from_bytes(method.as_bytes()).map_err(|e| e.to_string())?;
    let mut req = hub.request(verb, &path);
    if let Some(b) = body {
        req = req.json(&b);
    }
    let resp = req.send().await.map_err(|e| format!("Failed: {e}"))?;
    let status = resp.status();
    let text = resp.text();
    if !status.is_success() {
        return Err(status_error(status, text));
    }
    if text.is_empty() {
        return Ok(serde_json::Value::Null);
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
    let hub = active_api(&state)?;
    let bytes = B64
        .decode(file_b64)
        .map_err(|e| format!("Bad file data: {e}"))?;
    let form = Multipart::new()
        .text("name", &name)
        .file("file", "sticker", None, &bytes)?;
    let resp = hub
        .post(format!("/stickers/packs/{pack_id}/stickers"))
        .multipart(form)
        .send()
        .await
        .map_err(|e| format!("Failed: {e}"))?;
    let status = resp.status();
    let text = resp.text();
    if !status.is_success() {
        return Err(status_error(status, text));
    }
    serde_json::from_str(&text).map_err(|e| format!("Invalid: {e}"))
}

/// A new theme (`id` empty) or a publish over one: the raw `.wavvontheme`
/// package as the body.
#[tauri::command]
pub(crate) async fn hub_theme_save(
    id: Option<String>,
    file_b64: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    if matches!(&id, Some(id) if id.is_empty() || id.contains('/')) {
        return Err("bad theme id".to_string());
    }
    let hub = active_api(&state)?;
    let bytes = B64
        .decode(file_b64)
        .map_err(|e| format!("Bad file data: {e}"))?;
    let saved = match id {
        None => {
            hub.client()
                .create_hub_theme::<serde_json::Value>(&bytes)
                .await
        }
        Some(id) => {
            hub.client()
                .replace_hub_theme::<serde_json::Value>(&id, &bytes)
                .await
        }
    };
    upload_answer(saved)
}

/// Any saved theme's package, base64.
#[tauri::command]
pub(crate) async fn hub_theme_package(
    id: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    if id.is_empty() || id.contains('/') {
        return Err("bad theme id".to_string());
    }
    let hub = active_api(&state)?;
    let resp = hub
        .op(|api| {
            let id = id.clone();
            async move { api.get_hub_theme_package().id(id).send().await }
        })
        .await
        .map_err(|e| format!("Failed: {e}"))?;
    let status = resp.status();
    if !status.is_success() {
        return Err(status_error(status, resp.text()));
    }
    Ok(B64.encode(resp.into_bytes()))
}

/// The raw `.wavvonlang` package as the body.
#[tauri::command]
pub(crate) async fn hub_language_upload(
    file_b64: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    let bytes = B64
        .decode(file_b64)
        .map_err(|e| format!("Bad file data: {e}"))?;
    upload_answer(
        hub.client()
            .put_hub_language::<serde_json::Value>(&bytes)
            .await,
    )
}

/// What the shared pages read: the saved entry as the hub sent it, or a
/// refusal as `<status>:<body>`.
fn upload_answer(
    saved: Result<serde_json::Value, wavvon_sdk::Error>,
) -> Result<serde_json::Value, String> {
    use wavvon_sdk::Error;
    match saved {
        Ok(entry) => Ok(entry),
        Err(Error::Status { status, body }) => Err(format!("{status}:{body}")),
        Err(Error::Transient {
            answer: Some(last), ..
        }) => Err(format!("{}:{}", last.status, last.text())),
        Err(Error::Decode(why)) => Err(format!("Invalid: {why}")),
        Err(other) => Err(format!(
            "Failed: {}",
            crate::hub_api::sdk_error_text(&other)
        )),
    }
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
        assert!(!allowed("GET", "/hub/themes"));
        assert!(!allowed("DELETE", "/hub/themes/t1"));
        assert!(!allowed("DELETE", "/hub/languages/abc"));
        assert!(!allowed("GET", "/channels/c1/messages"));
        assert!(!allowed("DELETE", "/channels/c1/stickers"));
        assert!(!allowed("GET", "/stickers/packs/../../admin/users"));
        assert!(!allowed("GET", "stickers/packs"));
        assert!(allowed("GET", "/stickers/limits"));
        assert!(!allowed("GET", "/emojis"));
        assert!(!allowed("DELETE", "/admin/emojis/e1"));
        assert!(allowed("GET", "/soundboard/settings"));
        assert!(allowed("PATCH", "/soundboard/settings"));
        assert!(!allowed("GET", "/info"));
        assert!(!allowed("GET", "/crest"));
        assert!(!allowed("GET", "/admin/widgets"));
        assert!(!allowed("PUT", "/admin/crest"));
        assert!(!allowed("PUT", "/admin/crest/policy"));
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
