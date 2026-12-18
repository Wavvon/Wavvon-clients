//! Soundboard: hub clip library proxy + mixing a clip into the active voice
//! session's outbound stream (soundboard.md §1). The actual decode/mix logic
//! lives in the `wavvon_voice::soundboard` module -- this file only proxies
//! the hub's HTTP routes and hands decoded PCM to whatever voice session is
//! currently running.

use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use serde_json::Value;
use tauri::State;

use crate::state::AppState;

#[tauri::command]
pub(crate) async fn soundboard_list_clips(
    state: State<'_, AppState>,
) -> Result<Vec<Value>, String> {
    // No cap on clips, so the library pages (Wavvon-server#448); a hub from
    // before that answers with all of them in one short page.
    let hub = crate::state::active_api(&state)?;
    crate::paging::walk_pages_with(
        move |cursor, limit| {
            let hub = hub.clone();
            async move {
                hub.op_json::<Vec<Value>, _, _, _, _>(|api| {
                    let cursor = cursor.clone();
                    async move {
                        let mut req = api.list_soundboard_sounds().limit(limit);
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
        "soundboard_list_clips",
    )
    .await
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
) -> Result<Value, String> {
    let hub = crate::state::active_api(&state)?;
    let bytes = B64
        .decode(audio_b64)
        .map_err(|e| format!("Bad audio data: {e}"))?;

    let audio = wavvon_sdk::FilePart::new("clip.ogg", bytes).mime("audio/ogg");
    hub.client()
        .create_soundboard_sound::<Value>(&name, emoji.as_deref(), &audio)
        .await
        .map_err(sent_json_error)
}

/// An SDK failure read as `HubRequest::send_json` reads its own: the hub's
/// words on a refusal, "Invalid: ..." on a body that does not parse, and
/// "Failed: ..." when nothing answered.
fn sent_json_error(e: wavvon_sdk::Error) -> String {
    use wavvon_sdk::Error;
    match e {
        Error::Status { body, .. } => body,
        Error::Transient {
            answer: Some(last), ..
        } => String::from_utf8_lossy(&last.body).into_owned(),
        Error::Decode(why) => format!("Invalid: {why}"),
        other => format!("Failed: {}", crate::hub_api::sdk_error_text(&other)),
    }
}

/// The limits an upload is held to, on hubs with `soundboard.cliplimit`.
#[tauri::command]
pub(crate) async fn soundboard_get_settings(state: State<'_, AppState>) -> Result<Value, String> {
    let hub = crate::state::active_api(&state)?;
    hub.op_json::<Value, _, _, _, _>(
        |api| async move { api.get_soundboard_settings().send().await },
    )
    .await
}

#[tauri::command]
pub(crate) async fn soundboard_delete_clip(
    state: State<'_, AppState>,
    clip_id: String,
) -> Result<(), String> {
    let hub = crate::state::active_api(&state)?;
    hub.op_ok(|api| {
        let id = clip_id.clone();
        async move { api.delete_soundboard_sound().id(id).send().await }
    })
    .await?;
    Ok(())
}

async fn fetch_clip_bytes(state: &State<'_, AppState>, clip_id: &str) -> Result<Vec<u8>, String> {
    let hub = crate::state::active_api(state)?;
    let resp = hub
        .op_ok(|api| {
            let id = clip_id.to_string();
            async move { api.get_soundboard_sound_audio().id(id).send().await }
        })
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
        .op(|api| {
            let (id, channel_id) = (clip_id.clone(), channel_id.clone());
            async move {
                api.mark_soundboard_sound_played()
                    .id(id)
                    .body_map(|b| b.channel_id(channel_id))
                    .send()
                    .await
            }
        })
        .await;

    Ok(())
}
