use crate::local_store::load_voice_gains;
use crate::state::{AppState, ConnStats, WsCommand, ZoneInfo};
use crate::types::AttenuationConfigInfo;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::mpsc;
use tokio::task::JoinHandle;
use wavvon_sdk::events::ChatMessage;
use wavvon_sdk::voice::VoiceOptions;
use wavvon_sdk::{AuthSession, ClientMessage, Event, EventSender, EventStream, EventsOptions};

use crate::voice_room::{Emit, RoomRun};

type RtcAnswerSlot =
    std::sync::Arc<std::sync::Mutex<Option<tokio::sync::oneshot::Sender<Result<String, String>>>>>;

/// How often the socket probes its round trip; the same two seconds the web
/// client uses, so the readouts are comparable.
const PING_EVERY: std::time::Duration = std::time::Duration::from_secs(2);

/// How long a new socket may take to greet before the hub counts as
/// unreachable.
const OPEN_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(10);

/// Voice over WebRTC (voice-transport-v3.md): offer on this hub's socket with
/// the `voice_token`, wait for the receive loop to hand over the answer.
async fn connect_webrtc(
    hub_url: &str,
    voice_token: &str,
    cmd_tx: &mpsc::UnboundedSender<WsCommand>,
    slot: &RtcAnswerSlot,
) -> anyhow::Result<wavvon_voice::transport::VoiceTransport> {
    let host = url::Url::parse(hub_url)?
        .host_str()
        .map(str::to_string)
        .ok_or_else(|| anyhow::anyhow!("hub URL has no host"))?;
    let (offer, sdp) = wavvon_voice::transport::RtcOffer::new(&host).await?;
    let (tx, rx) = tokio::sync::oneshot::channel();
    *slot.lock().unwrap() = Some(tx);
    let message =
        serde_json::json!({ "type": "voice_rtc_offer", "token": voice_token, "sdp": sdp });
    cmd_tx
        .send(WsCommand::Raw(message.to_string()))
        .map_err(|_| anyhow::anyhow!("hub socket closed"))?;
    let answer = tokio::time::timeout(std::time::Duration::from_secs(10), rx)
        .await
        .map_err(|_| anyhow::anyhow!("no voice_rtc_answer within 10s"))?
        .map_err(|_| anyhow::anyhow!("hub socket closed"))?
        .map_err(|e| anyhow::anyhow!("voice_rtc_offer refused: {e}"))?;
    offer.accept(&answer)
}

/// The frame a `WsCommand` stands for. `Raw` carries JSON the caller built
/// (voice signalling, app messages); one that is not JSON is the caller's
/// bug and is said so rather than sent.
fn frame_of(cmd: WsCommand) -> Option<serde_json::Value> {
    let typed = match cmd {
        WsCommand::Subscribe(channel_id) => ClientMessage::Subscribe { channel_id },
        WsCommand::Unsubscribe(channel_id) => ClientMessage::Unsubscribe { channel_id },
        // Run by the loop, which holds the stream the room takes.
        WsCommand::JoinVoice(_) => return None,
        WsCommand::VoiceJoin { channel_id } => ClientMessage::VoiceJoin { channel_id },
        WsCommand::VoiceLeave { channel_id } => ClientMessage::VoiceLeave { channel_id },
        WsCommand::VoiceSpeaking {
            channel_id,
            speaking,
        } => ClientMessage::VoiceSpeaking {
            channel_id,
            speaking,
        },
        WsCommand::VoiceKeyOffer {
            channel_id,
            bundles,
        } => ClientMessage::VoiceKeyOffer {
            channel_id,
            bundles: bundles
                .into_iter()
                .map(|b| wavvon_sdk::events::VoiceKeyBundle {
                    recipient_pubkey: b.recipient_pubkey,
                    ciphertext_hex: b.ciphertext_hex,
                    nonce_hex: b.nonce_hex,
                })
                .collect(),
        },
        WsCommand::Typing { channel_id, typing } => ClientMessage::Typing { channel_id, typing },
        WsCommand::DmTyping {
            conversation_id,
            typing,
        } => ClientMessage::DmTyping {
            conversation_id,
            typing,
        },
        WsCommand::Raw(raw) => {
            return match serde_json::from_str(&raw) {
                Ok(v) => Some(v),
                Err(e) => {
                    eprintln!("WS: dropped an outgoing frame that is not JSON: {e}");
                    None
                }
            };
        }
    };
    match serde_json::to_value(&typed) {
        Ok(v) => Some(v),
        Err(e) => {
            eprintln!("WS: could not encode an outgoing frame: {e}");
            None
        }
    }
}

