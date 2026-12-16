use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use tokio::sync::mpsc;
use tokio::task::JoinHandle;

// ---------------------------------------------------------------------------
// Voice roster type alias
// ---------------------------------------------------------------------------

pub(crate) type VoiceRosterMaps = Option<(
    std::sync::Arc<tokio::sync::RwLock<HashMap<u16, f32>>>,
    std::sync::Arc<tokio::sync::RwLock<HashMap<u16, String>>>,
)>;

/// What the connection readout shows, per hub, as its socket measures it.
///
/// The figures come from the SDK's event stream (median round trip with its
/// mean absolute deviation, the same ones the web client shows), copied here
/// on every pong so the `connection_stats` command can read them without
/// holding the stream.
#[derive(Default)]
pub(crate) struct ConnStats {
    /// Round trip from the last probes; `None` before the first pong.
    pub rtt: Option<wavvon_sdk::RttStats>,
    /// The relay's outbound-loss figure from the most recent pong.
    pub outbound_loss_pct: Option<f32>,
}

// ---------------------------------------------------------------------------
// Shared application state
// ---------------------------------------------------------------------------

pub(crate) struct AppState {
    /// Blocked public keys: the voice pipeline drops their
    /// audio. Outlives voice sessions, so a call joined later starts silenced.
    pub voice_silenced: std::sync::Arc<std::sync::RwLock<HashSet<String>>>,
    /// Live hub sessions keyed by hub_id (the hub's public_key).
    pub hubs: Mutex<HashMap<String, HubSession>>,
    /// Connection figures per hub_id, written by that hub's socket task.
    pub conn_stats: Mutex<HashMap<String, ConnStats>>,
    /// Currently active hub_id (what the UI is showing).
    pub active_hub: Mutex<Option<String>>,
    /// Voice session (only one at a time across all hubs).
    pub voice: Mutex<Option<VoiceSession>>,
    pub http_client: reqwest::Client,
}

pub(crate) struct HubSession {
    pub hub_id: String,
    pub hub_name: String,
    pub hub_url: String,
    pub hub_icon: Option<String>,
    pub token: String,
    /// The identity this hub attributes our actions to, as /auth/verify
    /// reported it. Not always this device's own pubkey: an entropy-holding
    /// identity presents a self-signed cert at auth, and a hub that has never
    /// seen it before seats the *master* as the user (the hub's
    /// resolve_canonical_identity). Everything the hub verifies — a DM
    /// envelope's signature, the owner of a published DH key — is checked
    /// against this, so it is what we sign and claim as.
    pub canonical_pubkey: String,
    pub ws_tx: mpsc::UnboundedSender<WsCommand>,
    pub ws_task: JoinHandle<()>,
}

pub(crate) enum WsCommand {
    Subscribe(String),
    Unsubscribe(String),
    /// Joins a voice room on this socket through the SDK: the socket's event
    /// stream is lent to the room until it ends.
    JoinVoice(Box<crate::voice_room::JoinRequest>),
    /// The paired-device carrier (see `wavvon_voice::legacy`): the room is
    /// joined, spoken for and keyed by the shell itself.
    VoiceJoin {
        channel_id: String,
    },
    VoiceLeave {
        channel_id: String,
    },
    VoiceSpeaking {
        channel_id: String,
        speaking: bool,
    },
    /// Paired-device carrier: our sender-key bundles for one or more
    /// recipients in `channel_id` (voice-transport-v2.md).
    VoiceKeyOffer {
        channel_id: String,
        bundles: Vec<crate::types::VoiceKeyBundleInfo>,
    },
    Typing {
        channel_id: String,
        typing: bool,
    },
    DmTyping {
        conversation_id: String,
        typing: bool,
    },
    Raw(String),
}

#[derive(Clone, Debug)]
pub(crate) struct ZoneInfo {
    pub attenuation: crate::types::AttenuationConfigInfo,
    /// pubkey → position
    pub positions: HashMap<String, Vec<f64>>,
}

