//! A voice room carried by `wavvon-sdk`: it joins, keys, seals, opens and
//! paces; this module is the shell's side of it. It feeds the room the
//! packets the audio pipeline encodes, hands the pipeline what the room
//! opened, and turns the room's typed events back into the webview events the
//! frontend has always listened to.

use crate::local_store::load_voice_gains;
use crate::state::{AppState, ZoneInfo};
use crate::types::AttenuationConfigInfo;
use std::collections::HashMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::{Arc, Mutex, Weak};
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::mpsc;
use wavvon_sdk::error::VoiceError;
use wavvon_sdk::events::VoiceParticipantInfo;
use wavvon_sdk::voice::{Participant, Voice, VoiceEvent, Zone};
use wavvon_sdk::{Error, Event, EventStream};
use wavvon_voice::{InFrame, OutFrame};

/// A join the ws task is asked to run on its socket.
pub(crate) struct JoinRequest {
    pub channel_id: String,
    /// The session's slot for the room. Weak: a session that was torn down
    /// while the join was in flight has nobody left to want the room.
    pub room: Weak<Mutex<Option<Voice>>>,
    /// The audio thread's runtime, where sealing and sending run.
    pub rt: tokio::runtime::Handle,
    pub opus_out: mpsc::UnboundedReceiver<OutFrame>,
    pub frames_in: mpsc::UnboundedSender<InFrame>,
}

/// Emits webview events tagged with the hub the room lives on.
#[derive(Clone)]
pub(crate) struct Emit {
    pub app: AppHandle,
    pub hub_id: String,
}

impl Emit {
    pub fn emit(&self, name: &str, fields: serde_json::Value) {
        let mut payload = fields;
        if let Some(object) = payload.as_object_mut() {
            object.insert("hub_id".into(), self.hub_id.clone().into());
        }
        let _ = self.app.emit(name, payload);
    }

    /// What the frontend is told when a join fails: the refusal as a hub
    /// error (it leaves and clears its "joining" state on `voice_join`), and for
    /// a transport failure the same wording the web client uses.
    pub fn join_failed(&self, hub_url: &str, started: std::time::Instant, error: &Error) {
        eprintln!("voice: join failed: {error}");
        let message = match error {
            Error::Voice(VoiceError::Refused(message)) => message.clone(),
            Error::Voice(VoiceError::Transport(detail)) => {
                self.emit(
                    "voice-transport-failed",
                    serde_json::json!({
                        "url": hub_url,
                        "elapsed_ms": started.elapsed().as_millis() as u64,
                        "detail": detail,
                    }),
                );
                "Could not reach the hub's voice relay".to_string()
            }
            other => other.to_string(),
        };
        self.emit(
            "hub-error",
            serde_json::json!({ "context": "voice_join", "message": message }),
        );
    }
}

/// The session's maps the pipeline and the proximity maths read.
struct Maps {
    gain_map: Arc<tokio::sync::RwLock<HashMap<u16, f32>>>,
    roster_map: Arc<tokio::sync::RwLock<HashMap<u16, String>>>,
    voice_zones: Arc<Mutex<HashMap<String, ZoneInfo>>>,
    my_position: Arc<Mutex<HashMap<String, Vec<f64>>>>,
}

fn maps(app: &AppHandle, channel_id: &str) -> Option<Maps> {
    let state = app.try_state::<AppState>()?;
    let lock = state.voice.lock().ok()?;
    lock.as_ref()
        .filter(|s| s.channel_id == channel_id)
        .map(|s| Maps {
            gain_map: s.gain_map.clone(),
            roster_map: s.roster_map.clone(),
            voice_zones: s.voice_zones.clone(),
            my_position: s.my_position.clone(),
        })
}

fn by_key(list: Vec<Participant>) -> HashMap<String, Participant> {
    list.into_iter()
        .map(|p| (p.public_key.clone(), p))
        .collect()
}

type Reclaim = Pin<Box<dyn Future<Output = Option<EventStream>> + Send>>;