/// Opens the hub socket on the SDK's event stream and forwards what comes
/// off it to the webview, under the event names and payloads the frontend
/// listens to. The SDK reconnects on its own and logs in again when the
/// token is refused; the shell hears about both through `hub-ws-status`.
pub(crate) async fn spawn_ws_task(
    hub_id: String,
    hub_url: String,
    token: String,
    canonical_pubkey: String,
    app: AppHandle,
) -> Result<(mpsc::UnboundedSender<WsCommand>, JoinHandle<()>), String> {
    let http = app.state::<AppState>().http_client.clone();
    let creds = crate::auth_creds::load_active_credentials()?;
    let current_token = Arc::new(Mutex::new(token.clone()));
    let renewed = current_token.clone();
    let renewed_app = app.clone();
    let renewed_hub = hub_id.clone();
    // A hub joined through an alliance visit has no saved key to hold it to.
    let known_key = (!hub_id.starts_with("alliance-visit:")).then_some(hub_id.as_str());
    let client = creds
        .adopt_session(
            &hub_url,
            &http,
            AuthSession {
                token,
                scope: "member".to_string(),
                canonical_pubkey,
            },
            known_key,
            None,
            move |session| {
                // The SDK logged in again: REST calls read the token from the
                // hub session, the voice-key handlers from here.
                *renewed.lock().unwrap() = session.token.clone();
                if let Some(state) = renewed_app.try_state::<AppState>() {
                    if let Some(hub) = state.hubs.lock().unwrap().get_mut(&renewed_hub) {
                        hub.token = session.token.clone();
                        hub.canonical_pubkey = session.canonical_pubkey.clone();
                    }
                }
            },
        )
        .await
        .map_err(|e| format!("WebSocket connect failed: {e}"))?;

    let stream = client.events(stream_options());
    stream
        .when_open(OPEN_TIMEOUT)
        .await
        .map_err(|e| format!("WebSocket connect failed: {e}"))?;

    let (cmd_tx, mut cmd_rx) = mpsc::unbounded_channel::<WsCommand>();
    let mut sender = stream.sender();
    let mut state_rx = client.state();
    let dispatch = Dispatcher {
        app: app.clone(),
        hub_id: hub_id.clone(),
        hub_url,
        token: current_token,
        // A clone moved into the dispatcher, so voice-key handlers (spawned
        // off the loop to do async HTTP/HKDF work) can feed a built
        // `VoiceKeyOffer` back through the same outbound path as every other
        // `WsCommand`.
        cmd_tx: cmd_tx.clone(),
        // Where the loop hands the hub's `voice_rtc_answer` (or its refusal)
        // to the voice connect waiting for it.
        rtc_answer: Default::default(),
    };

    let task = tokio::spawn(async move {
        let mut stream = Some(stream);
        // The room, while the SDK carries one on this socket: it takes the
        // stream for as long as it lasts and hands the other events back.
        let mut room: Option<RoomRun> = None;
        let emit = Emit {
            app: app.clone(),
            hub_id: hub_id.clone(),
        };
        // Round trips measured here while the room holds the stream, which
        // keeps its own figures out of reach.
        let mut room_rtt: Vec<f64> = Vec::new();
        // `hub-ws-status` fires on transitions, so the frontend's reconnect
        // banner does not flicker on every failed attempt.
        let mut up = false;
        loop {
            tokio::select! {
                item = next_item(&mut stream, &mut room) => match item {
                    Item::Stream(item) => match *item {
                    Some(Ok(event)) => {
                        match &event {
                            Event::Hello { .. } if !up => {
                                up = true;
                                dispatch.status(true);
                            }
                            Event::Pong { .. } => {
                                if let Some(stream) = &stream {
                                    dispatch.record_pong(stream);
                                }
                            }
                            _ => {}
                        }
                        dispatch.handle(event);
                    }
                    Some(Err(e)) => eprintln!("WS: the hub ended the event stream: {e}"),
                    None => break,
                    },
                    Item::Room(Some(event)) => {
                        let other = match room.as_mut() {
                            Some(run) => run.on_event(&emit, event),
                            None => None,
                        };
                        if let Some(event) = other {
                            if let Event::Pong { nonce, outbound_loss_pct } = &event {
                                dispatch.record_room_pong(&mut room_rtt, *nonce, *outbound_loss_pct);
                            }
                            dispatch.handle(event);
                        }
                    }
                    Item::Room(None) => {}
                    Item::RoomEnded(back) => {
                        if let Some(run) = room.take() {
                            run.end();
                        }
                        stream = back;
                        if stream.is_none() {
                            break;
                        }
                    }
                },
                changed = state_rx.changed() => {
                    if changed.is_err() {
                        break;
                    }
                    let connected = matches!(
                        *state_rx.borrow_and_update(),
                        wavvon_sdk::ConnectionState::Connected
                    );
                    if !connected && up {
                        up = false;
                        dispatch.status(false);
                    }
                    // The room swallows the `hello` that says a socket is back.
                    if connected && !up && room.is_some() {
                        up = true;
                        dispatch.status(true);
                    }
                }
                Some(cmd) = cmd_rx.recv() => match cmd {
                    WsCommand::JoinVoice(request) => {
                        let started = std::time::Instant::now();
                        let Some(lent) = stream.take() else {
                            emit.emit(
                                "hub-error",
                                serde_json::json!({
                                    "context": "voice_join",
                                    "message": "Already in a voice channel",
                                }),
                            );
                            continue;
                        };
                        match client
                            .join_voice_on(&request.channel_id, lent, VoiceOptions::default())
                            .await
                        {
                            Ok(voice) => room = RoomRun::start(&emit, voice, *request).await,
                            Err(e) => {
                                emit.join_failed(&dispatch.hub_url, started, &e);
                                // A failed join drops the stream it was lent.
                                let reopened = client.events(stream_options());
                                if let Err(e) = reopened.when_open(OPEN_TIMEOUT).await {
                                    eprintln!("WS: the socket did not reopen after a failed voice join: {e}");
                                }
                                // Frames go out on the new stream's channel.
                                sender = reopened.sender();
                                stream = Some(reopened);
                            }
                        }
                        // A room that was given up on (the session went away
                        // while joining) already left, and its stream went
                        // with it: open another.
                        if room.is_none() && stream.is_none() {
                            let reopened = client.events(stream_options());
                            sender = reopened.sender();
                            stream = Some(reopened);
                        }
                    }
                    cmd => {
                        if let Some(frame) = frame_of(cmd) {
                            send(&sender, frame).await;
                        }
                    }
                },
            }
        }
        dispatch.status(false);
    });

    Ok((cmd_tx, task))
}

fn stream_options() -> EventsOptions {
    EventsOptions {
        resume_from: None,
        ping_interval: Some(PING_EVERY),
    }
}

/// What the loop reads next: the socket itself, or the room that holds it.
enum Item {
    Stream(Box<Option<Result<Event, wavvon_sdk::Error>>>),
    Room(Option<Result<wavvon_sdk::voice::VoiceEvent, wavvon_sdk::Error>>),
    /// The room ended; the stream it was lent comes back, if it survived.
    RoomEnded(Option<EventStream>),
}

async fn next_item(stream: &mut Option<EventStream>, room: &mut Option<RoomRun>) -> Item {
    if let Some(run) = room.as_mut() {
        // Events first: a kick is reported before the room is seen to end.
        return tokio::select! {
            biased;
            event = run.voice.next() => Item::Room(event),
            back = &mut run.reclaim => Item::RoomEnded(back),
        };
    }
    match stream.as_mut() {
        Some(stream) => Item::Stream(Box::new(stream.next().await)),
        None => std::future::pending().await,
    }
}

async fn send(sender: &EventSender, frame: serde_json::Value) {
    if let Err(e) = sender.send_raw(frame).await {
        eprintln!("WS: could not send a frame: {e}");
    }
}

/// Turns one SDK event into the webview event the frontend listens to.
struct Dispatcher {
    app: AppHandle,
    hub_id: String,
    hub_url: String,
    /// The session token, renewed when the SDK logs in again.
    token: Arc<Mutex<String>>,
    cmd_tx: mpsc::UnboundedSender<WsCommand>,
    rtc_answer: RtcAnswerSlot,
}

