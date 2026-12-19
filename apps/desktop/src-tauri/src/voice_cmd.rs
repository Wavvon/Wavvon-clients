use crate::local_store::{load_voice_gains, load_voice_settings, save_voice_gains_to_disk};
use crate::state::{active_ws_tx, AppState, VoiceSession, VoiceVisit, WsCommand};
use crate::types::AudioDeviceList;
use crate::voice_room::{Emit, JoinRequest};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, State};
use wavvon_sdk::voice::{Voice, VoiceOptions};
use wavvon_voice::{InFrame, OutFrame};

/// The audio thread once its devices are open.
struct Audio {
    stop_tx: std::sync::mpsc::Sender<()>,
    muted: Arc<std::sync::atomic::AtomicBool>,
    deafened: Arc<std::sync::atomic::AtomicBool>,
    gain_map: Arc<tokio::sync::RwLock<std::collections::HashMap<u16, f32>>>,
    roster_map: Arc<tokio::sync::RwLock<std::collections::HashMap<u16, String>>>,
    inbound_loss: Arc<
        tokio::sync::RwLock<std::collections::HashMap<u16, wavvon_voice::pipeline::LossTracker>>,
    >,
    active_clip: Arc<Mutex<Option<wavvon_voice::soundboard::ActiveClip>>>,
    opus_rate: u32,
    /// Where the room delivers what it opened.
    frames_in: tokio::sync::mpsc::UnboundedSender<InFrame>,
    /// The audio thread's runtime: sealing and sending run there.
    rt: tokio::runtime::Handle,
    /// What the pipeline encodes, for the room to take.
    opus_out: Option<tokio::sync::mpsc::UnboundedReceiver<OutFrame>>,
}