/// A joined room and what the shell keeps about it between events.
pub(crate) struct RoomRun {
    pub voice: Voice,
    /// Resolves when the room ends (left, kicked, or its stream died), with
    /// the stream it was lent, if any.
    pub reclaim: Reclaim,
    channel_id: String,
    slot: Weak<Mutex<Option<Voice>>>,
    frames_in: mpsc::UnboundedSender<InFrame>,
    /// The room as the shell last told the frontend, by public key.
    roster: HashMap<String, Participant>,
    kicked: bool,
    /// Why the hub refused the last rejoin, in its words.
    refusal: Option<String>,
}

impl RoomRun {
    /// Takes a room that has just been joined into service: the session's
    /// slot, the task that seals and sends, and the first `voice-joined`.
    /// `None` when the session was torn down meanwhile; the room is left.
    pub async fn start(emit: &Emit, voice: Voice, req: JoinRequest) -> Option<Self> {
        let Some(slot) = req.room.upgrade() else {
            let _ = voice.leave().await;
            return None;
        };
        *slot.lock().unwrap_or_else(|e| e.into_inner()) = Some(voice.clone());

        // Sealing and sending live on the audio thread's runtime, fed by the
        // encoder, so a busy UI or command path never delays a frame.
        let sender = voice.clone();
        let mut opus_out = req.opus_out;
        req.rt.spawn(async move {
            // What was encoded while the join was in flight is stale: sent now,
            // paced at real time, it would play seconds late.
            while opus_out.try_recv().is_ok() {}
            let mut last_error = String::new();
            while let Some(frame) = opus_out.recv().await {
                match sender.send_opus(&frame.opus).await {
                    Ok(()) => last_error.clear(),
                    // The floor not granted yet, or the room already ending:
                    // the relay would have dropped the frame anyway.
                    Err(Error::Voice(VoiceError::MayNotSpeak | VoiceError::NotInRoom)) => {}
                    Err(e) => {
                        let text = e.to_string();
                        if text != last_error {
                            eprintln!("voice: could not send a frame: {text}");
                            last_error = text;
                        }
                    }
                }
            }
        });

        let reclaim_voice = voice.clone();
        let roster = by_key(voice.roster());
        let run = Self {
            channel_id: voice.channel_id(),
            reclaim: Box::pin(async move { reclaim_voice.reclaim_stream().await }),
            slot: Arc::downgrade(&slot),
            frames_in: req.frames_in,
            roster,
            kicked: false,
            refusal: None,
            voice,
        };
        run.announce(emit);
        Some(run)
    }

    /// Tells the pipeline and the frontend the room as it is after a join.
    fn announce(&self, emit: &Emit) {
        let list = self.voice.roster();
        self.apply_roster(emit, &list);
        self.apply_zones(emit, &self.voice.zones());
        let participants: Vec<VoiceParticipantInfo> = list.iter().map(info_of).collect();
        emit.emit(
            "voice-joined",
            serde_json::json!({
                "channel_id": self.channel_id,
                "participants": participants,
                "may_speak": self.voice.may_speak(),
            }),
        );
    }

    /// The room is over: its slot is empty again. One that nobody left (the
    /// rejoin after a drop failed) is reported, so the app leaves it too. With
    /// no reason from the hub the app words it.
    pub fn end(&self, emit: &Emit) {
        let Some(slot) = self.slot.upgrade() else {
            return;
        };
        let held = slot.lock().unwrap_or_else(|e| e.into_inner()).take();
        if held.is_some() && !self.kicked {
            emit.emit(
                "hub-error",
                serde_json::json!({
                    "context": "voice_lost",
                    "message": self.refusal.as_deref().unwrap_or_default(),
                }),
            );
        }
    }