/// `value` as another serde shape, for the payloads that keep the
/// frontend's field set rather than the SDK's.
pub(crate) fn recode<T: serde::Serialize, U: serde::de::DeserializeOwned>(value: &T) -> Option<U> {
    serde_json::from_value(serde_json::to_value(value).ok()?).ok()
}

/// A chat message as the frontend has always received it. The hub leaves out
/// the optional rich parts of a message that has none, so the SDK's `None`s
/// are left out too: an absent field and a null one are not the same to a
/// reader that tests for presence.
fn message_payload(message: &ChatMessage) -> serde_json::Value {
    let mut value = serde_json::to_value(message).unwrap_or_default();
    if let Some(fields) = value.as_object_mut() {
        for key in [
            "visible_to_pubkey",
            "embeds",
            "game",
            "components",
            "masquerade",
            "sticker",
        ] {
            if fields.get(key).is_some_and(serde_json::Value::is_null) {
                fields.remove(key);
            }
        }
    }
    value
}

/// The variant name of an event, for the log line of one nobody handles.
fn variant_name(event: &Event) -> String {
    format!("{event:?}")
        .split(|c: char| !c.is_alphanumeric())
        .next()
        .unwrap_or_default()
        .to_string()
}

impl Dispatcher {
    fn token(&self) -> String {
        self.token.lock().unwrap().clone()
    }

    fn status(&self, connected: bool) {
        let _ = self.app.emit(
            "hub-ws-status",
            serde_json::json!({ "hub_id": self.hub_id, "connected": connected }),
        );
    }

    /// Emits `name` with `fields` and this hub's id.
    fn emit(&self, name: &str, fields: serde_json::Value) {
        let mut payload = fields;
        if let Some(object) = payload.as_object_mut() {
            object.insert("hub_id".into(), self.hub_id.clone().into());
        }
        let _ = self.app.emit(name, payload);
    }

    /// Copies the stream's round-trip figures into the state the
    /// `connection_stats` command reads.
    fn record_pong(&self, stream: &EventStream) {
        if let Some(state) = self.app.try_state::<AppState>() {
            if let Ok(mut stats) = state.conn_stats.lock() {
                *stats.entry(self.hub_id.clone()).or_default() = ConnStats {
                    rtt: Some(stream.connection_stats()),
                    outbound_loss_pct: stream.outbound_loss_percent(),
                };
            }
        }
    }

