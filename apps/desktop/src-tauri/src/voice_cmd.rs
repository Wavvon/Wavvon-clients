use crate::http::SendRetrying;
use crate::local_store::{load_voice_gains, load_voice_settings, save_voice_gains_to_disk};
use crate::state::{active_ws_tx, AppState, VoiceSession, VoiceVisit, WsCommand};
use crate::types::AudioDeviceList;
use crate::voice_room::{Emit, JoinRequest};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, State};
use wavvon_sdk::voice::{Voice, VoiceOptions};
use wavvon_voice::{InFrame, LegacyHandles, LegacyLink, OutFrame};

/// What carries a room's signalling, keys and packets.
#[derive(Clone, Copy, PartialEq)]
enum Carrier {
    /// `wavvon-sdk`: an identity the hub seats as itself.
    Sdk,
    /// The shell's own, for every identity the SDK cannot yet carry: a
    /// paired device, or one seated as its master (see `wavvon_voice::legacy`).
    Legacy,
}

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
    /// Where a carrier delivers what it opened.
    frames_in: tokio::sync::mpsc::UnboundedSender<InFrame>,
    /// The audio thread's runtime: sealing and sending run there.
    rt: tokio::runtime::Handle,
    /// What the pipeline encodes, for the SDK carrier to take.
    opus_out: Option<tokio::sync::mpsc::UnboundedReceiver<OutFrame>>,
    legacy: Option<LegacyHandles>,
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

    let (active_id, ws_tx) = {
        let active_id = state
            .active_hub
            .lock()
            .unwrap()
            .clone()
            .ok_or("No active hub")?;
        let hubs = state.hubs.lock().unwrap();
        let s = hubs.get(&active_id).ok_or("Hub not connected")?;
        (active_id, s.ws_tx.clone())
    };
    let carrier = carrier_for(&crate::auth_creds::load_active_credentials()?);
    start_voice(channel_id, active_id, ws_tx, None, carrier, &state, app)
}

fn carrier_for(creds: &crate::auth_creds::AuthCredentials) -> Carrier {
    if creds.voice_needs_own_carrier() {
        Carrier::Legacy
    } else {
        Carrier::Sdk
    }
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
    let (hub_url, token) = crate::state::active_session(&state)?;
    let resp = crate::http::send_ok(
        state
            .http_client
            .post(format!("{hub_url}/alliances/{alliance_id}/voice-grant"))
            .bearer_auth(&token)
            .json(&serde_json::json!({ "channel_id": channel_id })),
    )
    .await?;
    resp.json().await.map_err(|e| format!("Invalid grant: {e}"))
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
    let info: serde_json::Value = client
        .get(format!("{owner_url}/info"))
        .send_retrying()
        .await
        .map_err(|e| format!("Failed: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Invalid /info: {e}"))?;
    let supports = info["capabilities"]
        .as_array()
        .is_some_and(|caps| caps.iter().any(|c| c == "voice.alliance"));
    if !supports {
        return Err("owner_hub_no_alliance_voice".to_string());
    }

    let creds = crate::auth_creds::load_active_credentials()?;
    let visit_id = format!("alliance-visit:{owner_url}");
    match carrier_for(&creds) {
        Carrier::Sdk => {
            let store = crate::dm_store::active()?;
            let visitor = creds
                .visitor_client(&owner_url, &minted, &client, store)
                .await?;
            let mut audio = start_audio(Carrier::Sdk, None, &state, &app)?;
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
                visit_id.clone(),
                audio,
                room,
                Some(VoiceVisit::Sdk {
                    task,
                    client: visitor,
                }),
            ));
        }
        Carrier::Legacy => {
            let outcome = creds
                .authenticate(
                    &owner_url,
                    &client,
                    crate::auth_creds::LoginOptions {
                        alliance_voice_grant: minted.get("grant"),
                        ..Default::default()
                    },
                )
                .await?;

            // Before the socket: a key offer can arrive the moment we join, and
            // whoever sends it needs our DH key readable *here*. Not best-effort — a
            // room we can talk into and hear nothing from is worse than a refusal.
            crate::dm::publish_dh_key_to(
                &client,
                &owner_url,
                &outcome.token,
                &outcome.canonical_pubkey,
            )
            .await?;

            let (ws_tx, task) = crate::ws::spawn_ws_task(
                visit_id.clone(),
                owner_url,
                outcome.token,
                outcome.canonical_pubkey,
                app.clone(),
            )
            .await?;
            let abort = task.abort_handle();
            let visit = VoiceVisit::Legacy {
                ws_tx: ws_tx.clone(),
                task,
            };
            if let Err(e) = start_voice(
                channel_id,
                visit_id.clone(),
                ws_tx,
                Some(visit),
                Carrier::Legacy,
                &state,
                app,
            ) {
                abort.abort();
                return Err(e);
            }
        }
    }
    Ok(visit_id)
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
    hub_id: String,
    audio: Audio,
    room: Arc<Mutex<Option<Voice>>>,
    visit: Option<VoiceVisit>,
) -> VoiceSession {
    VoiceSession {
        channel_id,
        hub_id,
        stop_tx: audio.stop_tx,
        muted: audio.muted,
        deafened: audio.deafened,
        gain_map: audio.gain_map,
        roster_map: audio.roster_map,
        inbound_loss: audio.inbound_loss,
        voice_zones: Arc::new(Mutex::new(std::collections::HashMap::new())),
        my_position: Arc::new(Mutex::new(std::collections::HashMap::new())),
        room,
        legacy: audio.legacy,
        active_clip: audio.active_clip,
        opus_rate: audio.opus_rate,
        visit,
    }
}