    /// Handles one thing the room reported. An event that is not about the
    /// room (a lent stream carries them all) is handed back.
    pub fn on_event(&mut self, emit: &Emit, event: Result<VoiceEvent, Error>) -> Option<Event> {
        let event = match event {
            Ok(event) => event,
            Err(e) => {
                self.on_error(emit, e);
                return None;
            }
        };
        let channel_id = self.channel_id.clone();
        match event {
            VoiceEvent::Audio(frame) => {
                let _ = self.frames_in.send(InFrame {
                    sender_id: frame.sender_id,
                    from: frame.from,
                    whisper: frame.whisper,
                    ctr: frame.ctr,
                    opus: frame.opus,
                });
            }
            VoiceEvent::Roster(list) => self.on_roster(emit, list),
            VoiceEvent::Speaking {
                public_key,
                speaking,
            } => emit.emit(
                "voice-participant-speaking",
                serde_json::json!({
                    "channel_id": channel_id,
                    "public_key": public_key,
                    "speaking": speaking,
                }),
            ),
            VoiceEvent::Zones(zones) => {
                self.apply_zones(emit, &zones);
                emit.emit(
                    "voice-zone-state",
                    serde_json::json!({ "zones": zones.iter().map(zone_json).collect::<Vec<_>>() }),
                );
            }
            VoiceEvent::Position {
                zone_id,
                public_key,
                position,
            } => {
                if let Some(m) = maps(&emit.app, &channel_id) {
                    if let Some(zone) = m.voice_zones.lock().unwrap().get_mut(&zone_id) {
                        zone.positions.insert(public_key.clone(), position.clone());
                    }
                    crate::ws::recompute_proximity_gains(
                        &m.voice_zones,
                        &m.my_position,
                        &m.roster_map,
                        &m.gain_map,
                        &load_voice_gains(),
                    );
                }
                // Not tagged with a hub: the zone id is the key.
                let _ = emit.app.emit(
                    "voice-position-updated",
                    serde_json::json!({
                        "zone_id": zone_id,
                        "pubkey": public_key,
                        "position": position,
                    }),
                );
            }
            VoiceEvent::PositionRefused { reason } => emit.emit(
                "hub-error",
                serde_json::json!({ "context": "voice_position_update", "message": reason }),
            ),
            VoiceEvent::TalkGranted => emit.emit(
                "voice-talk-granted",
                serde_json::json!({ "channel_id": channel_id }),
            ),
            VoiceEvent::MoveRequested {
                target_channel_id,
                target_channel_name,
                source_channel_id,
                event_id,
                auto,
            } => emit.emit(
                "voice-move",
                serde_json::json!({
                    "target_channel_id": target_channel_id,
                    "target_channel_name": target_channel_name,
                    "source_channel_id": source_channel_id,
                    "event_id": event_id,
                    "auto": auto,
                }),
            ),
            VoiceEvent::Kicked => {
                self.kicked = true;
                emit.emit(
                    "voice-kicked",
                    serde_json::json!({ "channel_id": channel_id }),
                );
            }
            VoiceEvent::Rejoining => {
                self.refusal = None;
                eprintln!("voice: the socket dropped; the room is joining again")
            }
            VoiceEvent::Rejoined => {
                self.channel_id = self.voice.channel_id();
                self.roster = by_key(self.voice.roster());
                self.announce(emit);
            }
            VoiceEvent::KeySkipped { public_key, reason } => {
                eprintln!("voice: no key for {public_key}: {reason}")
            }
            VoiceEvent::Hands { public_keys } => emit.emit(
                "voice-hands",
                serde_json::json!({ "channel_id": channel_id, "public_keys": public_keys }),
            ),
            VoiceEvent::Pins { public_keys } => emit.emit(
                "voice-pins",
                serde_json::json!({ "channel_id": channel_id, "public_keys": public_keys }),
            ),
            VoiceEvent::SelfState {
                public_key,
                muted,
                deafened,
            } => emit.emit(
                "voice-participant-self-state",
                serde_json::json!({
                    "channel_id": channel_id,
                    "public_key": public_key,
                    "muted": muted,
                    "deafened": deafened,
                }),
            ),
            VoiceEvent::Whisper { public_key, active } => emit.emit(
                if active {
                    "voice-whisper-started"
                } else {
                    "voice-whisper-stopped"
                },
                serde_json::json!({ "sender_pubkey": public_key }),
            ),
            VoiceEvent::Other(event) => return Some(*event),
        }
        None
    }