    /// The pong of a socket a room holds: the round trip is the time since
    /// the ping's nonce, which is its send time.
    fn record_room_pong(&self, window: &mut Vec<f64>, nonce: i64, loss: Option<f32>) {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |d| d.as_millis() as i64);
        wavvon_sdk::connection_stats::push_sample(window, (now - nonce) as f64);
        if let Some(state) = self.app.try_state::<AppState>() {
            if let Ok(mut stats) = state.conn_stats.lock() {
                *stats.entry(self.hub_id.clone()).or_default() = ConnStats {
                    rtt: Some(wavvon_sdk::connection_stats::rtt_stats(window)),
                    outbound_loss_pct: loss,
                };
            }
        }
    }

    fn handle(&self, event: Event) {
        let app = &self.app;
        match event {
            Event::Message {
                channel_id,
                message,
            } => self.emit(
                "chat-message",
                serde_json::json!({
                    "channel_id": channel_id,
                    "message": message_payload(&message),
                }),
            ),
            Event::MessageEdited {
                channel_id,
                message,
            } => self.emit(
                "chat-message-edited",
                serde_json::json!({
                    "channel_id": channel_id,
                    "message": message_payload(&message),
                }),
            ),
            Event::MessageDeleted {
                channel_id,
                message_id,
            } => self.emit(
                "chat-message-deleted",
                serde_json::json!({ "channel_id": channel_id, "message_id": message_id }),
            ),
            Event::ReactionsUpdated {
                channel_id,
                message_id,
                reactions,
            } => self.emit(
                "chat-reactions-updated",
                serde_json::json!({
                    "channel_id": channel_id,
                    "message_id": message_id,
                    "reactions": reactions,
                }),
            ),
            // Folded into the connection figures by the loop, which holds the stream.
            Event::Pong { .. } => {}
            // The loop reads it as "the socket is open".
            Event::Hello { .. } => {}
            Event::Typing {
                channel_id,
                public_key,
                display_name,
                typing,
            } => self.emit(
                "chat-typing",
                serde_json::json!({
                    "channel_id": channel_id,
                    "public_key": public_key,
                    "display_name": display_name,
                    "typing": typing,
                }),
            ),
            Event::MemberStatus {
                public_key,
                status,
                custom,
            } => self.emit(
                "member-status",
                serde_json::json!({
                    "public_key": public_key,
                    "status": status,
                    "custom": custom,
                }),
            ),
            Event::VoiceMove {
                target_channel_id,
                target_channel_name,
                source_channel_id,
                event_id,
                auto,
            } => self.emit(
                "voice-move",
                serde_json::json!({
                    "target_channel_id": target_channel_id,
                    "target_channel_name": target_channel_name,
                    "source_channel_id": source_channel_id,
                    "event_id": event_id,
                    "auto": auto,
                }),
            ),
            Event::VoiceKicked { channel_id } => self.emit(
                "voice-kicked",
                serde_json::json!({ "channel_id": channel_id }),
            ),
            Event::VoiceJoined {
                channel_id,
                participants,
                voice_token,
                may_speak,
                ..
            } => {
                self.on_voice_joined(&channel_id, &participants, voice_token);
                let participants: Vec<crate::types::VoiceParticipantInfo> =
                    participants.iter().filter_map(recode).collect();
                self.emit(
                    "voice-joined",
                    serde_json::json!({
                        "channel_id": channel_id,
                        "participants": participants,
                        "may_speak": may_speak.unwrap_or(true),
                    }),
                );
            }
            Event::VoiceHands {
                channel_id,
                public_keys,
            } => self.emit(
                "voice-hands",
                serde_json::json!({ "channel_id": channel_id, "public_keys": public_keys }),
            ),
            Event::VoicePins {
                channel_id,
                public_keys,
            } => self.emit(
                "voice-pins",
                serde_json::json!({ "channel_id": channel_id, "public_keys": public_keys }),
            ),
            Event::VoiceTalkGranted {
                channel_id,
                public_key,
            } => {
                // Only our own floor changes anything here: the hub knows us
                // by the canonical key, not this device's.
                let mine = app
                    .state::<AppState>()
                    .hubs
                    .lock()
                    .unwrap()
                    .get(&self.hub_id)
                    .is_some_and(|s| s.canonical_pubkey == public_key);
                if mine {
                    self.emit(
                        "voice-talk-granted",
                        serde_json::json!({ "channel_id": channel_id }),
                    );
                }
            }
            Event::VoiceParticipantJoined {
                channel_id,
                participant,
            } => {
                let participant: Option<crate::types::VoiceParticipantInfo> = recode(&participant);
                self.emit(
                    "voice-participant-joined",
                    serde_json::json!({ "channel_id": channel_id, "participant": participant }),
                );
            }
            Event::VoiceParticipantLeft {
                channel_id,
                public_key,
            } => {
                self.on_voice_participant_left(&channel_id, &public_key);
                self.emit(
                    "voice-participant-left",
                    serde_json::json!({ "channel_id": channel_id, "public_key": public_key }),
                );
            }
            Event::VoiceParticipantSelfState {
                channel_id,
                public_key,
                muted,
                deafened,
            } => self.emit(
                "voice-participant-self-state",
                serde_json::json!({
                    "channel_id": channel_id,
                    "public_key": public_key,
                    "muted": muted,
                    "deafened": deafened,
                }),
            ),
            Event::VoiceParticipantSpeaking {
                channel_id,
                public_key,
                speaking,
            } => self.emit(
                "voice-participant-speaking",
                serde_json::json!({
                    "channel_id": channel_id,
                    "public_key": public_key,
                    "speaking": speaking,
                }),
            ),
            Event::VoiceKeyReceived {
                channel_id,
                from_pubkey,
                ciphertext_hex,
                nonce_hex,
                ..
            } => self.on_voice_key_received(channel_id, from_pubkey, ciphertext_hex, nonce_hex),
            Event::VoiceKeyRequest {
                channel_id,
                new_pubkey,
                ..
            } => self.on_voice_key_request(channel_id, new_pubkey),
            Event::VoiceRtcAnswer { sdp } => {
                if let Some(tx) = self.rtc_answer.lock().unwrap().take() {
                    let _ = tx.send(Ok(sdp));
                }
            }
            Event::Error { context, message } => {
                if context == "voice_rtc_offer" {
                    if let Some(tx) = self.rtc_answer.lock().unwrap().take() {
                        let _ = tx.send(Err(message.clone()));
                    }
                }
                self.emit(
                    "hub-error",
                    serde_json::json!({ "context": context, "message": message }),
                );
            }
            Event::Dm {
                conversation_id,
                sender,
                sender_name,
                content,
                timestamp,
            } => self.emit(
                "dm",
                serde_json::json!({
                    "conversation_id": conversation_id,
                    "sender": sender,
                    "sender_name": sender_name,
                    "content": content,
                    "timestamp": timestamp,
                }),
            ),
            Event::DmTyping {
                conversation_id,
                sender,
                sender_name,
                typing,
            } => self.emit(
                "dm-typing",
                serde_json::json!({
                    "conversation_id": conversation_id,
                    "sender": sender,
                    "sender_name": sender_name,
                    "typing": typing,
                }),
            ),
            Event::DmMemberChanged {
                conversation_id,
                added,
                removed,
            } => self.emit(
                "dm-member-changed",
                serde_json::json!({
                    "conversation_id": conversation_id,
                    "added": added,
                    "removed": removed,
                }),
            ),
            Event::VoiceRosterUpdate {
                channel_id,
                participants,
            } => {
                let maps: crate::state::VoiceRosterMaps = {
                    let app_state = app.state::<AppState>();
                    let lock = app_state.voice.lock().unwrap();
                    lock.as_ref()
                        .filter(|s| s.channel_id == channel_id)
                        .map(|s| (s.gain_map.clone(), s.roster_map.clone()))
                };
                if let Some((gain_map, roster_map)) = maps {
                    let stored_gains = load_voice_gains();
                    let participants_clone = participants.clone();
                    tokio::spawn(async move {
                        let mut rm = roster_map.write().await;
                        let mut gm = gain_map.write().await;
                        rm.clear();
                        for p in &participants_clone {
                            rm.insert(p.sender_id, p.public_key.clone());
                            let gain = stored_gains.get(&p.public_key).copied().unwrap_or(1.0);
                            gm.entry(p.sender_id).or_insert(gain);
                        }
                    });
                }
                self.emit(
                    "voice-roster-update",
                    serde_json::json!({ "channel_id": channel_id, "participants": participants }),
                );
            }
            Event::VoiceZoneState { zones, .. } => {
                if let Some((voice_zones, my_pos, roster_map, gain_map)) = self.zone_context() {
                    {
                        let mut zmap = voice_zones.lock().unwrap();
                        zmap.clear();
                        for z in &zones {
                            zmap.insert(
                                z.zone_id.clone(),
                                ZoneInfo {
                                    attenuation: attenuation_of(&z.attenuation),
                                    positions: z.positions.clone(),
                                },
                            );
                        }
                    }
                    recompute_proximity_gains(
                        &voice_zones,
                        &my_pos,
                        &roster_map,
                        &gain_map,
                        &load_voice_gains(),
                    );
                }
                self.emit("voice-zone-state", serde_json::json!({ "zones": zones }));
            }
            Event::VoiceZoneCreated {
                zone_id,
                attenuation,
                ..
            } => {
                if let Some((voice_zones, ..)) = self.zone_context() {
                    voice_zones.lock().unwrap().insert(
                        zone_id.clone(),
                        ZoneInfo {
                            attenuation: attenuation_of(&attenuation),
                            positions: std::collections::HashMap::new(),
                        },
                    );
                }
                self.emit(
                    "voice-zone-created",
                    serde_json::json!({ "zone_id": zone_id }),
                );
            }
            Event::VoiceZoneDestroyed { zone_id, .. } => {
                if let Some((voice_zones, my_pos, roster_map, gain_map)) = self.zone_context() {
                    voice_zones.lock().unwrap().remove(&zone_id);
                    recompute_proximity_gains(
                        &voice_zones,
                        &my_pos,
                        &roster_map,
                        &gain_map,
                        &load_voice_gains(),
                    );
                }
                self.emit(
                    "voice-zone-destroyed",
                    serde_json::json!({ "zone_id": zone_id }),
                );
            }
            Event::VoicePositionUpdated {
                zone_id,
                pubkey,
                position,
                ..
            } => {
                if let Some((voice_zones, my_pos, roster_map, gain_map)) = self.zone_context() {
                    {
                        let mut zmap = voice_zones.lock().unwrap();
                        if let Some(zone) = zmap.get_mut(&zone_id) {
                            zone.positions.insert(pubkey.clone(), position.clone());
                        }
                    }
                    recompute_proximity_gains(
                        &voice_zones,
                        &my_pos,
                        &roster_map,
                        &gain_map,
                        &load_voice_gains(),
                    );
                }
                // Not tagged with a hub: the zone id is the key.
                let _ = app.emit(
                    "voice-position-updated",
                    serde_json::json!({
                        "zone_id": zone_id,
                        "pubkey": pubkey,
                        "position": position,
                    }),
                );
            }
            Event::VideoParticipantEnabled { channel_id, pubkey } => self.emit(
                "video-participant-enabled",
                serde_json::json!({ "channel_id": channel_id, "pubkey": pubkey }),
            ),
            Event::VideoParticipantDisabled { channel_id, pubkey } => self.emit(
                "video-participant-disabled",
                serde_json::json!({ "channel_id": channel_id, "pubkey": pubkey }),
            ),
            Event::VideoParticipants {
                channel_id,
                pubkeys,
            } => self.emit(
                "video-participants",
                serde_json::json!({ "channel_id": channel_id, "pubkeys": pubkeys }),
            ),
            Event::VideoOfferIn {
                channel_id,
                from_pubkey,
                to_pubkey,
                sdp,
            } => self.emit(
                "video-offer-in",
                serde_json::json!({
                    "channel_id": channel_id,
                    "from_pubkey": from_pubkey,
                    "to_pubkey": to_pubkey,
                    "sdp": sdp,
                }),
            ),
            Event::VideoAnswerIn {
                channel_id,
                from_pubkey,
                to_pubkey,
                sdp,
            } => self.emit(
                "video-answer-in",
                serde_json::json!({
                    "channel_id": channel_id,
                    "from_pubkey": from_pubkey,
                    "to_pubkey": to_pubkey,
                    "sdp": sdp,
                }),
            ),
            Event::VideoIceIn {
                channel_id,
                from_pubkey,
                to_pubkey,
                candidate,
            } => self.emit(
                "video-ice-in",
                serde_json::json!({
                    "channel_id": channel_id,
                    "from_pubkey": from_pubkey,
                    "to_pubkey": to_pubkey,
                    "candidate": candidate,
                }),
            ),
            Event::MessagePinned { channel_id, .. } | Event::MessageUnpinned { channel_id, .. } => {
                self.emit(
                    "pins-changed",
                    serde_json::json!({ "channel_id": channel_id }),
                )
            }
            Event::PollVoteUpdated {
                channel_id,
                poll_id,
                totals,
            } => self.emit(
                "poll-vote-updated",
                serde_json::json!({
                    "channel_id": channel_id,
                    "poll_id": poll_id,
                    "totals": totals,
                }),
            ),
            Event::VoiceWhisperStarted { sender_pubkey } => self.emit(
                "voice-whisper-started",
                serde_json::json!({ "sender_pubkey": sender_pubkey }),
            ),
            Event::VoiceWhisperStopped { sender_pubkey } => self.emit(
                "voice-whisper-stopped",
                serde_json::json!({ "sender_pubkey": sender_pubkey }),
            ),
            Event::AppLaunch {
                app_id,
                title,
                description,
                channel_id,
            } => self.emit(
                "app-launch",
                serde_json::json!({
                    "type": "app_launch",
                    "app_id": app_id,
                    "title": title,
                    "description": description,
                    "channel_id": channel_id,
                }),
            ),
            Event::AppOpen {
                app_id,
                channel_id,
                mini_app_url,
                session_token,
                requires_camera,
            } => self.emit(
                "app-open",
                serde_json::json!({
                    "type": "app_open",
                    "app_id": app_id,
                    "channel_id": channel_id,
                    "mini_app_url": mini_app_url,
                    "session_token": session_token,
                    "requires_camera": requires_camera,
                }),
            ),
            Event::AppClose { app_id, channel_id } => self.emit(
                "app-close",
                serde_json::json!({
                    "type": "app_close",
                    "app_id": app_id,
                    "channel_id": channel_id,
                }),
            ),
            // What this connection may read or join changed: the hub asks for
            // a channel-list refetch, which the webview already does on
            // `channels-updated`.
            Event::AccessChanged => self.emit("channels-updated", serde_json::json!({})),
            Event::ForumEvent { channel_id, event } => self.emit(
                "forum-event",
                serde_json::json!({ "channel_id": channel_id, "event": event }),
            ),
            Event::MiniAppMessage(m) => self.emit(
                "mini-app-message",
                serde_json::json!({
                    "app_id": m.app_id,
                    "channel_id": m.channel_id,
                    "payload": m.payload,
                    "from_pubkey": m.from_pubkey,
                }),
            ),
            Event::HubUpdated => self.emit("hub-updated", serde_json::json!({})),
            Event::ChannelsUpdated => self.emit("channels-updated", serde_json::json!({})),
            Event::RolesUpdated => self.emit("roles-updated", serde_json::json!({})),
            Event::MemberOnline { public_key } => self.emit(
                "member-presence",
                serde_json::json!({ "public_key": public_key, "online": true }),
            ),
            Event::MemberOffline { public_key } => self.emit(
                "member-presence",
                serde_json::json!({ "public_key": public_key, "online": false }),
            ),
            Event::Lagged { .. } => self.emit("hub-lagged", serde_json::json!({})),
            Event::MemberUpdated {
                public_key,
                display_name,
                avatar,
                name_color,
            } => self.emit(
                "member-updated",
                serde_json::json!({
                    "public_key": public_key,
                    "display_name": display_name,
                    "avatar": avatar,
                    "name_color": name_color,
                }),
            ),
            Event::SoundboardPlayed {
                channel_id,
                clip_id,
                clip_name,
                emoji,
                public_key,
            } => self.emit(
                "soundboard-played",
                serde_json::json!({
                    "channel_id": channel_id,
                    "clip_id": clip_id,
                    "clip_name": clip_name,
                    "emoji": emoji,
                    "public_key": public_key,
                }),
            ),
            // A frame the SDK does not model, or a known one whose fields do
            // not fit: name it, and the fields it carried (never their
            // values, which can be message text), so it shows up in the log.
            Event::Unknown { kind, raw } => {
                let fields = raw
                    .as_object()
                    .map(|o| o.keys().cloned().collect::<Vec<_>>().join(","))
                    .unwrap_or_default();
                eprintln!("WS: unrecognised hub frame {kind:?} (fields: {fields}) — not delivered");
            }
            // Four events (hub_updated, channels_updated, member_updated,
            // soundboard_played) sat unnoticed for months because this arm
            // was a silent no-op: desktop simply never learned about features
            // web had shipped. A modelled event with no handler is logged
            // the same way, so the next one shows up.
            other => eprintln!(
                "WS: unhandled hub event type {:?} — no desktop handler",
                variant_name(&other)
            ),
        }
    }

    /// The live voice session's zone state, if there is one.
    fn zone_context(&self) -> Option<ZoneContext> {
        let app_state = self.app.state::<AppState>();
        let lock = app_state.voice.lock().unwrap();
        lock.as_ref().map(|s| {
            (
                s.voice_zones.clone(),
                s.my_position.clone(),
                s.roster_map.clone(),
                s.gain_map.clone(),
            )
        })
    }

    /// Voice over WebRTC and the V4 key offer that follows `voice_joined`.
    fn on_voice_joined(
        &self,
        channel_id: &str,
        participants: &[wavvon_sdk::events::VoiceParticipantInfo],
        voice_token: String,
    ) {
        // Bind the WebRTC voice session with the token (voice-transport-v3.md).
        // Spawned so the receive loop keeps running: it is what delivers the
        // answer.
        let session_arcs = {
            let app_state = self.app.state::<AppState>();
            let lock = app_state.voice.lock().unwrap();
            lock.as_ref()
                .filter(|s| s.channel_id == channel_id)
                .and_then(|s| s.legacy.as_ref())
                .map(|l| (l.transport.clone(), l.voice_keys.clone()))
        };
        let Some((transport_arc, voice_keys)) = session_arcs else {
            return;
        };
        let failed_app = self.app.clone();
        let rtc_hub_url = self.hub_url.clone();
        let rtc_cmd_tx = self.cmd_tx.clone();
        let rtc_slot = self.rtc_answer.clone();
        let rtc_client = self.app.state::<AppState>().http_client.clone();
        tokio::spawn(async move {
            let started = std::time::Instant::now();
            let webrtc = crate::dm::hub_capabilities(&rtc_client, &rtc_hub_url)
                .await
                .iter()
                .any(|c| c == "voice.webrtc");
            // A hub without it predates voice transport v3 and speaks only
            // WebTransport, which we no longer carry.
            let connected = if webrtc {
                connect_webrtc(&rtc_hub_url, &voice_token, &rtc_cmd_tx, &rtc_slot).await
            } else {
                Err(anyhow::anyhow!("the hub does not offer voice.webrtc"))
            };
            match connected {
                Ok(t) => *transport_arc.write().await = Some(std::sync::Arc::new(t)),
                Err(e) => {
                    tracing::error!("voice transport connect failed: {e}");
                    // Only logged before, so the room looked joined and stayed
                    // silent. The UI words it the same way the web client does.
                    let _ = failed_app.emit(
                        "voice-transport-failed",
                        serde_json::json!({
                            "url": rtc_hub_url,
                            "elapsed_ms": started.elapsed().as_millis() as u64,
                            "detail": e.to_string(),
                        }),
                    );
                }
            }
        });

        // V4 voice encryption: offer our sender key (already generated by
        // voice_join before the WS join) to everyone already in the channel.
        let cmd_tx_join = self.cmd_tx.clone();
        let hub_url_join = self.hub_url.clone();
        let token_join = self.token();
        let channel_id_join = channel_id.to_string();
        let participant_keys: Vec<String> =
            participants.iter().map(|p| p.public_key.clone()).collect();
        let http_client_join = self.app.state::<AppState>().http_client.clone();
        tokio::spawn(async move {
            let Some(gen) = voice_keys.read().await.own else {
                return;
            };
            let Ok(identity_path) = crate::identity::default_path() else {
                return;
            };
            let Ok(identity) = crate::identity::Identity::load(&identity_path) else {
                return;
            };
            let my_pubkey = identity.public_key_hex();
            let recipients: Vec<String> = participant_keys
                .into_iter()
                .filter(|pk| pk != &my_pubkey)
                .collect();
            if recipients.is_empty() {
                return;
            }
            let bundles = crate::voice_keys::build_offer_bundles(
                &http_client_join,
                &hub_url_join,
                &token_join,
                &identity,
                &channel_id_join,
                &gen,
                &recipients,
            )
            .await;
            if !bundles.is_empty() {
                let _ = cmd_tx_join.send(WsCommand::VoiceKeyOffer {
                    channel_id: channel_id_join,
                    bundles,
                });
            }
        });
    }

    /// V4 voice encryption: rotate our sender key and re-offer it to
    /// everyone still in the channel, so the departed member can't decrypt
    /// future audio (voice-transport-v2.md "Leave" flow).
    fn on_voice_participant_left(&self, channel_id: &str, departed: &str) {
        let rotate_ctx = {
            let app_state = self.app.state::<AppState>();
            let lock = app_state.voice.lock().unwrap();
            lock.as_ref()
                .filter(|s| s.channel_id == channel_id)
                .and_then(|s| Some((s.legacy.as_ref()?.voice_keys.clone(), s.roster_map.clone())))
        };
        let Some((voice_keys, roster_map)) = rotate_ctx else {
            return;
        };
        let cmd_tx_leave = self.cmd_tx.clone();
        let hub_url_leave = self.hub_url.clone();
        let token_leave = self.token();
        let channel_id_leave = channel_id.to_string();
        let departed = departed.to_string();
        let http_client_leave = self.app.state::<AppState>().http_client.clone();
        tokio::spawn(async move {
            let next_key_id = voice_keys
                .read()
                .await
                .own
                .map(|g| g.key_id + 1)
                .unwrap_or(1);
            let gen = crate::voice_keys::generate_sender_key(next_key_id);
            voice_keys.write().await.set_own(gen);

            let Ok(identity_path) = crate::identity::default_path() else {
                return;
            };
            let Ok(identity) = crate::identity::Identity::load(&identity_path) else {
                return;
            };
            let my_pubkey = identity.public_key_hex();

            let recipients: Vec<String> = {
                let rm = roster_map.read().await;
                rm.values()
                    .filter(|pk| *pk != &my_pubkey && *pk != &departed)
                    .cloned()
                    .collect()
            };
            if recipients.is_empty() {
                return;
            }
            let bundles = crate::voice_keys::build_offer_bundles(
                &http_client_leave,
                &hub_url_leave,
                &token_leave,
                &identity,
                &channel_id_leave,
                &gen,
                &recipients,
            )
            .await;
            if !bundles.is_empty() {
                let _ = cmd_tx_leave.send(WsCommand::VoiceKeyOffer {
                    channel_id: channel_id_leave,
                    bundles,
                });
            }
        });
    }

    /// V4 voice encryption: unwrap the sender's key and store it for the
    /// pipeline's receive task to use once packets arrive under this key_id.
    fn on_voice_key_received(
        &self,
        channel_id: String,
        from_pubkey: String,
        ciphertext_hex: String,
        nonce_hex: String,
    ) {
        let ctx = {
            let app_state = self.app.state::<AppState>();
            let lock = app_state.voice.lock().unwrap();
            lock.as_ref()
                .filter(|s| s.channel_id == channel_id)
                .and_then(|s| s.legacy.as_ref())
                .map(|l| l.voice_keys.clone())
        };
        let Some(voice_keys) = ctx else {
            return;
        };
        let hub_url_recv = self.hub_url.clone();
        let token_recv = self.token();
        let http_client_recv = self.app.state::<AppState>().http_client.clone();
        tokio::spawn(async move {
            let Ok(identity_path) = crate::identity::default_path() else {
                return;
            };
            let Ok(identity) = crate::identity::Identity::load(&identity_path) else {
                return;
            };
            // Canonical scalar on a paired device, seed-derived otherwise --
            // same choice the DM path makes.
            let my_dh_sec = crate::identity::e2e_dh_secret(&identity);
            let Some(dh_hex) = crate::dm::fetch_dh_key_http(
                &http_client_recv,
                &hub_url_recv,
                &token_recv,
                &from_pubkey,
            )
            .await
            else {
                return;
            };
            let Ok(dh_bytes) = hex::decode(&dh_hex) else {
                return;
            };
            let Ok(dh_arr): Result<[u8; 32], _> = dh_bytes.try_into() else {
                return;
            };
            let sender_pub = x25519_dalek::PublicKey::from(dh_arr);
            if let Ok(gen) = crate::voice_keys::voice_key_unwrap(
                &my_dh_sec,
                &sender_pub,
                &channel_id,
                &ciphertext_hex,
                &nonce_hex,
            ) {
                voice_keys.write().await.insert_remote(&from_pubkey, gen);
            }
        });
    }

    /// V4 voice encryption: a new participant joined and needs our current
    /// sender key -- offer it directly.
    fn on_voice_key_request(&self, channel_id: String, new_pubkey: String) {
        let ctx = {
            let app_state = self.app.state::<AppState>();
            let lock = app_state.voice.lock().unwrap();
            lock.as_ref()
                .filter(|s| s.channel_id == channel_id)
                .and_then(|s| s.legacy.as_ref())
                .map(|l| l.voice_keys.clone())
        };
        let Some(voice_keys) = ctx else {
            return;
        };
        let cmd_tx_req = self.cmd_tx.clone();
        let hub_url_req = self.hub_url.clone();
        let token_req = self.token();
        let http_client_req = self.app.state::<AppState>().http_client.clone();
        tokio::spawn(async move {
            let Some(gen) = voice_keys.read().await.own else {
                return;
            };
            let Ok(identity_path) = crate::identity::default_path() else {
                return;
            };
            let Ok(identity) = crate::identity::Identity::load(&identity_path) else {
                return;
            };
            let bundles = crate::voice_keys::build_offer_bundles(
                &http_client_req,
                &hub_url_req,
                &token_req,
                &identity,
                &channel_id,
                &gen,
                std::slice::from_ref(&new_pubkey),
            )
            .await;
            if !bundles.is_empty() {
                let _ = cmd_tx_req.send(WsCommand::VoiceKeyOffer {
                    channel_id,
                    bundles,
                });
            }
        });
    }
}