#[tauri::command]
pub(crate) async fn voice_join(
    channel_id: String,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<(), String> {
    if state.voice.lock().unwrap().is_some() {
        return Err("Already in a voice channel".to_string());
    }

    let ws_tx = active_ws_tx(&state)?;
    start_voice(channel_id, ws_tx, &state, app)
}

/// Ask our own hub for a grant into an allied hub's voice channel. Separate
/// from the join so the caller can name the owning hub — which will see this
/// device's IP — before anything is signed over there.
#[tauri::command]
pub(crate) async fn mint_alliance_voice_grant(
    alliance_id: String,
    channel_id: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = crate::state::active_api(&state)?;
    let body = wavvon_sdk::generated::types::CreateAllianceVoiceGrantBody { channel_id };
    let resp = hub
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
        .await?;
    resp.json().map_err(|e| format!("Invalid grant: {e}"))
}

/// Join a voice channel owned by an allied hub (alliances.md, "Voice in
/// alliance channels"): redeem the grant there for a voice-only session and
/// run the ordinary voice join on a connection of its own. Returns the id
/// voice events from that hub carry.
#[tauri::command]
pub(crate) async fn alliance_voice_join(
    channel_id: String,
    minted: serde_json::Value,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<String, String> {
    if state.voice.lock().unwrap().is_some() {
        return Err("Already in a voice channel".to_string());
    }
    let owner_url = minted["owner_hub_url"]
        .as_str()
        .ok_or("grant names no hub")?
        .trim_end_matches('/')
        .to_string();
    let client = state.http_client.clone();

    // Ask the owner what it does before touching the identity: a hub that does
    // not do alliance voice gets no signature from us at all.
    let info = crate::http::info(
        &owner_url,
        crate::http::MAX_ATTEMPTS,
        crate::http::ATTEMPT_TIMEOUT,
    )
    .await
    .map_err(|e| {
        let url = crate::http::url_of(&owner_url, "/info");
        if matches!(e, wavvon_sdk::Error::Decode(_)) || crate::http::refused_status(&e).is_some() {
            format!("Invalid /info: {}", crate::http::undecodable(&url))
        } else {
            format!("Failed: {}", crate::http::failure_text(&e, &url))
        }
    })?;
    let supports = info["capabilities"]
        .as_array()
        .is_some_and(|caps| caps.iter().any(|c| c == "voice.alliance"));
    if !supports {
        return Err("owner_hub_no_alliance_voice".to_string());
    }

    let creds = crate::auth_creds::load_active_credentials()?;
    let visit_id = format!("alliance-visit:{owner_url}");
    let store = crate::key_store::active()?;
    let visitor = creds
        .visitor_client(&owner_url, &minted, &client, store)
        .await?;
    let mut audio = start_audio(&state, &app)?;
    let voice = match visitor
        .join_voice_with(&channel_id, VoiceOptions::default())
        .await
    {
        Ok(voice) => voice,
        Err(e) => {
            let _ = audio.stop_tx.send(());
            return Err(e.to_string());
        }
    };
    let room = Arc::new(Mutex::new(None));
    let request = join_request(&channel_id, &room, &mut audio)?;
    let task = crate::voice_room::spawn_visit_pump(
        Emit {
            app: app.clone(),
            hub_id: visit_id.clone(),
        },
        voice,
        request,
    );
    *state.voice.lock().unwrap() = Some(session_of(
        channel_id,
        audio,
        room,
        None,
        Some(VoiceVisit {
            task,
            client: visitor,
        }),
    ));
    Ok(visit_id)
}

/// A random (v4) UUID: a zone id.
fn random_uuid() -> String {
    use rand::RngCore;
    let mut b = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut b);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    let h = hex::encode(b);
    format!(
        "{}-{}-{}-{}-{}",
        &h[0..8],
        &h[8..12],
        &h[12..16],
        &h[16..20],
        &h[20..32]
    )
}

/// The join the ws task (or the visit's pump) runs, with what it needs from
/// the audio thread.
fn join_request(
    channel_id: &str,
    room: &Arc<Mutex<Option<Voice>>>,
    audio: &mut Audio,
) -> Result<JoinRequest, String> {
    Ok(JoinRequest {
        channel_id: channel_id.to_string(),
        room: Arc::downgrade(room),
        rt: audio.rt.clone(),
        opus_out: audio.opus_out.take().ok_or("audio thread has no output")?,
        frames_in: audio.frames_in.clone(),
    })
}

fn session_of(
    channel_id: String,
    audio: Audio,
    room: Arc<Mutex<Option<Voice>>>,
    carrier: Option<tokio::sync::mpsc::UnboundedSender<WsCommand>>,
    visit: Option<VoiceVisit>,
) -> VoiceSession {
    VoiceSession {
        channel_id,
        stop_tx: audio.stop_tx,
        muted: audio.muted,
        deafened: audio.deafened,
        gain_map: audio.gain_map,
        roster_map: audio.roster_map,
        inbound_loss: audio.inbound_loss,
        voice_zones: Arc::new(Mutex::new(std::collections::HashMap::new())),
        my_position: Arc::new(Mutex::new(std::collections::HashMap::new())),
        room,
        active_clip: audio.active_clip,
        opus_rate: audio.opus_rate,
        carrier,
        visit,
    }
}

fn start_voice(
    channel_id: String,
    ws_tx: tokio::sync::mpsc::UnboundedSender<WsCommand>,
    state: &AppState,
    app: AppHandle,
) -> Result<(), String> {
    let mut audio = start_audio(state, &app)?;
    let room = Arc::new(Mutex::new(None));
    let join = WsCommand::JoinVoice(Box::new(join_request(&channel_id, &room, &mut audio)?));
    *state.voice.lock().unwrap() = Some(session_of(
        channel_id,
        audio,
        room,
        Some(ws_tx.clone()),
        None,
    ));
    if ws_tx.send(join).is_err() {
        if let Some(session) = state.voice.lock().unwrap().take() {
            let _ = session.stop_tx.send(());
        }
        return Err("WS closed".to_string());
    }
    Ok(())
}

/// Ends a session without a goodbye over the wire, for a teardown that has
/// already dropped the connection it would use (an account switch).
pub(crate) fn discard(session: VoiceSession) {
    let _ = session.stop_tx.send(());
    if let Some(VoiceVisit { task, .. }) = &session.visit {
        task.abort();
    }
}

/// Opens the audio devices on a thread of its own and starts the pipeline.
fn start_audio(state: &AppState, app: &AppHandle) -> Result<Audio, String> {
    type Ready = Result<Audio, String>;
    let (ready_tx, ready_rx) = std::sync::mpsc::channel::<Ready>();
    let (stop_tx, stop_rx) = std::sync::mpsc::channel::<()>();

    let speaking_app = app.clone();
    let app_for_level = app.clone();
    let app_for_whisper = app.clone();
    let silenced = state.voice_silenced.clone();
    let thread_stop = stop_tx;

    std::thread::spawn(move || {
        let rt = match tokio::runtime::Runtime::new() {
            Ok(r) => r,
            Err(e) => {
                let _ = ready_tx.send(Err(format!("Runtime: {e}")));
                return;
            }
        };

        rt.block_on(async move {
            let saved = load_voice_settings();
            let vsettings = wavvon_voice::VoiceSettings {
                input_device: saved.input_device,
                output_device: saved.output_device,
                vad_threshold: saved.vad_threshold,
                audio_profile: match saved.audio_profile.as_deref() {
                    Some("music") => wavvon_voice::AudioProfile::Music,
                    Some("custom") => wavvon_voice::AudioProfile::Custom,
                    _ => wavvon_voice::AudioProfile::Standard,
                },
                custom_bitrate: saved.custom_bitrate,
                custom_app: saved.custom_app,
                custom_noise_suppress: saved.custom_noise_suppress,
                custom_vad: saved.custom_vad,
                custom_vad_threshold: saved.custom_vad_threshold,
                custom_channels: saved.custom_channels,
                custom_complexity: saved.custom_complexity,
                silenced,
            };
            eprintln!("voice: opening audio devices");
            let mut pipeline =
                match wavvon_voice::AudioPipeline::start_p2p_with_settings(vsettings).await {
                    Ok(p) => p,
                    Err(e) => {
                        eprintln!("voice: audio devices failed: {e:#}");
                        let _ = ready_tx.send(Err(format!("Audio: {e}")));
                        return;
                    }
                };
            eprintln!("voice: audio devices open");

            let opus_out = pipeline.opus_out.take();

            let _ = ready_tx.send(Ok(Audio {
                stop_tx: thread_stop,
                muted: pipeline.muted.clone(),
                deafened: pipeline.deafened.clone(),
                gain_map: pipeline.gain_map.clone(),
                roster_map: pipeline.roster_map.clone(),
                inbound_loss: pipeline.inbound_loss.clone(),
                active_clip: pipeline.active_clip.clone(),
                opus_rate: pipeline.opus_rate,
                frames_in: pipeline.frames_in.clone(),
                rt: tokio::runtime::Handle::current(),
                opus_out,
            }));

            let speaking_rx = pipeline.speaking_rx.take();
            let speaking_task = tokio::spawn(async move {
                let Some(mut rx) = speaking_rx else { return };
                while let Some(speaking) = rx.recv().await {
                    let _ = speaking_app.emit(
                        "voice-self-speaking",
                        serde_json::json!({ "speaking": speaking }),
                    );
                }
            });

            let level_rx = pipeline.level_rx.take();
            let level_app = app_for_level;
            let level_task = tokio::spawn(async move {
                let Some(mut rx) = level_rx else { return };
                while let Some(level) = rx.recv().await {
                    let _ = level_app.emit("mic-level", level);
                }
            });

            let whisper_rx = pipeline.whisper_rx.take();
            let whisper_app = app_for_whisper;
            let whisper_roster = pipeline.roster_map.clone();
            let whisper_task = tokio::spawn(async move {
                let Some(mut rx) = whisper_rx else { return };
                while let Some((sender_id, is_whisper)) = rx.recv().await {
                    let pubkey = {
                        let rm = whisper_roster.read().await;
                        rm.get(&sender_id).cloned().unwrap_or_default()
                    };
                    if !pubkey.is_empty() {
                        let _ = whisper_app.emit(
                            "voice-whisper-receiving",
                            serde_json::json!({
                                "sender_pubkey": pubkey,
                                "is_whisper": is_whisper,
                            }),
                        );
                    }
                }
            });

            let _ = tokio::task::spawn_blocking(move || stop_rx.recv()).await;
            speaking_task.abort();
            level_task.abort();
            whisper_task.abort();
            pipeline.stop().await;
        });
    });

    ready_rx
        .recv()
        .map_err(|_| "Voice thread died".to_string())?
}

#[tauri::command]
pub(crate) fn voice_set_muted(muted: bool, state: State<'_, AppState>) -> Result<(), String> {
    use std::sync::atomic::Ordering;
    if let Some(s) = state.voice.lock().unwrap().as_ref() {
        s.muted.store(muted, Ordering::Relaxed);
    }
    Ok(())
}

/// Who you blocked: you hear nothing from them in voice.
#[tauri::command]
pub(crate) fn voice_set_silenced(pubkeys: Vec<String>, state: State<'_, AppState>) {
    if let Ok(mut s) = state.voice_silenced.write() {
        *s = pubkeys.into_iter().collect();
    }
}

#[tauri::command]
pub(crate) fn voice_set_deafened(deafened: bool, state: State<'_, AppState>) -> Result<(), String> {
    use std::sync::atomic::Ordering;
    if let Some(s) = state.voice.lock().unwrap().as_ref() {
        s.deafened.store(deafened, Ordering::Relaxed);
        if deafened {
            s.muted.store(true, Ordering::Relaxed);
        }
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn voice_leave(state: State<'_, AppState>) -> Result<(), String> {
    let session = state.voice.lock().unwrap().take();
    let Some(s) = session else {
        return Ok(());
    };
    let _ = s.stop_tx.send(());
    // A room the SDK carries leaves by itself, and its socket (the hub's,
    // or a visitor's own) is handed back or closed with it. One that is still
    // joining has no handle yet: the join finds its session gone and leaves.
    let room = s.room.lock().ok().and_then(|mut room| room.take());
    if let Some(room) = room {
        if let Err(e) = room.leave().await {
            eprintln!("voice: could not leave the room: {e}");
        }
    }
    // The visitor connection is the whole of our presence on the owning hub,
    // so it goes too — once the leave has had a moment to go out.
    if let Some(VoiceVisit { task, client }) = s.visit {
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(500)).await;
            task.abort();
            drop(client);
        });
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn list_audio_devices() -> Result<AudioDeviceList, String> {
    let inputs = wavvon_voice::devices::list_input_devices().map_err(|e| format!("inputs: {e}"))?;
    let outputs =
        wavvon_voice::devices::list_output_devices().map_err(|e| format!("outputs: {e}"))?;
    Ok(AudioDeviceList { inputs, outputs })
}

#[tauri::command]
pub(crate) fn set_voice_gain(
    public_key: String,
    gain: f32,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let gain = gain.clamp(0.0, 2.0);
    let mut stored = load_voice_gains();
    if (gain - 1.0f32).abs() < 0.001 {
        stored.remove(&public_key);
    } else {
        stored.insert(public_key.clone(), gain);
    }
    save_voice_gains_to_disk(&stored);

    let session_data = {
        let lock = state.voice.lock().unwrap();
        lock.as_ref()
            .map(|s| (s.roster_map.clone(), s.gain_map.clone()))
    };
    if let Some((roster_map, gain_map)) = session_data {
        let pk = public_key.clone();
        tokio::spawn(async move {
            let rm = roster_map.read().await;
            for (&sid, pubkey) in rm.iter() {
                if pubkey == &pk {
                    let mut gm = gain_map.write().await;
                    gm.insert(sid, gain);
                    break;
                }
            }
        });
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn send_hub_ws_raw(payload: String, state: State<'_, AppState>) -> Result<(), String> {
    let tx = active_ws_tx(&state)?;
    tx.send(WsCommand::Raw(payload))
        .map_err(|_| "WS closed".to_string())
}

/// Send a raw WS payload to one specific hub session (not the active one) —
/// used to re-apply presence to a hub that just (re)connected.
#[tauri::command]
pub(crate) fn send_hub_ws_raw_to(
    hub_id: String,
    payload: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let tx = {
        let hubs = state.hubs.lock().unwrap();
        let s = hubs.get(&hub_id).ok_or("Hub not connected")?;
        s.ws_tx.clone()
    };
    tx.send(WsCommand::Raw(payload))
        .map_err(|_| "WS closed".to_string())
}

/// Send a raw WS payload to every connected hub session — presence is
/// global across hubs, so the status picker broadcasts.
#[tauri::command]
pub(crate) fn send_all_hubs_ws_raw(
    payload: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let txs: Vec<_> = {
        let hubs = state.hubs.lock().unwrap();
        hubs.values().map(|s| s.ws_tx.clone()).collect()
    };
    for tx in txs {
        // A closed session shouldn't stop the rest — its task is ending anyway.
        let _ = tx.send(WsCommand::Raw(payload.clone()));
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn mic_test_start(state: State<'_, AppState>, app: AppHandle) -> Result<(), String> {
    if state.voice.lock().unwrap().is_some() {
        return Err("Leave the voice channel before testing the mic".to_string());
    }

    let (ready_tx, ready_rx) = std::sync::mpsc::channel::<Result<(), String>>();
    let (stop_tx, stop_rx) = std::sync::mpsc::channel::<()>();
    let level_app = app.clone();

    std::thread::spawn(move || {
        let rt = match tokio::runtime::Runtime::new() {
            Ok(r) => r,
            Err(e) => {
                let _ = ready_tx.send(Err(format!("Runtime: {e}")));
                return;
            }
        };
        rt.block_on(async move {
            let saved = load_voice_settings();
            let vsettings = wavvon_voice::VoiceSettings {
                input_device: saved.input_device,
                output_device: saved.output_device,
                vad_threshold: saved.vad_threshold,
                audio_profile: match saved.audio_profile.as_deref() {
                    Some("music") => wavvon_voice::AudioProfile::Music,
                    Some("custom") => wavvon_voice::AudioProfile::Custom,
                    _ => wavvon_voice::AudioProfile::Standard,
                },
                custom_bitrate: saved.custom_bitrate,
                custom_app: saved.custom_app,
                custom_noise_suppress: saved.custom_noise_suppress,
                custom_vad: saved.custom_vad,
                custom_vad_threshold: saved.custom_vad_threshold,
                custom_channels: saved.custom_channels,
                custom_complexity: saved.custom_complexity,
                silenced: Default::default(),
            };
            let mut pipeline =
                match wavvon_voice::AudioPipeline::start_loopback_with_settings(vsettings).await {
                    Ok(p) => p,
                    Err(e) => {
                        let _ = ready_tx.send(Err(format!("Audio: {e}")));
                        return;
                    }
                };
            let _ = ready_tx.send(Ok(()));

            let level_rx = pipeline.level_rx.take();
            let level_task = tokio::spawn(async move {
                let Some(mut rx) = level_rx else { return };
                while let Some(level) = rx.recv().await {
                    let _ = level_app.emit("mic-level", level);
                }
            });

            let _ = tokio::task::spawn_blocking(move || stop_rx.recv()).await;
            level_task.abort();
            pipeline.stop().await;
        });
    });

    ready_rx
        .recv()
        .map_err(|_| "Mic test thread died".to_string())??;

    *state.voice.lock().unwrap() = Some(VoiceSession {
        channel_id: "__mic_test__".to_string(),
        stop_tx,
        muted: std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false)),
        deafened: std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false)),
        gain_map: std::sync::Arc::new(tokio::sync::RwLock::new(std::collections::HashMap::new())),
        roster_map: std::sync::Arc::new(tokio::sync::RwLock::new(std::collections::HashMap::new())),
        inbound_loss: std::sync::Arc::new(tokio::sync::RwLock::new(
            std::collections::HashMap::new(),
        )),
        voice_zones: std::sync::Arc::new(std::sync::Mutex::new(std::collections::HashMap::new())),
        my_position: std::sync::Arc::new(std::sync::Mutex::new(std::collections::HashMap::new())),
        // Mic test is a loopback pipeline, not a real voice session: there is
        // no room and no carrier.
        room: std::sync::Arc::new(Mutex::new(None)),
        active_clip: std::sync::Arc::new(std::sync::Mutex::new(None)),
        opus_rate: 48_000,
        carrier: None,
        visit: None,
    });

    Ok(())
}

#[tauri::command]
pub(crate) fn mic_test_stop(state: State<'_, AppState>) -> Result<(), String> {
    let session = state.voice.lock().unwrap().take();
    if let Some(s) = session {
        if s.channel_id == "__mic_test__" {
            let _ = s.stop_tx.send(());
            return Ok(());
        } else {
            *state.voice.lock().unwrap() = Some(s);
            return Err("No mic test in progress".to_string());
        }
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn voice_channel_participants(
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = crate::state::active_api(&state)?;
    hub.op_json::<serde_json::Value, _, _, _, _>(|api| async move {
        api.list_voice_participants().send().await
    })
    .await
}

/// The room the SDK carries, if the session has one by now.
fn current_room(state: &AppState) -> Option<Voice> {
    let voice = state.voice.lock().ok()?;
    let room = voice.as_ref()?.room.lock().ok()?;
    room.clone()
}

/// The floor in a room with a talk-power threshold: `raise` and `lower` your
/// own hand (or, with `moderation.mute`, someone's: `lower` with their key),
/// `grant` someone the floor, `list` who has a hand up. Asked about the room
/// we are in, it goes to the hub that room lives on (a visit's owner).
#[tauri::command]
pub(crate) async fn voice_floor(
    channel_id: String,
    action: String,
    public_key: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<String>, String> {
    let target = || public_key.clone().ok_or("public_key required".to_string());
    let room = current_room(&state).filter(|room| room.channel_id() == channel_id);
    let result = if let Some(room) = room {
        match action.as_str() {
            "raise" => room.raise_hand().await.map(|()| Vec::new()),
            "lower" => room.lower_hand(&target()?).await.map(|()| Vec::new()),
            "grant" => room.grant_talk(&target()?).await.map(|()| Vec::new()),
            "list" => room.raised_hands().await,
            other => return Err(format!("unknown floor action: {other}")),
        }
    } else {
        let client = crate::state::active_api(&state)?.client().clone();
        match action.as_str() {
            "raise" => client.raise_hand(&channel_id).await.map(|()| Vec::new()),
            "lower" => client
                .lower_hand(&channel_id, &target()?)
                .await
                .map(|()| Vec::new()),
            "grant" => client
                .grant_talk(&channel_id, &target()?)
                .await
                .map(|()| Vec::new()),
            "list" => client.raised_hands(&channel_id).await,
            other => return Err(format!("unknown floor action: {other}")),
        }
    };
    result.map_err(|e| e.to_string())
}

#[derive(Default, serde::Serialize, serde::Deserialize)]
pub(crate) struct VoicePins {
    public_keys: Vec<String>,
    /// Your own `voice.stage` in this channel.
    can_pin: bool,
}

/// The room's stage (`voice.pins`), the same for everyone in it: `pin` and
/// `unpin` someone (`voice.stage`, or `unpin` yourself), `list` who is on it.
#[tauri::command]
pub(crate) async fn voice_pins(
    channel_id: String,
    action: String,
    public_key: Option<String>,
    state: State<'_, AppState>,
) -> Result<VoicePins, String> {
    let target = || public_key.clone().ok_or("public_key required".to_string());
    let room = current_room(&state).filter(|room| room.channel_id() == channel_id);
    let listed = if let Some(room) = room {
        match action.as_str() {
            "pin" => room.pin(&target()?).await.map(|()| None),
            "unpin" => room.unpin(&target()?).await.map(|()| None),
            "list" => room.list_pins().await.map(Some),
            other => return Err(format!("unknown pin action: {other}")),
        }
    } else {
        let client = crate::state::active_api(&state)?.client().clone();
        match action.as_str() {
            "pin" => client
                .pin_voice(&channel_id, &target()?)
                .await
                .map(|()| None),
            "unpin" => client
                .unpin_voice(&channel_id, &target()?)
                .await
                .map(|()| None),
            "list" => client.list_voice_pins(&channel_id).await.map(Some),
            other => return Err(format!("unknown pin action: {other}")),
        }
    }
    .map_err(|e| e.to_string())?;
    Ok(listed.map_or_else(VoicePins::default, |pins| VoicePins {
        public_keys: pins.public_keys,
        can_pin: pins.can_pin,
    }))
}

// ---------------------------------------------------------------------------
// Whisper lists
// ---------------------------------------------------------------------------

fn whisper_lists_path(hub_id: &str) -> Result<std::path::PathBuf, String> {
    Ok(crate::accounts::wavvon_dir()?.join(format!("whisper_lists_{hub_id}.json")))
}

#[derive(serde::Deserialize)]
pub(crate) struct WhisperTargetParam {
    #[serde(rename = "type")]
    target_type: String,
    id: String,
}

#[tauri::command]
pub(crate) async fn start_whisper(
    targets: Vec<WhisperTargetParam>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    if let Some(room) = current_room(&state) {
        let targets: Vec<wavvon_sdk::voice::WhisperTarget> = targets
            .into_iter()
            .map(|t| wavvon_sdk::voice::WhisperTarget {
                kind: t.target_type,
                id: t.id,
            })
            .collect();
        return room
            .start_whisper(&targets)
            .await
            .map_err(|e| e.to_string());
    }
    let payload = serde_json::json!({
        "type": "voice_whisper_start",
        "targets": targets.iter().map(|t| serde_json::json!({ "type": t.target_type, "id": t.id })).collect::<Vec<_>>(),
    });
    let tx = active_ws_tx(&state)?;
    let _ = tx.send(WsCommand::Raw(serde_json::to_string(&payload).unwrap()));
    Ok(())
}

#[tauri::command]
pub(crate) async fn stop_whisper(state: State<'_, AppState>) -> Result<(), String> {
    if let Some(room) = current_room(&state) {
        return room.stop_whisper().await.map_err(|e| e.to_string());
    }
    let tx = active_ws_tx(&state)?;
    let _ = tx.send(WsCommand::Raw(
        r#"{"type":"voice_whisper_stop"}"#.to_string(),
    ));
    Ok(())
}

#[tauri::command]
pub(crate) fn load_whisper_lists(hub_id: String) -> Result<serde_json::Value, String> {
    let path = whisper_lists_path(&hub_id)?;
    if !path.exists() {
        return Ok(serde_json::json!([]));
    }
    let text = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    serde_json::from_str(&text).map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn save_whisper_lists(hub_id: String, lists: serde_json::Value) -> Result<(), String> {
    let path = whisper_lists_path(&hub_id)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).ok();
    }
    let text = serde_json::to_string(&lists).map_err(|e| e.to_string())?;
    std::fs::write(&path, text).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------------------
// Room map (proximity-voice.md): the zone messages. The SDK's room sends them
// on the socket it lives on, the allied hub's voice-only one while visiting.
// ---------------------------------------------------------------------------

/// The hub checks `channels.manage` for both of these; the client only asks.
#[tauri::command]
pub(crate) async fn voice_room_map_enable(
    attenuation: serde_json::Value,
    state: State<'_, AppState>,
) -> Result<(), String> {
    if let Some(room) = current_room(&state) {
        return room
            .create_zone(
                &random_uuid(),
                "room",
                "2d",
                attenuation,
                "any_channel_member",
            )
            .await
            .map_err(|e| e.to_string());
    }
    Err("Not in voice".to_string())
}

#[tauri::command]
pub(crate) async fn voice_room_map_disable(
    zone_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    if let Some(room) = current_room(&state) {
        return room.destroy_zone(&zone_id).await.map_err(|e| e.to_string());
    }
    Err("Not in voice".to_string())
}

/// Our own place on the map: what the attenuation measures every other
/// voice from, and what the room is told.
#[tauri::command]
pub(crate) fn voice_room_map_move(
    zone_id: String,
    position: Vec<f64>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    {
        let voice = state.voice.lock().unwrap();
        if let Some(s) = voice.as_ref() {
            s.my_position
                .lock()
                .unwrap()
                .insert(zone_id.clone(), position.clone());
            crate::ws::recompute_proximity_gains(
                &s.voice_zones,
                &s.my_position,
                &s.roster_map,
                &s.gain_map,
                &crate::local_store::load_voice_gains(),
            );
        }
    }
    if let Some(room) = current_room(&state) {
        return room
            .set_position(&zone_id, &position)
            .map_err(|e| e.to_string());
    }
    // No room yet: the place is kept locally and the room is told on join.
    Ok(())
}

/// The hub refused a move: put our own place, for the attenuation, back where
/// the hub last accepted it (None forgets it), without sending anything.
#[tauri::command]
pub(crate) fn voice_room_map_restore(
    zone_id: String,
    position: Option<Vec<f64>>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let voice = state.voice.lock().unwrap();
    let Some(s) = voice.as_ref() else {
        return Ok(());
    };
    {
        let mut mine = s.my_position.lock().unwrap();
        match position {
            Some(p) => mine.insert(zone_id, p),
            None => mine.remove(&zone_id),
        };
    }
    crate::ws::recompute_proximity_gains(
        &s.voice_zones,
        &s.my_position,
        &s.roster_map,
        &s.gain_map,
        &crate::local_store::load_voice_gains(),
    );
    Ok(())
}