pub(crate) struct VoiceSession {
    pub channel_id: String,
    pub hub_id: String,
    pub stop_tx: std::sync::mpsc::Sender<()>,
    /// Self-mute / self-deafen flags shared with the audio pipeline. Setting
    /// either flips behavior in the running send/recv tasks without going
    /// through a control channel.
    pub muted: std::sync::Arc<std::sync::atomic::AtomicBool>,
    pub deafened: std::sync::Arc<std::sync::atomic::AtomicBool>,
    /// Shared with the audio pipeline's receive task.
    pub gain_map: std::sync::Arc<tokio::sync::RwLock<HashMap<u16, f32>>>,
    /// sender_id → pubkey, updated on voice_roster_update WS messages.
    pub roster_map: std::sync::Arc<tokio::sync::RwLock<HashMap<u16, String>>>,
    /// sender_id → inbound loss, folded by the pipeline's receive task from
    /// every packet that opened and decoded. What the connection readout
    /// shows, and the only thing in the app that says whether voice is
    /// actually arriving.
    pub inbound_loss:
        std::sync::Arc<tokio::sync::RwLock<HashMap<u16, wavvon_voice::pipeline::LossTracker>>>,
    /// Active voice zones: zone_id → ZoneInfo
    pub voice_zones: std::sync::Arc<std::sync::Mutex<HashMap<String, ZoneInfo>>>,
    /// My own position per zone: zone_id → Vec<f64>
    pub my_position: std::sync::Arc<std::sync::Mutex<HashMap<String, Vec<f64>>>>,
    /// The room, once the SDK has joined it. Empty while the join is in
    /// flight, after the room ended (a kick), and for a paired device's room.
    pub room: std::sync::Arc<Mutex<Option<wavvon_sdk::voice::Voice>>>,
    /// A paired device's carrier: the data channel the ws task connects
    /// and the key state its key distribution maintains. `None` for every
    /// room the SDK carries.
    pub legacy: Option<wavvon_voice::LegacyHandles>,
    /// Shared with the audio pipeline's send task -- set by
    /// `soundboard_play_clip` to mix a decoded clip into the outbound
    /// stream (soundboard.md §1).
    pub active_clip: std::sync::Arc<std::sync::Mutex<Option<wavvon_voice::soundboard::ActiveClip>>>,
    /// The pipeline's capture/encode sample rate -- a clip must be
    /// resampled to this rate before being placed in `active_clip`.
    pub opus_rate: u32,
    /// Set when the room belongs to an allied hub: the voice-only presence we
    /// hold there, which lives exactly as long as the call. Never in `hubs`
    /// — it is not a hub the user joined.
    pub visit: Option<VoiceVisit>,
}

pub(crate) enum VoiceVisit {
    /// An SDK room on a client of its own; the task reads its events.
    Sdk {
        task: JoinHandle<()>,
        client: wavvon_sdk::Client,
    },
    /// A paired device's voice-only socket.
    Legacy {
        ws_tx: mpsc::UnboundedSender<WsCommand>,
        task: JoinHandle<()>,
    },
}

// ---------------------------------------------------------------------------
// Session helpers (shared across command modules)
// ---------------------------------------------------------------------------

/// Get the active session details (hub_url, token) or error if no hub selected.
pub(crate) fn active_session(state: &AppState) -> Result<(String, String), String> {
    let active_id = state
        .active_hub
        .lock()
        .unwrap()
        .clone()
        .ok_or("No active hub")?;
    let hubs = state.hubs.lock().unwrap();
    let s = hubs.get(&active_id).ok_or("Active hub not connected")?;
    Ok((s.hub_url.clone(), s.token.clone()))
}

/// The canonical pubkey of the active session, if a hub has told us one.
pub(crate) fn active_canonical_pubkey(state: &AppState) -> Option<String> {
    let active_id = state.active_hub.lock().unwrap().clone()?;
    let hubs = state.hubs.lock().unwrap();
    hubs.get(&active_id).map(|s| s.canonical_pubkey.clone())
}

/// The session for `hub_url` when given, else the active one: for commands
/// that usually act on the open hub but may reach another (Activity, counts).
pub(crate) fn session_or_active(
    state: &AppState,
    hub_url: Option<String>,
) -> Result<(String, String), String> {
    match hub_url {
        Some(url) => {
            let token = session_for_url(state, &url)?;
            Ok((url.trim_end_matches('/').to_string(), token))
        }
        None => active_session(state),
    }
}

/// Look up a session by hub_url (for commands that receive an explicit hub_url parameter).
pub(crate) fn session_for_url(state: &AppState, hub_url: &str) -> Result<String, String> {
    let normalized = hub_url.trim_end_matches('/').to_string();
    let hubs = state.hubs.lock().unwrap();
    hubs.values()
        .find(|s| s.hub_url.trim_end_matches('/') == normalized)
        .map(|s| s.token.clone())
        .ok_or_else(|| format!("No active session for hub: {hub_url}"))
}

/// Get the active session's WS sender.
pub(crate) fn active_ws_tx(state: &AppState) -> Result<mpsc::UnboundedSender<WsCommand>, String> {
    let active_id = state
        .active_hub
        .lock()
        .unwrap()
        .clone()
        .ok_or("No active hub")?;
    let hubs = state.hubs.lock().unwrap();
    let s = hubs.get(&active_id).ok_or("Active hub not connected")?;
    Ok(s.ws_tx.clone())
}