/// Voice zones, our position, and the two per-participant maps the zone
/// maths writes into.
type ZoneContext = (
    std::sync::Arc<std::sync::Mutex<std::collections::HashMap<String, ZoneInfo>>>,
    std::sync::Arc<std::sync::Mutex<std::collections::HashMap<String, Vec<f64>>>>,
    std::sync::Arc<tokio::sync::RwLock<std::collections::HashMap<u16, String>>>,
    std::sync::Arc<tokio::sync::RwLock<std::collections::HashMap<u16, f32>>>,
);

fn attenuation_of(cfg: &wavvon_sdk::events::AttenuationConfig) -> AttenuationConfigInfo {
    AttenuationConfigInfo {
        model: cfg.model.clone(),
        max_radius: cfg.max_radius,
        ref_dist: cfg.ref_dist,
        rolloff: cfg.rolloff,
    }
}

pub(crate) async fn reauth_session(
    state: &State<'_, AppState>,
    app: &AppHandle,
    hub_id: &str,
) -> Result<String, String> {
    let hub_url = {
        let hubs = state.hubs.lock().unwrap();
        let s = hubs.get(hub_id).ok_or("Hub not connected")?;
        s.hub_url.clone()
    };

    let creds = crate::auth_creds::load_active_credentials()?;
    let client = state.http_client.clone();
    let reauth = creds
        .authenticate(
            &hub_url,
            &client,
            crate::auth_creds::LoginOptions {
                known_hub_key: Some(hub_id),
                ..Default::default()
            },
        )
        .await?;
    let new_token = reauth.token;

    let (old_task, hub_id_clone) = {
        let mut hubs = state.hubs.lock().unwrap();
        let session = hubs.get_mut(hub_id).ok_or("Hub vanished mid-reauth")?;
        session.token = new_token.clone();
        session.canonical_pubkey = reauth.canonical_pubkey.clone();
        let old_task = std::mem::replace(&mut session.ws_task, tokio::spawn(async {}));
        (old_task, session.hub_id.clone())
    };
    old_task.abort();

    let (new_cmd_tx, new_task) = spawn_ws_task(
        hub_id_clone.clone(),
        hub_url,
        new_token.clone(),
        reauth.canonical_pubkey,
        app.clone(),
    )
    .await
    .map_err(|e| format!("ws reconnect: {e}"))?;

    {
        let mut hubs = state.hubs.lock().unwrap();
        if let Some(session) = hubs.get_mut(hub_id) {
            session.ws_tx = new_cmd_tx;
            session.ws_task = new_task;
        }
    }

    println!("Re-authenticated with hub {}", &hub_id_clone[..16]);
    Ok(new_token)
}