    fn on_error(&mut self, emit: &Emit, error: Error) {
        match error {
            // The room names the hub frame it answers as `context: message`.
            Error::Voice(VoiceError::Refused(text)) => {
                let (context, message) = split_refusal(&text);
                self.refusal = Some(message.to_string());
                emit.emit(
                    "hub-error",
                    serde_json::json!({ "context": context, "message": message }),
                );
            }
            other => eprintln!("voice: {other}"),
        }
    }

    /// The hub reports who is in the room; the frontend is told who joined
    /// and who left from what changed, then the roster itself.
    fn on_roster(&mut self, emit: &Emit, list: Vec<Participant>) {
        let now = by_key(list.clone());
        let (joined, left) = roster_changes(&self.roster, &list);
        for p in joined {
            emit.emit(
                "voice-participant-joined",
                serde_json::json!({
                    "channel_id": self.channel_id,
                    "participant": info_of(p),
                }),
            );
        }
        for public_key in left {
            emit.emit(
                "voice-participant-left",
                serde_json::json!({
                    "channel_id": self.channel_id,
                    "public_key": public_key,
                }),
            );
        }
        self.roster = now;
        self.apply_roster(emit, &list);
        emit.emit(
            "voice-roster-update",
            serde_json::json!({
                "channel_id": self.channel_id,
                "participants": list.iter().map(|p| serde_json::json!({
                    "sender_id": p.sender_id,
                    "public_key": p.public_key,
                    "display_name": p.display_name,
                })).collect::<Vec<_>>(),
            }),
        );
    }

    /// The pipeline's sender_id -> public key map, with each newcomer's stored gain.
    fn apply_roster(&self, emit: &Emit, list: &[Participant]) {
        let Some(m) = maps(&emit.app, &self.channel_id) else {
            return;
        };
        let stored = load_voice_gains();
        let entries: Vec<(u16, String)> = list
            .iter()
            .map(|p| (p.sender_id, p.public_key.clone()))
            .collect();
        tokio::spawn(async move {
            let mut roster = m.roster_map.write().await;
            let mut gains = m.gain_map.write().await;
            roster.clear();
            for (sender_id, public_key) in entries {
                let gain = stored.get(&public_key).copied().unwrap_or(1.0);
                roster.insert(sender_id, public_key);
                gains.entry(sender_id).or_insert(gain);
            }
        });
    }

    /// The shell's own copy of the room's zones, for the attenuation.
    fn apply_zones(&self, emit: &Emit, zones: &[Zone]) {
        let Some(m) = maps(&emit.app, &self.channel_id) else {
            return;
        };
        {
            let mut map = m.voice_zones.lock().unwrap();
            map.clear();
            for zone in zones {
                let attenuation: Option<AttenuationConfigInfo> =
                    serde_json::from_value(zone.attenuation.clone()).ok();
                match attenuation {
                    Some(attenuation) => {
                        map.insert(
                            zone.zone_id.clone(),
                            ZoneInfo {
                                attenuation,
                                positions: zone.positions.clone(),
                            },
                        );
                    }
                    None => eprintln!("voice: zone {} has an unreadable attenuation", zone.zone_id),
                }
            }
        }
        crate::ws::recompute_proximity_gains(
            &m.voice_zones,
            &m.my_position,
            &m.roster_map,
            &m.gain_map,
            &load_voice_gains(),
        );
    }
}

/// Who is new in `now`, and who is gone from it, against what the frontend
/// was last told.
fn roster_changes<'a>(
    before: &'a HashMap<String, Participant>,
    now: &'a [Participant],
) -> (Vec<&'a Participant>, Vec<&'a str>) {
    let joined = now
        .iter()
        .filter(|p| !before.contains_key(&p.public_key))
        .collect();
    let left = before
        .keys()
        .filter(|public_key| !now.iter().any(|p| &p.public_key == *public_key))
        .map(String::as_str)
        .collect();
    (joined, left)
}