fn start_voice(
    channel_id: String,
    hub_id: String,
    ws_tx: tokio::sync::mpsc::UnboundedSender<WsCommand>,
    visit: Option<VoiceVisit>,
    carrier: Carrier,
    state: &AppState,
    app: AppHandle,
) -> Result<(), String> {
    // The paired-device carrier reports speaking from the detector's edges,
    // on the socket the room lives on; the SDK reports it from what it sends.
    let speaking_ws = (carrier == Carrier::Legacy).then(|| (ws_tx.clone(), channel_id.clone()));
    let mut audio = start_audio(carrier, speaking_ws, state, &app)?;
    let room = Arc::new(Mutex::new(None));
    let join = match carrier {
        Carrier::Sdk => {
            WsCommand::JoinVoice(Box::new(join_request(&channel_id, &room, &mut audio)?))
        }
        Carrier::Legacy => WsCommand::VoiceJoin {
            channel_id: channel_id.clone(),
        },
    };
    *state.voice.lock().unwrap() = Some(session_of(channel_id, hub_id, audio, room, visit));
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
    if let Some(VoiceVisit::Sdk { task, .. }) = &session.visit {
        task.abort();
    }
}

/// Opens the audio devices on a thread of its own and starts the pipeline.
/// `speaking_ws`: where to report the detector's speaking edges (the
/// paired-device carrier only).
fn start_audio(
    carrier: Carrier,
    speaking_ws: Option<(tokio::sync::mpsc::UnboundedSender<WsCommand>, String)>,
    state: &AppState,
    app: &AppHandle,
) -> Result<Audio, String> {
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
                // The SDK seals exactly one 20 ms frame per packet.
                custom_frame_ms: match carrier {
                    Carrier::Sdk => Some(20),
                    Carrier::Legacy => saved.custom_frame_ms,
                },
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

            let mut opus_out = pipeline.opus_out.take();
            let legacy_link = match carrier {
                Carrier::Legacy => {
                    let Some(out) = opus_out.take() else {
                        let _ = ready_tx.send(Err("audio pipeline has no output".to_string()));
                        return;
                    };
                    let link = LegacyLink::start(
                        out,
                        pipeline.frames_in.clone(),
                        pipeline.roster_map.clone(),
                    );
                    // Our own voice sender key (key_id = 1), before the room
                    // exists: the ws layer's voice_joined handler reads it back to
                    // build the initial key offer (voice-transport-v2.md "Join").
                    link.handles()
                        .voice_keys
                        .write()
                        .await
                        .set_own(crate::voice_keys::generate_sender_key(1));
                    Some(link)
                }
                Carrier::Sdk => None,
            };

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
                legacy: legacy_link.as_ref().map(LegacyLink::handles),
            }));

            let speaking_rx = pipeline.speaking_rx.take();
            let speaking_task = tokio::spawn(async move {
                let Some(mut rx) = speaking_rx else { return };
                while let Some(speaking) = rx.recv().await {
                    if let Some((ws, channel_id)) = &speaking_ws {
                        let _ = ws.send(WsCommand::VoiceSpeaking {
                            channel_id: channel_id.clone(),
                            speaking,
                        });
                    }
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
            if let Some(link) = legacy_link {
                link.stop();
            }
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
    match s.visit {
        // The visitor connection is the whole of our presence on the owning
        // hub, so it goes too — once the leave has had a moment to go out.
        Some(VoiceVisit::Sdk { task, client }) => {
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(500)).await;
                task.abort();
                drop(client);
            });
        }
        Some(VoiceVisit::Legacy { ws_tx, task }) => {
            let _ = ws_tx.send(WsCommand::VoiceLeave {
                channel_id: s.channel_id,
            });
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(500)).await;
                task.abort();
            });
        }
        None if s.legacy.is_some() => {
            let hubs = state.hubs.lock().unwrap();
            if let Some(hub) = hubs.get(&s.hub_id) {
                let _ = hub.ws_tx.send(WsCommand::VoiceLeave {
                    channel_id: s.channel_id,
                });
            }
        }
        None => {}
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
                custom_frame_ms: saved.custom_frame_ms,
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
        hub_id: String::new(),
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
        legacy: None,
        active_clip: std::sync::Arc::new(std::sync::Mutex::new(None)),
        opus_rate: 48_000,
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
) -> Result<std::collections::HashMap<String, Vec<crate::types::VoiceParticipantInfo>>, String> {
    let (hub_url, token) = crate::state::active_session(&state)?;
    crate::http::send_json(
        state
            .http_client
            .get(format!("{hub_url}/voice/participants"))
            .bearer_auth(&token),
    )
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
        let (hub_url, _) = crate::state::active_session(&state)?;
        let client = crate::hub_session::session_client(&state, &hub_url).await?;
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
        let (hub_url, _) = crate::state::active_session(&state)?;
        let client = crate::hub_session::session_client(&state, &hub_url).await?;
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
// on the socket it lives on; a paired device's sends them on the shell's, the
// allied hub's voice-only one while visiting.
// ---------------------------------------------------------------------------

fn send_on_voice_socket(state: &AppState, payload: serde_json::Value) -> Result<(), String> {
    let voice = state.voice.lock().unwrap();
    let s = voice.as_ref().ok_or("Not in voice")?;
    let tx = match &s.visit {
        Some(VoiceVisit::Legacy { ws_tx, .. }) => ws_tx.clone(),
        _ => state
            .hubs
            .lock()
            .unwrap()
            .get(&s.hub_id)
            .map(|h| h.ws_tx.clone())
            .ok_or("No session for the voice hub")?,
    };
    tx.send(WsCommand::Raw(payload.to_string()))
        .map_err(|_| "WS closed".to_string())
}

/// The hub checks `channels.manage` for both of these; the client only asks.
#[tauri::command]
pub(crate) async fn voice_room_map_enable(
    attenuation: serde_json::Value,
    state: State<'_, AppState>,
) -> Result<(), String> {
    if let Some(room) = current_room(&state) {
        return room
            .create_zone(
                &crate::dm::random_uuid(),
                "room",
                "2d",
                attenuation,
                "any_channel_member",
            )
            .await
            .map_err(|e| e.to_string());
    }
    send_on_voice_socket(
        &state,
        serde_json::json!({
            "type": "voice_zone_create",
            "zone_id": crate::dm::random_uuid(),
            "name": "room",
            "coordinate_system": "2d",
            "attenuation": attenuation,
            "auth_mode": "any_channel_member",
        }),
    )
}

#[tauri::command]
pub(crate) async fn voice_room_map_disable(
    zone_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    if let Some(room) = current_room(&state) {
        return room.destroy_zone(&zone_id).await.map_err(|e| e.to_string());
    }
    send_on_voice_socket(
        &state,
        serde_json::json!({ "type": "voice_zone_destroy", "zone_id": zone_id }),
    )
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
    send_on_voice_socket(
        &state,
        serde_json::json!({ "type": "voice_position_update", "zone_id": zone_id, "position": position }),
    )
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
