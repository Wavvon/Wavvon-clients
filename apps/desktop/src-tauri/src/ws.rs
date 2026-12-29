use crate::local_store::load_voice_gains;
use crate::state::{AppState, ConnStats, WsCommand, ZoneInfo};
use crate::types::AttenuationConfigInfo;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::mpsc;
use tokio::task::JoinHandle;
use wavvon_sdk::events::ChatMessage;
use wavvon_sdk::voice::VoiceOptions;
use wavvon_sdk::{
    AuthSession, Client, ClientMessage, ConnectionState, Event, EventSender, EventStream,
    EventsOptions, SocketState,
};

use crate::voice_room::{Emit, RoomRun};

/// How often the socket probes its round trip; the same two seconds the web
/// client uses, so the readouts are comparable.
const PING_EVERY: std::time::Duration = std::time::Duration::from_secs(2);

/// How long a new socket may take to greet before the hub counts as
/// unreachable.
const OPEN_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(10);

/// The frame a `WsCommand` stands for. `Raw` carries JSON the caller built
/// (voice signalling, app messages); one that is not JSON is the caller's
/// bug and is said so rather than sent.
fn frame_of(cmd: WsCommand) -> Option<serde_json::Value> {
    let typed = match cmd {
        WsCommand::Subscribe(channel_id) => ClientMessage::Subscribe { channel_id },
        // Run by the loop, which holds the stream the room takes.
        WsCommand::JoinVoice(_) => return None,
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

/// A hub session and the task that carries its socket.
pub(crate) struct WsTask {
    pub client: Client,
    pub cmd_tx: mpsc::UnboundedSender<WsCommand>,
    pub task: JoinHandle<()>,
    /// The hub refused this session a socket (a lobby-scoped or
    /// pending-approval session): it is seated without one, its REST calls
    /// work, and `open_parked_socket` tries again once the frontend sees it
    /// promoted or approved.
    pub parked: bool,
}

/// Whether the socket ended on the hub's 403: a session the hub confines to
/// the lobby or to its pending application, which no retry will change.
async fn refused_a_socket(stream: &mut EventStream) -> bool {
    matches!(
        tokio::time::timeout(std::time::Duration::from_secs(1), stream.next()).await,
        Ok(Some(Err(wavvon_sdk::Error::Status { status: 403, .. })))
    )
}

/// Opens the hub socket on the SDK's event stream and forwards what comes
/// off it to the webview, under the event names and payloads the frontend
/// listens to. The SDK reconnects on its own and logs in again when the
/// token is refused; the shell hears about both through `hub-ws-status`.
pub(crate) async fn spawn_ws_task(
    hub_id: String,
    hub_url: String,
    session: AuthSession,
    app: AppHandle,
) -> Result<WsTask, String> {
    let creds = crate::auth_creds::load_active_credentials()?;
    let client = creds
        .adopt_session(
            &hub_url,
            session,
            Some(hub_id.as_str()),
            crate::key_store::active()?,
        )
        .await
        .map_err(|e| format!("WebSocket connect failed: {e}"))?;
    run_socket(hub_id, hub_url, client, app).await
}

/// The socket of a session already signed in: a hub's, or a visit's to an
/// ally's room, told apart by the id its events carry.
pub(crate) async fn run_socket(
    hub_id: String,
    hub_url: String,
    client: Client,
    app: AppHandle,
) -> Result<WsTask, String> {
    let mut stream = client.events(stream_options());
    if let Err(e) = stream.when_open(OPEN_TIMEOUT).await {
        // The web client holds the socket back for these sessions; failing
        // here kept the hub from being added at all, so the lobby and the
        // pending screen never showed (#962, #954).
        if refused_a_socket(&mut stream).await {
            let (cmd_tx, _) = mpsc::unbounded_channel();
            return Ok(WsTask {
                client,
                cmd_tx,
                task: tokio::spawn(async {}),
                parked: true,
            });
        }
        return Err(format!("WebSocket connect failed: {e}"));
    }

    let (cmd_tx, mut cmd_rx) = mpsc::unbounded_channel::<WsCommand>();
    let mut sender = stream.sender();
    let mut session_rx = client.state();
    let mut socket_rx = Some(stream.socket_states());
    let held = client.clone();
    let dispatch = Dispatcher {
        app: app.clone(),
        hub_id: hub_id.clone(),
        hub_url,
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
        let mut up = true;
        // Said once per loss: every call of a lost session is refused again.
        let mut lost = false;
        dispatch.status(true);
        loop {
            tokio::select! {
                item = next_item(&mut stream, &mut room) => match item {
                    Item::Stream(item) => match *item {
                    Some(Ok(event)) => {
                        if let (Event::Pong { .. }, Some(stream)) = (&event, &stream) {
                            dispatch.record_pong(stream);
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
                            run.end(&emit);
                        }
                        stream = back;
                        if stream.is_none() {
                            break;
                        }
                    }
                },
                open = socket_open(&mut socket_rx) => {
                    if open != up {
                        up = open;
                        dispatch.status(up);
                        if up && !crate::visits::is_visit(&dispatch.hub_id) {
                            crate::identity_layer::spawn_share_home_hubs(&app);
                        }
                    }
                }
                Ok(()) = session_rx.changed() => {
                    // Signing in again was refused: nothing will retry it.
                    let state = *session_rx.borrow_and_update();
                    match state {
                        ConnectionState::Closed if !lost => {
                            lost = true;
                            dispatch.session_lost();
                        }
                        ConnectionState::Connected => lost = false,
                        _ => {}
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
                                socket_rx = Some(states_of(&reopened));
                                stream = Some(reopened);
                            }
                        }
                        // A room that was given up on (the session went away
                        // while joining) already left, and its stream went
                        // with it: open another.
                        if room.is_none() && stream.is_none() {
                            let reopened = client.events(stream_options());
                            sender = reopened.sender();
                            socket_rx = Some(states_of(&reopened));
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
        if !lost && *session_rx.borrow() == ConnectionState::Closed {
            dispatch.session_lost();
        }
        dispatch.status(false);
    });

    Ok(WsTask {
        client: held,
        cmd_tx,
        task,
        parked: false,
    })
}

/// Whether the socket is open, each time that changes. Read from the socket
/// and not from the session: a REST call that signs in again moves the
/// session's state while the socket stays up.
async fn socket_open(rx: &mut Option<tokio::sync::watch::Receiver<SocketState>>) -> bool {
    if let Some(states) = rx.as_mut() {
        if states.changed().await.is_ok() {
            return *states.borrow_and_update() == SocketState::Open;
        }
        // The stream is gone. Its replacement brings a receiver of its own.
        *rx = None;
        return false;
    }
    std::future::pending().await
}

/// The states of a stream opened to replace another. Its current one counts as
/// a change: it may have opened before anyone was listening.
fn states_of(stream: &EventStream) -> tokio::sync::watch::Receiver<SocketState> {
    let mut states = stream.socket_states();
    states.mark_changed();
    states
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
    fn status(&self, connected: bool) {
        let _ = self.app.emit(
            "hub-ws-status",
            serde_json::json!({ "hub_id": self.hub_id, "connected": connected }),
        );
    }

    fn session_lost(&self) {
        let name = self.app.try_state::<AppState>().and_then(|state| {
            let hubs = state.hubs.lock().ok()?;
            hubs.get(&self.hub_id).map(|s| s.hub_name.clone())
        });
        if let Some(name) = name {
            self.emit("hub-session-lost", serde_json::json!({ "hub_name": name }));
        }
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
                may_speak,
                ..
            } => {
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
                    .is_some_and(|s| s.canonical_pubkey() == public_key);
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
                self.emit(
                    "voice-participant-joined",
                    serde_json::json!({ "channel_id": channel_id, "participant": participant }),
                );
            }
            Event::VoiceParticipantLeft {
                channel_id,
                public_key,
            } => {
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
                camera,
            } => self.emit(
                "voice-participant-self-state",
                serde_json::json!({
                    "channel_id": channel_id,
                    "public_key": public_key,
                    "muted": muted,
                    "deafened": deafened,
                    "camera": camera,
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
            Event::Error { context, message } => {
                self.emit(
                    "hub-error",
                    serde_json::json!({ "context": context, "message": message }),
                );
            }
            Event::Dm {
                conversation_id,
                message_id,
                sender,
                sender_name,
                content,
                timestamp,
            } => self.emit(
                "dm",
                serde_json::json!({
                    "conversation_id": conversation_id,
                    "message_id": message_id,
                    "sender": sender,
                    "sender_name": sender_name,
                    "content": content,
                    "timestamp": timestamp,
                }),
            ),
            Event::DmDeliveryFailed {
                conversation_id,
                message_id,
            } => self.emit(
                "dm-delivery-failed",
                serde_json::json!({
                    "conversation_id": conversation_id,
                    "message_id": message_id,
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
            Event::VideoRequestIn {
                channel_id,
                from_pubkey,
                to_pubkey,
                watch,
            } => self.emit(
                "video-request-in",
                serde_json::json!({
                    "channel_id": channel_id,
                    "from_pubkey": from_pubkey,
                    "to_pubkey": to_pubkey,
                    "watch": watch,
                }),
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
            Event::PollDeleted {
                channel_id,
                poll_id,
            } => self.emit(
                "poll-deleted",
                serde_json::json!({ "channel_id": channel_id, "poll_id": poll_id }),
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
            Event::ChannelMembersChanged { channel_id } => self.emit(
                "channel-members-changed",
                serde_json::json!({ "channel_id": channel_id }),
            ),
            Event::ChannelResync { channel_id } => self.emit(
                "channel-resync",
                serde_json::json!({ "channel_id": channel_id }),
            ),
            Event::HubUpdated => self.emit("hub-updated", serde_json::json!({})),
            Event::ChannelsUpdated => self.emit("channels-updated", serde_json::json!({})),
            Event::RolesUpdated => self.emit("roles-updated", serde_json::json!({})),
            Event::MemberOnline { public_key } => self.emit(
                "member-presence",
                serde_json::json!({ "public_key": public_key, "online": true }),
            ),
            Event::MemberOffline { public_key, left } => self.emit(
                "member-presence",
                serde_json::json!({ "public_key": public_key, "online": false, "left": left }),
            ),
            Event::Lagged { .. } => self.emit("hub-lagged", serde_json::json!({})),
            Event::MemberUpdated {
                public_key,
                display_name,
                avatar,
                name_color,
                crest,
                ..
            } => {
                let mut fields = serde_json::json!({
                    "public_key": public_key,
                    "display_name": display_name,
                    "avatar": avatar,
                    "name_color": name_color,
                });
                // Absent from a hub that does not send it: the webview keeps
                // the crest it has. Null when the member took it off.
                if let Some(crest) = crest {
                    fields["crest"] = serde_json::to_value(crest).unwrap_or_default();
                }
                // A cached crest image is a path on the hub, as on /users.
                self.emit(
                    "member-updated",
                    crate::admin::with_absolute_crest(fields, &self.hub_url),
                )
            }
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
            // The identity frames (identity-control.md §5-§6): the device
            // layer and the identity status screens act on them.
            e @ (Event::DmDevicesChanged { .. }
            | Event::IdentityControlChanged { .. }
            | Event::IdentityRecoveryRequested { .. }
            | Event::RecoveryApprovalRequested { .. }
            | Event::RecoveryAdminDecisionNeeded { .. }) => {
                crate::identity_layer::on_socket_event(app, &self.hub_id, &e);
            }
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
) -> Result<(), String> {
    let hub_url = {
        let hubs = state.hubs.lock().unwrap();
        let s = hubs.get(hub_id).ok_or("Hub not connected")?;
        // A room on this socket ends with it. The SDK is reconnecting already
        // and joins the room again; `hub-ws-status` says when.
        let voice = state.voice.lock().unwrap();
        let carries_room = voice
            .as_ref()
            .and_then(|v| v.carrier.as_ref())
            .is_some_and(|tx| tx.same_channel(&s.ws_tx));
        if carries_room
            && !s.ws_task.is_finished()
            && *s.client.state().borrow() != ConnectionState::Closed
        {
            return Ok(());
        }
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

    let (old_task, hub_id_clone) = {
        let mut hubs = state.hubs.lock().unwrap();
        let session = hubs.get_mut(hub_id).ok_or("Hub vanished mid-reauth")?;
        let old_task = std::mem::replace(&mut session.ws_task, tokio::spawn(async {}));
        (old_task, session.hub_id.clone())
    };
    old_task.abort();

    let ws = spawn_ws_task(hub_id_clone.clone(), hub_url, reauth, app.clone())
        .await
        .map_err(|e| format!("ws reconnect: {e}"))?;

    {
        let mut hubs = state.hubs.lock().unwrap();
        if let Some(session) = hubs.get_mut(hub_id) {
            session.client = ws.client;
            session.ws_tx = ws.cmd_tx;
            session.ws_task = ws.task;
            session.socket_parked = ws.parked;
        }
    }

    println!("Re-authenticated with hub {}", &hub_id_clone[..16]);
    Ok(())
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

    /// A hub that answers /info and refuses every socket upgrade with `status`.
    async fn refusing_hub(status: u16) -> String {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move {
            while let Ok((mut sock, _)) = listener.accept().await {
                let mut buf = [0u8; 4096];
                let n = sock.read(&mut buf).await.unwrap_or(0);
                let (code, body) = if buf[..n].starts_with(b"GET /info ") {
                    (
                        200,
                        r#"{"name":"t","public_key":"k","version":"0","capabilities":[]}"#,
                    )
                } else {
                    (status, "refused")
                };
                let reply = format!(
                    "HTTP/1.1 {code} X\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = sock.write_all(reply.as_bytes()).await;
            }
        });
        url
    }

    async fn socket_on(url: &str) -> EventStream {
        let client = Client::connect(
            url,
            wavvon_sdk::Identity::from_seed([7; 32]),
            wavvon_sdk::ConnectOptions {
                session: Some(AuthSession {
                    token: "tok".into(),
                    scope: "lobby".into(),
                    canonical_pubkey: "me".into(),
                }),
                ..Default::default()
            },
        )
        .await
        .unwrap();
        let stream = client.events(stream_options());
        assert!(stream.when_open(OPEN_TIMEOUT).await.is_err());
        stream
    }

    #[tokio::test]
    async fn a_socket_the_hub_refuses_parks_the_session() {
        let url = refusing_hub(403).await;
        assert!(refused_a_socket(&mut socket_on(&url).await).await);
    }

    #[tokio::test]
    async fn any_other_end_is_still_a_failure() {
        let url = refusing_hub(404).await;
        assert!(!refused_a_socket(&mut socket_on(&url).await).await);
    }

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