/// The room reports a hub refusal as `context: message`; the frontend
/// matches on the context.
fn split_refusal(text: &str) -> (&str, &str) {
    text.split_once(": ").unwrap_or(("voice", text))
}

/// What the hub says about a participant that the room keeps: mute and deafen
/// arrive as their own events.
fn info_of(p: &Participant) -> VoiceParticipantInfo {
    VoiceParticipantInfo {
        public_key: p.public_key.clone(),
        device_record: None,
        device_chain: None,
        display_name: p.display_name.clone(),
        sender_id: Some(p.sender_id),
        visiting_from: p.visiting_from.clone(),
        muted: false,
        deafened: false,
    }
}

fn zone_json(zone: &Zone) -> serde_json::Value {
    serde_json::json!({
        "zone_id": zone.zone_id,
        "name": zone.name,
        "coordinate_system": zone.coordinate_system,
        "attenuation": zone.attenuation,
        "positions": zone.positions,
    })
}

/// The task for a room that has a socket of its own (an alliance visit): it
/// has no other events to forward, so it only runs the room.
pub(crate) fn spawn_visit_pump(
    emit: Emit,
    voice: Voice,
    req: JoinRequest,
) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        let Some(mut run) = RoomRun::start(&emit, voice, req).await else {
            return;
        };
        loop {
            tokio::select! {
                biased;
                event = run.voice.next() => match event {
                    Some(event) => {
                        run.on_event(&emit, event);
                    }
                    None => break,
                },
                _ = &mut run.reclaim => break,
            }
        }
        run.end(&emit);
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn person(public_key: &str, sender_id: u16) -> Participant {
        Participant {
            public_key: public_key.to_string(),
            sender_id,
            device_id: None,
            display_name: Some(public_key.to_uppercase()),
            visiting_from: None,
        }
    }

    #[test]
    fn a_visitor_keeps_the_hub_that_vouched_for_them() {
        let visitor = Participant {
            visiting_from: Some("Officina".into()),
            ..person("peer", 2)
        };
        assert_eq!(info_of(&visitor).visiting_from.as_deref(), Some("Officina"));
        assert_eq!(info_of(&person("me", 1)).visiting_from, None);
    }

    fn known(people: &[Participant]) -> HashMap<String, Participant> {
        people
            .iter()
            .map(|p| (p.public_key.clone(), p.clone()))
            .collect()
    }

    #[test]
    fn a_roster_change_names_who_joined_and_who_left() {
        let before = known(&[person("a", 0), person("b", 1)]);
        let now = [person("b", 1), person("c", 2)];
        let (joined, left) = roster_changes(&before, &now);
        assert_eq!(
            joined
                .iter()
                .map(|p| p.public_key.as_str())
                .collect::<Vec<_>>(),
            ["c"]
        );
        assert_eq!(left, ["a"]);
    }

    #[test]
    fn an_unchanged_roster_changes_nothing() {
        let people = [person("a", 0), person("b", 1)];
        let before = known(&people);
        let (joined, left) = roster_changes(&before, &people);
        assert!(joined.is_empty() && left.is_empty());
    }

    #[test]
    fn a_rejoin_under_a_new_slot_is_not_a_new_participant() {
        // The frontend keys people by public key; a new sender id alone is no one new.
        let before = known(&[person("a", 0)]);
        let now = [person("a", 7)];
        let (joined, left) = roster_changes(&before, &now);
        assert!(joined.is_empty() && left.is_empty());
    }

    #[test]
    fn a_refusal_is_split_into_the_context_the_frontend_matches_on() {
        assert_eq!(
            split_refusal("voice_position_update: unknown zone"),
            ("voice_position_update", "unknown zone")
        );
        assert_eq!(split_refusal("no prefix here"), ("voice", "no prefix here"));
    }

    #[test]
    fn a_participant_is_told_to_the_frontend_without_mute_state_it_does_not_have() {
        let info = info_of(&person("a", 3));
        assert_eq!(info.public_key, "a");
        assert_eq!(info.display_name.as_deref(), Some("A"));
        assert!(!info.muted && !info.deafened);
    }
}
