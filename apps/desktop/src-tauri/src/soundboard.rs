//! Soundboard: hub clip library proxy + mixing a clip into the active voice
//! session's outbound stream (soundboard.md §1). The actual decode/mix logic
//! lives in the `wavvon_voice::soundboard` module -- this file only proxies
//! the hub's HTTP routes and hands decoded PCM to whatever voice session is
//! currently running.

use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use tauri::State;

use crate::hub_api::Multipart;
use crate::state::AppState;

#[derive(serde::Serialize, serde::Deserialize, Clone)]
pub(crate) struct SoundboardClipInfo {
    pub id: String,
    pub name: String,
    pub emoji: Option<String>,
    pub uploader: String,
    pub size_bytes: i64,
    pub duration_ms: i64,
    pub created_at: i64,
}

#[tauri::command]
pub(crate) async fn soundboard_list_clips(
    state: State<'_, AppState>,
) -> Result<Vec<SoundboardClipInfo>, String> {
    // No cap on clips, so the library pages (Wavvon-server#448); a hub from
    // before that answers with all of them in one short page.
    let hub = crate::state::active_api(&state)?;
    crate::paging::fetch_all_pages_as(&hub, "/soundboard", "id", "soundboard_list_clips").await
}

/// Fetches a clip's raw audio bytes as base64 -- used only by the admin
/// panel's preview player (a real `<audio>` element playing the file
/// as-is). The play-into-voice path (`soundboard_play_clip`) fetches and
/// decodes the same bytes itself; it never needs to hand them back to JS.
#[tauri::command]
pub(crate) async fn soundboard_fetch_audio(
    state: State<'_, AppState>,
    clip_id: String,
) -> Result<String, String> {
    let bytes = fetch_clip_bytes(&state, &clip_id).await?;
    Ok(B64.encode(bytes))
}

#[tauri::command]
pub(crate) async fn soundboard_upload_clip(
    state: State<'_, AppState>,
    name: String,
    emoji: Option<String>,
    audio_b64: String,
) -> Result<SoundboardClipInfo, String> {
    let hub = crate::state::active_api(&state)?;
    let bytes = B64
        .decode(audio_b64)
        .map_err(|e| format!("Bad audio data: {e}"))?;

    let mut form = Multipart::new().text("name", &name);
    if let Some(e) = emoji {
        form = form.text("emoji", &e);
    }
    let form = form.file("audio", "clip.ogg", Some("audio/ogg"), &bytes)?;

    hub.post("/soundboard").multipart(form).send_json().await
}

#[derive(serde::Serialize, serde::Deserialize)]
pub(crate) struct SoundboardSettings {
    pub max_clip_secs: i64,
    pub max_clip_bytes: i64,
}

/// The limits an upload is held to, on hubs with `soundboard.cliplimit`.
#[tauri::command]
pub(crate) async fn soundboard_get_settings(
    state: State<'_, AppState>,
) -> Result<SoundboardSettings, String> {
    let hub = crate::state::active_api(&state)?;
    hub.get("/soundboard/settings").send_json().await
}

#[tauri::command]
pub(crate) async fn soundboard_delete_clip(
    state: State<'_, AppState>,
    clip_id: String,
) -> Result<(), String> {
    let hub = crate::state::active_api(&state)?;
    hub.delete(format!("/soundboard/{clip_id}"))
        .send_ok()
        .await?;
    Ok(())
}

async fn fetch_clip_bytes(state: &State<'_, AppState>, clip_id: &str) -> Result<Vec<u8>, String> {
    let hub = crate::state::active_api(state)?;
    let resp = hub
        .get(format!("/soundboard/{clip_id}/audio"))
        .send_ok()
        .await?;
    Ok(resp.into_bytes())
}

/// Fetches, decodes, and mixes a clip into the active voice session's
/// outbound stream. Requires an active voice session (mirrors the web
/// client's rule that soundboard playback only makes sense while your mic
/// is live going out to a channel) -- errors clearly instead of silently
/// no-opping if there isn't one.
#[tauri::command]
pub(crate) async fn soundboard_play_clip(
    state: State<'_, AppState>,
    clip_id: String,
    channel_id: String,
) -> Result<(), String> {
    let (active_clip_slot, opus_rate, deafened) = {
        let voice = state.voice.lock().unwrap();
        let session = voice.as_ref().ok_or("Not in a voice channel")?;
        (
            session.active_clip.clone(),
            session.opus_rate,
            session.deafened.clone(),
        )
    };

    let bytes = fetch_clip_bytes(&state, &clip_id).await?;
    let pcm_48k =
        tokio::task::spawn_blocking(move || wavvon_voice::soundboard::decode_ogg_opus_clip(&bytes))
            .await
            .map_err(|e| format!("Decode task panicked: {e}"))?
            .map_err(|e| format!("Failed to decode clip audio: {e}"))?;
    let resampled = wavvon_voice::soundboard::resample_linear(&pcm_48k, 48_000, opus_rate);

    *active_clip_slot.lock().unwrap() = Some(wavvon_voice::soundboard::ActiveClip {
        samples: resampled,
        pos: 0,
        monitor: !deafened.load(std::sync::atomic::Ordering::Relaxed),
        monitor_pos: 0,
    });

    // Attribution event only (soundboard.md §1) -- best-effort, mirrors the
    // web client not blocking playback on it.
    let hub = crate::state::active_api(&state)?;
    let _ = hub
        .post(format!("/soundboard/{clip_id}/played"))
        .json(&serde_json::json!({ "channel_id": channel_id }))
        .send()
        .await;

    Ok(())
}