pub(crate) fn recompute_proximity_gains(
    voice_zones: &std::sync::Arc<std::sync::Mutex<std::collections::HashMap<String, ZoneInfo>>>,
    my_position: &std::sync::Arc<std::sync::Mutex<std::collections::HashMap<String, Vec<f64>>>>,
    roster_map: &std::sync::Arc<tokio::sync::RwLock<std::collections::HashMap<u16, String>>>,
    gain_map: &std::sync::Arc<tokio::sync::RwLock<std::collections::HashMap<u16, f32>>>,
    manual_gains: &std::collections::HashMap<String, f32>,
) {
    let zmap = voice_zones.lock().unwrap();
    let my_pos_map = my_position.lock().unwrap();

    let mut pubkey_proximity: std::collections::HashMap<String, f32> =
        std::collections::HashMap::new();

    for (zone_id, zone) in zmap.iter() {
        let my_pos = match my_pos_map.get(zone_id) {
            Some(p) => p,
            None => continue,
        };
        for (pk, their_pos) in &zone.positions {
            let d = euclidean_distance(my_pos, their_pos);
            let gain = evaluate_attenuation(&zone.attenuation, d) as f32;
            let entry = pubkey_proximity.entry(pk.clone()).or_insert(1.0);
            *entry *= gain;
        }
    }
    drop(zmap);
    drop(my_pos_map);

    let roster_clone = match roster_map.try_read() {
        Ok(rm) => rm.clone(),
        Err(_) => return,
    };

    let manual_gains = manual_gains.clone();
    let pubkey_proximity = pubkey_proximity.clone();
    let gain_map = gain_map.clone();

    tokio::spawn(async move {
        let mut gm = gain_map.write().await;
        for (&sid, pubkey) in &roster_clone {
            let manual = manual_gains.get(pubkey).copied().unwrap_or(1.0);
            let proximity = pubkey_proximity.get(pubkey).copied().unwrap_or(1.0);
            gm.insert(sid, manual * proximity);
        }
    });
}

pub(crate) fn euclidean_distance(a: &[f64], b: &[f64]) -> f64 {
    a.iter()
        .zip(b.iter())
        .map(|(x, y)| (x - y).powi(2))
        .sum::<f64>()
        .sqrt()
}

pub(crate) fn evaluate_attenuation(cfg: &AttenuationConfigInfo, d: f64) -> f64 {
    if d <= 0.0 {
        return 1.0;
    }
    match cfg.model.as_str() {
        "inverse_square" => {
            let ref_d = cfg.ref_dist.max(0.001);
            ((ref_d / d.max(ref_d)).powi(2)).clamp(0.0, 1.0)
        }
        "step" => {
            let inner = cfg.ref_dist;
            let outer = cfg.max_radius;
            if d <= inner {
                1.0
            } else if d >= outer {
                0.0
            } else {
                1.0 - (d - inner) / (outer - inner)
            }
        }
        "exponential" => {
            let k = cfg.rolloff / cfg.ref_dist.max(0.001);
            (-k * d).exp().clamp(0.0, 1.0)
        }
        _ => (1.0 - d / cfg.max_radius.max(0.001)).clamp(0.0, 1.0),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_message_without_rich_parts_reaches_the_ui_without_them() {
        let frame = serde_json::json!({
            "type": "message", "channel_id": "c1",
            "message": {
                "id": "m1", "channel_id": "c1", "sender": "pk", "sender_name": "Ada",
                "content": "hi", "created_at": 1, "reply_count": 2,
            },
        });
        let Event::Message { message, .. } = Event::from_value(frame) else {
            panic!("not a message");
        };
        let ui = message_payload(&message);
        assert_eq!(ui["content"], "hi");
        assert_eq!(ui["reply_count"], 2);
        for key in ["embeds", "game", "components", "masquerade", "sticker"] {
            assert!(ui.get(key).is_none(), "{key} should be absent");
        }
    }

    #[test]
    fn a_message_with_rich_parts_keeps_them() {
        let frame = serde_json::json!({
            "type": "message_edited", "channel_id": "c1",
            "message": {
                "id": "m1", "channel_id": "c1", "sender": "pk", "content": "hi",
                "created_at": 1, "embeds": [{ "title": "t" }],
                "masquerade": { "name": "Ada" },
            },
        });
        let Event::MessageEdited { message, .. } = Event::from_value(frame) else {
            panic!("not an edit");
        };
        let ui = message_payload(&message);
        assert_eq!(ui["embeds"][0]["title"], "t");
        assert_eq!(ui["masquerade"]["name"], "Ada");
    }

    #[test]
    fn outgoing_commands_become_the_hubs_frames() {
        let typing = frame_of(WsCommand::Typing {
            channel_id: "c1".into(),
            typing: true,
        })
        .unwrap();
        assert_eq!(
            typing,
            serde_json::json!({ "type": "typing", "channel_id": "c1", "typing": true })
        );
        let raw = frame_of(WsCommand::Raw(
            r#"{"type":"voice_watch","channel_id":"c1"}"#.into(),
        ));
        assert_eq!(raw.unwrap()["type"], "voice_watch");
        assert!(frame_of(WsCommand::Raw("not json".into())).is_none());
    }

    #[test]
    fn an_unmodelled_or_drifted_frame_is_unknown_not_dropped() {
        let novel = Event::from_value(serde_json::json!({ "type": "brand_new", "x": 1 }));
        assert!(matches!(novel, Event::Unknown { ref kind, .. } if kind == "brand_new"));
        let drifted = Event::from_value(serde_json::json!({ "type": "typing", "channel_id": 5 }));
        assert!(matches!(drifted, Event::Unknown { ref kind, .. } if kind == "typing"));
    }

    #[test]
    fn the_log_line_names_the_variant() {
        let event = Event::AccessChanged;
        assert_eq!(variant_name(&event), "AccessChanged");
        let event = Event::ForumEvent {
            channel_id: "c".into(),
            event: serde_json::Value::Null,
        };
        assert_eq!(variant_name(&event), "ForumEvent");
    }
}
