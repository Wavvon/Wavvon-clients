use crate::local_store::load_voice_gains;
use crate::state::{AppState, WsCommand, ZoneInfo};
use crate::types::{AttenuationConfigInfo, WsServerMessage};
use futures_util::{SinkExt, StreamExt};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::mpsc;
use tokio::task::JoinHandle;
use tokio_tungstenite::tungstenite::Message as WsMessage;

/// What goes in the socket URL: a single-use ticket from `POST /ws/ticket`,
/// so the session token stays out of URLs (and the proxy logs that keep
/// them); the token itself from a hub without the route, or if the ticket
/// could not be had.
async fn ws_credential(app: &AppHandle, hub_url: &str, token: &str) -> String {
    let client = app.state::<AppState>().http_client.clone();
    let ticket = async {
        let resp = client
            .post(format!("{hub_url}/ws/ticket"))
            .bearer_auth(token)
            .send()
            .await
            .ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let body: serde_json::Value = resp.json().await.ok()?;
        body["ticket"].as_str().map(str::to_string)
    };
    match ticket.await {
        Some(t) => format!("ticket={t}"),
        None => format!("token={token}"),
    }
}

type RtcAnswerSlot =
    std::sync::Arc<std::sync::Mutex<Option<tokio::sync::oneshot::Sender<Result<String, String>>>>>;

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

pub(crate) async fn spawn_ws_task(
    hub_id: String,
    hub_url: String,
    token: String,
    app: AppHandle,
) -> Result<(mpsc::UnboundedSender<WsCommand>, JoinHandle<()>), String> {
    let ws_url = hub_url
        .replace("http://", "ws://")
        .replace("https://", "wss://");
    let url = format!(
        "{ws_url}/ws?{}",
        ws_credential(&app, &hub_url, &token).await
    );

    let (ws_stream, _) = tokio_tungstenite::connect_async(&url)
        .await
        .map_err(|e| format!("WebSocket connect failed: {e}"))?;

    let (mut ws_tx, mut ws_rx) = ws_stream.split();
    let (cmd_tx, mut cmd_rx) = mpsc::unbounded_channel::<WsCommand>();
    // A clone moved into the receive loop below, so voice-key handlers
    // (spawned off the loop to do async HTTP/HKDF work) can feed a built
    // `VoiceKeyOffer` back through the same outbound-JSON path as every
    // other WsCommand, without threading a second channel through.
    let cmd_tx_for_task = cmd_tx.clone();
    let hub_id_for_task = hub_id.clone();
    // Where the receive loop hands the hub's `voice_rtc_answer` (or its
    // refusal) to the voice connect waiting for it.
    let rtc_answer: RtcAnswerSlot = Default::default();

    let _ = app.emit(
        "hub-ws-status",
        serde_json::json!({ "hub_id": hub_id_for_task, "connected": true }),
    );

    let status_app = app.clone();
    let status_hub_id = hub_id_for_task.clone();
    let task = tokio::spawn(async move {
        // Round-trip probe. The hub echoes the nonce untouched and keeps no
        // state, so the nonce is simply the millisecond we sent it.
        let mut probe = tokio::time::interval(std::time::Duration::from_secs(2));
        probe.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            tokio::select! {
                _ = probe.tick() => {
                    let nonce = std::time::SystemTime::now()
                        .duration_since(std::time::UNIX_EPOCH)
                        .map(|d| d.as_millis() as i64)
                        .unwrap_or(0);
                    let json = serde_json::json!({ "type": "ping", "nonce": nonce }).to_string();
                    if ws_tx.send(WsMessage::Text(json.into())).await.is_err() {
                        break;
                    }
                }
                maybe_msg = ws_rx.next() => {
                    match maybe_msg {
                        Some(Ok(WsMessage::Text(text))) => {
                            match serde_json::from_str::<WsServerMessage>(&text) {
                                Err(e) => {
                                    // A known type whose payload does not parse lands
                                    // here, not in Other: say so, or the event is just gone.
                                    let kind = serde_json::from_str::<serde_json::Value>(&text)
                                        .ok()
                                        .and_then(|v| v.get("type").and_then(|t| t.as_str()).map(str::to_string))
                                        .unwrap_or_else(|| "<untyped>".to_string());
                                    eprintln!("WS: could not parse hub event {kind:?}: {e}");
                                }
                                Ok(server_msg) => match server_msg {
                                    WsServerMessage::ChatMessage { channel_id, message } => {
                                        let _ = app.emit("chat-message", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "channel_id": channel_id,
                                            "message": message,
                                        }));
                                    }
                                    WsServerMessage::MessageEdited { channel_id, message } => {
                                        let _ = app.emit("chat-message-edited", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "channel_id": channel_id,
                                            "message": message,
                                        }));
                                    }
                                    WsServerMessage::MessageDeleted { channel_id, message_id } => {
                                        let _ = app.emit("chat-message-deleted", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "channel_id": channel_id,
                                            "message_id": message_id,
                                        }));
                                    }
                                    WsServerMessage::ReactionsUpdated { channel_id, message_id, reactions } => {
                                        let _ = app.emit("chat-reactions-updated", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "channel_id": channel_id,
                                            "message_id": message_id,
                                            "reactions": reactions,
                                        }));
                                    }
                                    WsServerMessage::Pong { nonce, outbound_loss_pct } => {
                                        let now = std::time::SystemTime::now()
                                            .duration_since(std::time::UNIX_EPOCH)
                                            .map(|d| d.as_millis() as i64)
                                            .unwrap_or(0);
                                        // A pong for a probe sent before a
                                        // reconnect reads as one large sample
                                        // and ages out of the window.
                                        if let Some(sent_at) = nonce {
                                            let rtt = (now - sent_at).clamp(0, 60_000) as u32;
                                            if let Some(state) = app.try_state::<crate::state::AppState>() {
                                                if let Ok(mut stats) = state.conn_stats.lock() {
                                                    let entry = stats
                                                        .entry(hub_id_for_task.clone())
                                                        .or_default();
                                                    entry.push_sample(rtt);
                                                    entry.outbound_loss_pct = outbound_loss_pct;
                                                }
                                            }
                                        }
                                    }
                                    WsServerMessage::Typing { channel_id, public_key, display_name, typing } => {
                                        let _ = app.emit("chat-typing", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "channel_id": channel_id,
                                            "public_key": public_key,
                                            "display_name": display_name,
                                            "typing": typing,
                                        }));
                                    }
                                    WsServerMessage::MemberStatus { public_key, status, custom } => {
                                        let _ = app.emit("member-status", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "public_key": public_key,
                                            "status": status,
                                            "custom": custom,
                                        }));
                                    }
                                    WsServerMessage::VoiceMove { target_channel_id, target_channel_name, source_channel_id, event_id, auto } => {
                                        let _ = app.emit("voice-move", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "target_channel_id": target_channel_id,
                                            "target_channel_name": target_channel_name,
                                            "source_channel_id": source_channel_id,
                                            "event_id": event_id,
                                            "auto": auto,
                                        }));
                                    }
                                    WsServerMessage::VoiceKicked { channel_id } => {
                                        let _ = app.emit("voice-kicked", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "channel_id": channel_id,
                                        }));
                                    }
                                    WsServerMessage::VoiceJoined { channel_id, participants, voice_token, may_speak } => {
                                        // Bind the WebRTC voice session with the token
                                        // (voice-transport-v3.md). Spawned so the WS receive
                                        // loop keeps running: it is what delivers the answer.
                                        let session_arcs = {
                                            let app_state = app.state::<AppState>();
                                            let lock = app_state.voice.lock().unwrap();
                                            lock.as_ref()
                                                .filter(|s| s.channel_id == channel_id)
                                                .map(|s| (s.transport.clone(), s.voice_keys.clone()))
                                        };
                                        if let Some((transport_arc, voice_keys)) = session_arcs {
                                            let connect_token = voice_token.clone();
                                            let failed_app = app.clone();
                                            let rtc_hub_url = hub_url.clone();
                                            let rtc_cmd_tx = cmd_tx_for_task.clone();
                                            let rtc_slot = rtc_answer.clone();
                                            let rtc_client = app.state::<AppState>().http_client.clone();
                                            tokio::spawn(async move {
                                                let started = std::time::Instant::now();
                                                let webrtc = crate::dm::hub_capabilities(&rtc_client, &rtc_hub_url)
                                                    .await
                                                    .iter()
                                                    .any(|c| c == "voice.webrtc");
                                                // A hub without it predates voice transport v3 and
                                                // speaks only WebTransport, which we no longer carry.
                                                let connected = if webrtc {
                                                    connect_webrtc(&rtc_hub_url, &connect_token, &rtc_cmd_tx, &rtc_slot).await
                                                } else {
                                                    Err(anyhow::anyhow!("the hub does not offer voice.webrtc"))
                                                };
                                                match connected {
                                                    Ok(t) => *transport_arc.write().await = Some(std::sync::Arc::new(t)),
                                                    Err(e) => {
                                                        tracing::error!("voice transport connect failed: {e}");
                                                        // Only logged before, so the room looked joined and stayed
                                                        // silent. The UI words it the same way the web client does.
                                                        let _ = failed_app.emit("voice-transport-failed", serde_json::json!({
                                                            "url": rtc_hub_url,
                                                            "elapsed_ms": started.elapsed().as_millis() as u64,
                                                            "detail": e.to_string(),
                                                        }));
                                                    }
                                                }
                                            });

                                            // V4 voice encryption: offer our sender key (already
                                            // generated by voice_join before the WS join) to
                                            // everyone already in the channel.
                                            let cmd_tx_join = cmd_tx_for_task.clone();
                                            let hub_url_join = hub_url.clone();
                                            let token_join = token.clone();
                                            let channel_id_join = channel_id.clone();
                                            let participants_join = participants.clone();
                                            let http_client_join = app.state::<AppState>().http_client.clone();
                                            tokio::spawn(async move {
                                                let Some(gen) = voice_keys.read().await.own else { return };
                                                let Ok(identity_path) = crate::identity::Identity::default_path() else { return };
                                                let Ok(identity) = crate::identity::Identity::load(&identity_path) else { return };
                                                let my_pubkey = identity.public_key_hex();
                                                let recipients: Vec<String> = participants_join
                                                    .iter()
                                                    .map(|p| p.public_key.clone())
                                                    .filter(|pk| pk != &my_pubkey)
                                                    .collect();
                                                if recipients.is_empty() {
                                                    return;
                                                }
                                                let bundles = crate::voice_keys::build_offer_bundles(&http_client_join, &hub_url_join, &token_join, &identity, &channel_id_join, &gen, &recipients).await;
                                                if !bundles.is_empty() {
                                                    let _ = cmd_tx_join.send(WsCommand::VoiceKeyOffer { channel_id: channel_id_join, bundles });
                                                }
                                            });
                                        }
                                        let _ = app.emit("voice-joined", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "channel_id": channel_id,
                                            "participants": participants,
                                            "may_speak": may_speak.unwrap_or(true),
                                        }));
                                    }
                                    WsServerMessage::VoiceHands { channel_id, public_keys } => {
                                        let _ = app.emit("voice-hands", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "channel_id": channel_id,
                                            "public_keys": public_keys,
                                        }));
                                    }
                                    WsServerMessage::VoicePins { channel_id, public_keys } => {
                                        let _ = app.emit("voice-pins", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "channel_id": channel_id,
                                            "public_keys": public_keys,
                                        }));
                                    }
                                    WsServerMessage::VoiceTalkGranted { channel_id, public_key } => {
                                        // Only our own floor changes anything here: the hub
                                        // knows us by the canonical key, not this device's.
                                        let mine = app
                                            .state::<AppState>()
                                            .hubs
                                            .lock()
                                            .unwrap()
                                            .get(&hub_id_for_task)
                                            .is_some_and(|s| s.canonical_pubkey == public_key);
                                        if mine {
                                            let _ = app.emit("voice-talk-granted", serde_json::json!({
                                                "hub_id": hub_id_for_task,
                                                "channel_id": channel_id,
                                            }));
                                        }
                                    }
                                    WsServerMessage::VoiceParticipantJoined { channel_id, participant } => {
                                        let _ = app.emit("voice-participant-joined", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "channel_id": channel_id,
                                            "participant": participant,
                                        }));
                                    }
                                    WsServerMessage::VoiceParticipantLeft { channel_id, public_key } => {
                                        // V4 voice encryption: rotate our sender key and re-offer
                                        // it to everyone still in the channel, so the departed
                                        // member can't decrypt future audio
                                        // (voice-transport-v2.md "Leave" flow).
                                        let rotate_ctx = {
                                            let app_state = app.state::<AppState>();
                                            let lock = app_state.voice.lock().unwrap();
                                            lock.as_ref()
                                                .filter(|s| s.channel_id == channel_id)
                                                .map(|s| (s.voice_keys.clone(), s.roster_map.clone()))
                                        };
                                        if let Some((voice_keys, roster_map)) = rotate_ctx {
                                            let cmd_tx_leave = cmd_tx_for_task.clone();
                                            let hub_url_leave = hub_url.clone();
                                            let token_leave = token.clone();
                                            let channel_id_leave = channel_id.clone();
                                            let departed = public_key.clone();
                                            let http_client_leave = app.state::<AppState>().http_client.clone();
                                            tokio::spawn(async move {
                                                let next_key_id = voice_keys.read().await.own.map(|g| g.key_id + 1).unwrap_or(1);
                                                let gen = crate::voice_keys::generate_sender_key(next_key_id);
                                                voice_keys.write().await.set_own(gen);

                                                let Ok(identity_path) = crate::identity::Identity::default_path() else { return };
                                                let Ok(identity) = crate::identity::Identity::load(&identity_path) else { return };
                                                let my_pubkey = identity.public_key_hex();

                                                let recipients: Vec<String> = {
                                                    let rm = roster_map.read().await;
                                                    rm.values().filter(|pk| *pk != &my_pubkey && *pk != &departed).cloned().collect()
                                                };
                                                if recipients.is_empty() {
                                                    return;
                                                }
                                                let bundles = crate::voice_keys::build_offer_bundles(&http_client_leave, &hub_url_leave, &token_leave, &identity, &channel_id_leave, &gen, &recipients).await;
                                                if !bundles.is_empty() {
                                                    let _ = cmd_tx_leave.send(WsCommand::VoiceKeyOffer { channel_id: channel_id_leave, bundles });
                                                }
                                            });
                                        }
                                        let _ = app.emit("voice-participant-left", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "channel_id": channel_id,
                                            "public_key": public_key,
                                        }));
                                    }
                                    WsServerMessage::VoiceParticipantSelfState { channel_id, public_key, muted, deafened } => {
                                        let _ = app.emit("voice-participant-self-state", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "channel_id": channel_id,
                                            "public_key": public_key,
                                            "muted": muted,
                                            "deafened": deafened,
                                        }));
                                    }
                                    WsServerMessage::VoiceParticipantSpeaking { channel_id, public_key, speaking } => {
                                        let _ = app.emit("voice-participant-speaking", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "channel_id": channel_id,
                                            "public_key": public_key,
                                            "speaking": speaking,
                                        }));
                                    }
                                    WsServerMessage::VoiceKeyReceived { channel_id, from_pubkey, ciphertext_hex, nonce_hex, .. } => {
                                        // V4 voice encryption: unwrap the sender's key and store
                                        // it for the pipeline's receive task to use once packets
                                        // arrive under this key_id.
                                        let ctx = {
                                            let app_state = app.state::<AppState>();
                                            let lock = app_state.voice.lock().unwrap();
                                            lock.as_ref().filter(|s| s.channel_id == channel_id).map(|s| s.voice_keys.clone())
                                        };
                                        if let Some(voice_keys) = ctx {
                                            let hub_url_recv = hub_url.clone();
                                            let token_recv = token.clone();
                                            let http_client_recv = app.state::<AppState>().http_client.clone();
                                            let from_pubkey2 = from_pubkey.clone();
                                            tokio::spawn(async move {
                                                let Ok(identity_path) = crate::identity::Identity::default_path() else { return };
                                                let Ok(identity) = crate::identity::Identity::load(&identity_path) else { return };
                                                // Canonical scalar on a paired device, seed-derived
                                                // otherwise -- same choice the DM path makes.
                                                let my_dh_sec = identity.e2e_dh_secret();
                                                let Some(dh_hex) = crate::dm::fetch_dh_key_http(&http_client_recv, &hub_url_recv, &token_recv, &from_pubkey2).await else { return };
                                                let Ok(dh_bytes) = hex::decode(&dh_hex) else { return };
                                                let Ok(dh_arr): Result<[u8; 32], _> = dh_bytes.try_into() else { return };
                                                let sender_pub = x25519_dalek::PublicKey::from(dh_arr);
                                                if let Ok(gen) = crate::voice_keys::voice_key_unwrap(&my_dh_sec, &sender_pub, &channel_id, &ciphertext_hex, &nonce_hex) {
                                                    voice_keys.write().await.insert_remote(&from_pubkey2, gen);
                                                }
                                            });
                                        }
                                    }
                                    WsServerMessage::VoiceKeyRequest { channel_id, new_pubkey, .. } => {
                                        // V4 voice encryption: a new participant joined and needs
                                        // our current sender key -- offer it directly.
                                        let ctx = {
                                            let app_state = app.state::<AppState>();
                                            let lock = app_state.voice.lock().unwrap();
                                            lock.as_ref().filter(|s| s.channel_id == channel_id).map(|s| s.voice_keys.clone())
                                        };
                                        if let Some(voice_keys) = ctx {
                                            let cmd_tx_req = cmd_tx_for_task.clone();
                                            let hub_url_req = hub_url.clone();
                                            let token_req = token.clone();
                                            let channel_id_req = channel_id.clone();
                                            let new_pubkey2 = new_pubkey.clone();
                                            let http_client_req = app.state::<AppState>().http_client.clone();
                                            tokio::spawn(async move {
                                                let Some(gen) = voice_keys.read().await.own else { return };
                                                let Ok(identity_path) = crate::identity::Identity::default_path() else { return };
                                                let Ok(identity) = crate::identity::Identity::load(&identity_path) else { return };
                                                let bundles = crate::voice_keys::build_offer_bundles(&http_client_req, &hub_url_req, &token_req, &identity, &channel_id_req, &gen, std::slice::from_ref(&new_pubkey2)).await;
                                                if !bundles.is_empty() {
                                                    let _ = cmd_tx_req.send(WsCommand::VoiceKeyOffer { channel_id: channel_id_req, bundles });
                                                }
                                            });
                                        }
                                    }
                                    WsServerMessage::VoiceRtcAnswer { sdp } => {
                                        if let Some(tx) = rtc_answer.lock().unwrap().take() {
                                            let _ = tx.send(Ok(sdp));
                                        }
                                    }
                                    WsServerMessage::Error { context, message } => {
                                        if context == "voice_rtc_offer" {
                                            if let Some(tx) = rtc_answer.lock().unwrap().take() {
                                                let _ = tx.send(Err(message.clone()));
                                            }
                                        }
                                        let _ = app.emit("hub-error", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "context": context,
                                            "message": message,
                                        }));
                                    }
                                    WsServerMessage::DirectMessage { conversation_id, sender, sender_name, content, timestamp } => {
                                        let _ = app.emit("dm", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "conversation_id": conversation_id,
                                            "sender": sender,
                                            "sender_name": sender_name,
                                            "content": content,
                                            "timestamp": timestamp,
                                        }));
                                    }
                                    WsServerMessage::DmTyping { conversation_id, sender, sender_name, typing } => {
                                        let _ = app.emit("dm-typing", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "conversation_id": conversation_id,
                                            "sender": sender,
                                            "sender_name": sender_name,
                                            "typing": typing,
                                        }));
                                    }
                                    WsServerMessage::DmMemberChanged { conversation_id, added, removed } => {
                                        let _ = app.emit("dm-member-changed", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "conversation_id": conversation_id,
                                            "added": added,
                                            "removed": removed,
                                        }));
                                    }
                                    WsServerMessage::VoiceRosterUpdate { channel_id, participants } => {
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
                                                    let gain = stored_gains
                                                        .get(&p.public_key)
                                                        .copied()
                                                        .unwrap_or(1.0);
                                                    gm.entry(p.sender_id).or_insert(gain);
                                                }
                                            });
                                        }
                                        let _ = app.emit("voice-roster-update", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "channel_id": channel_id,
                                            "participants": participants,
                                        }));
                                    }
                                    WsServerMessage::VoiceZoneState { zones, .. } => {
                                        let session_data = {
                                            let app_state = app.state::<AppState>();
                                            let lock = app_state.voice.lock().unwrap();
                                            lock.as_ref().map(|s| (
                                                s.voice_zones.clone(),
                                                s.my_position.clone(),
                                                s.roster_map.clone(),
                                                s.gain_map.clone(),
                                            ))
                                        };
                                        if let Some((voice_zones, my_pos, roster_map, gain_map)) = session_data {
                                            {
                                                let mut zmap = voice_zones.lock().unwrap();
                                                zmap.clear();
                                                for z in &zones {
                                                    zmap.insert(z.zone_id.clone(), ZoneInfo {
                                                        attenuation: z.attenuation.clone(),
                                                        positions: z.positions.clone(),
                                                    });
                                                }
                                            }
                                            recompute_proximity_gains(&voice_zones, &my_pos, &roster_map, &gain_map, &load_voice_gains());
                                        }
                                        let _ = app.emit("voice-zone-state", serde_json::json!({ "hub_id": hub_id_for_task, "zones": zones }));
                                    }
                                    WsServerMessage::VoiceZoneCreated { zone_id, attenuation, .. } => {
                                        let session_data = {
                                            let app_state = app.state::<AppState>();
                                            let lock = app_state.voice.lock().unwrap();
                                            lock.as_ref().map(|s| s.voice_zones.clone())
                                        };
                                        if let Some(voice_zones) = session_data {
                                            voice_zones.lock().unwrap().insert(zone_id.clone(), ZoneInfo {
                                                attenuation: attenuation.clone(),
                                                positions: std::collections::HashMap::new(),
                                            });
                                        }
                                        let _ = app.emit("voice-zone-created", serde_json::json!({ "hub_id": hub_id_for_task, "zone_id": zone_id }));
                                    }
                                    WsServerMessage::VoiceZoneDestroyed { zone_id, .. } => {
                                        let session_data = {
                                            let app_state = app.state::<AppState>();
                                            let lock = app_state.voice.lock().unwrap();
                                            lock.as_ref().map(|s| (
                                                s.voice_zones.clone(),
                                                s.my_position.clone(),
                                                s.roster_map.clone(),
                                                s.gain_map.clone(),
                                            ))
                                        };
                                        if let Some((voice_zones, my_pos, roster_map, gain_map)) = session_data {
                                            voice_zones.lock().unwrap().remove(&zone_id);
                                            recompute_proximity_gains(&voice_zones, &my_pos, &roster_map, &gain_map, &load_voice_gains());
                                        }
                                        let _ = app.emit("voice-zone-destroyed", serde_json::json!({ "hub_id": hub_id_for_task, "zone_id": zone_id }));
                                    }
                                    WsServerMessage::VoicePositionUpdated { zone_id, pubkey, position, .. } => {
                                        let session_data = {
                                            let app_state = app.state::<AppState>();
                                            let lock = app_state.voice.lock().unwrap();
                                            lock.as_ref().map(|s| (
                                                s.voice_zones.clone(),
                                                s.my_position.clone(),
                                                s.roster_map.clone(),
                                                s.gain_map.clone(),
                                            ))
                                        };
                                        if let Some((voice_zones, my_pos, roster_map, gain_map)) = session_data {
                                            {
                                                let mut zmap = voice_zones.lock().unwrap();
                                                if let Some(zone) = zmap.get_mut(&zone_id) {
                                                    zone.positions.insert(pubkey.clone(), position.clone());
                                                }
                                            }
                                            recompute_proximity_gains(&voice_zones, &my_pos, &roster_map, &gain_map, &load_voice_gains());
                                        }
                                        let _ = app.emit("voice-position-updated", serde_json::json!({
                                            "zone_id": zone_id,
                                            "pubkey": pubkey,
                                            "position": position,
                                        }));
                                    }
                                    WsServerMessage::VideoParticipantEnabled { channel_id, pubkey } => {
                                        let _ = app.emit("video-participant-enabled", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "channel_id": channel_id,
                                            "pubkey": pubkey,
                                        }));
                                    }
                                    WsServerMessage::VideoParticipantDisabled { channel_id, pubkey } => {
                                        let _ = app.emit("video-participant-disabled", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "channel_id": channel_id,
                                            "pubkey": pubkey,
                                        }));
                                    }
                                    WsServerMessage::VideoParticipants { channel_id, pubkeys } => {
                                        let _ = app.emit("video-participants", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "channel_id": channel_id,
                                            "pubkeys": pubkeys,
                                        }));
                                    }
                                    WsServerMessage::VideoOfferIn { channel_id, from_pubkey, to_pubkey, sdp } => {
                                        let _ = app.emit("video-offer-in", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "channel_id": channel_id,
                                            "from_pubkey": from_pubkey,
                                            "to_pubkey": to_pubkey,
                                            "sdp": sdp,
                                        }));
                                    }
                                    WsServerMessage::VideoAnswerIn { channel_id, from_pubkey, to_pubkey, sdp } => {
                                        let _ = app.emit("video-answer-in", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "channel_id": channel_id,
                                            "from_pubkey": from_pubkey,
                                            "to_pubkey": to_pubkey,
                                            "sdp": sdp,
                                        }));
                                    }
                                    WsServerMessage::VideoIceIn { channel_id, from_pubkey, to_pubkey, candidate } => {
                                        let _ = app.emit("video-ice-in", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "channel_id": channel_id,
                                            "from_pubkey": from_pubkey,
                                            "to_pubkey": to_pubkey,
                                            "candidate": candidate,
                                        }));
                                    }
                                    WsServerMessage::MessagePinned { channel_id }
                                    | WsServerMessage::MessageUnpinned { channel_id } => {
                                        let _ = app.emit("pins-changed", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "channel_id": channel_id,
                                        }));
                                    }
                                    WsServerMessage::PollVoteUpdated { channel_id, poll_id, totals } => {
                                        let _ = app.emit("poll-vote-updated", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "channel_id": channel_id,
                                            "poll_id": poll_id,
                                            "totals": totals,
                                        }));
                                    }
                                    WsServerMessage::VoiceWhisperStarted { sender_pubkey } => {
                                        let _ = app.emit("voice-whisper-started", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "sender_pubkey": sender_pubkey,
                                        }));
                                    }
                                    WsServerMessage::VoiceWhisperStopped { sender_pubkey } => {
                                        let _ = app.emit("voice-whisper-stopped", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "sender_pubkey": sender_pubkey,
                                        }));
                                    }
                                    WsServerMessage::AppLaunch { app_id, title, description, channel_id } => {
                                        let _ = app.emit("app-launch", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "type": "app_launch",
                                            "app_id": app_id,
                                            "title": title,
                                            "description": description,
                                            "channel_id": channel_id,
                                        }));
                                    }
                                    WsServerMessage::AppOpen { app_id, channel_id, mini_app_url, session_token, requires_camera } => {
                                        let _ = app.emit("app-open", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "type": "app_open",
                                            "app_id": app_id,
                                            "channel_id": channel_id,
                                            "mini_app_url": mini_app_url,
                                            "session_token": session_token,
                                            "requires_camera": requires_camera,
                                        }));
                                    }
                                    WsServerMessage::AppClose { app_id, channel_id } => {
                                        let _ = app.emit("app-close", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "type": "app_close",
                                            "app_id": app_id,
                                            "channel_id": channel_id,
                                        }));
                                    }
                                    WsServerMessage::HubUpdated => {
                                        let _ = app.emit("hub-updated", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                        }));
                                    }
                                    WsServerMessage::ChannelsUpdated => {
                                        let _ = app.emit("channels-updated", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                        }));
                                    }
                                    WsServerMessage::RolesUpdated => {
                                        let _ = app.emit("roles-updated", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                        }));
                                    }
                                    WsServerMessage::MemberOnline { public_key } => {
                                        let _ = app.emit("member-presence", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "public_key": public_key,
                                            "online": true,
                                        }));
                                    }
                                    WsServerMessage::MemberOffline { public_key } => {
                                        let _ = app.emit("member-presence", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "public_key": public_key,
                                            "online": false,
                                        }));
                                    }
                                    WsServerMessage::Lagged => {
                                        let _ = app.emit("hub-lagged", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                        }));
                                    }
                                    WsServerMessage::MemberUpdated { public_key, display_name, avatar, name_color } => {
                                        let _ = app.emit("member-updated", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "public_key": public_key,
                                            "display_name": display_name,
                                            "avatar": avatar,
                                            "name_color": name_color,
                                        }));
                                    }
                                    WsServerMessage::SoundboardPlayed { channel_id, clip_id, clip_name, emoji, public_key } => {
                                        let _ = app.emit("soundboard-played", serde_json::json!({
                                            "hub_id": hub_id_for_task,
                                            "channel_id": channel_id,
                                            "clip_id": clip_id,
                                            "clip_name": clip_name,
                                            "emoji": emoji,
                                            "public_key": public_key,
                                        }));
                                    }
                                    // A hub event this build does not model. Four
                                    // of them (hub_updated, channels_updated,
                                    // member_updated, soundboard_played) sat here
                                    // unnoticed for months because the arm was a
                                    // silent no-op — desktop simply never learned
                                    // about features web had shipped. Name the
                                    // frame so the next one shows up in the log.
                                    WsServerMessage::Other => {
                                        let kind = serde_json::from_str::<serde_json::Value>(&text)
                                            .ok()
                                            .and_then(|v| v.get("type").and_then(|t| t.as_str()).map(str::to_string))
                                            .unwrap_or_else(|| "<untyped>".to_string());
                                        eprintln!("WS: unhandled hub event type {kind:?} — no desktop handler");
                                    }
                                },
                            }
                        }
                        Some(Ok(WsMessage::Close(_))) | None => break,
                        Some(Err(e)) => {
                            eprintln!("WS recv error: {e}");
                            break;
                        }
                        _ => {}
                    }
                }
                Some(cmd) = cmd_rx.recv() => {
                    let json = match cmd {
                        WsCommand::Subscribe(channel_id) => {
                            serde_json::json!({ "type": "subscribe", "channel_id": channel_id })
                        }
                        WsCommand::Unsubscribe(channel_id) => {
                            serde_json::json!({ "type": "unsubscribe", "channel_id": channel_id })
                        }
                        WsCommand::VoiceJoin { channel_id } => {
                            serde_json::json!({ "type": "voice_join", "channel_id": channel_id })
                        }
                        WsCommand::VoiceLeave { channel_id } => {
                            serde_json::json!({ "type": "voice_leave", "channel_id": channel_id })
                        }
                        WsCommand::VoiceSpeaking { channel_id, speaking } => {
                            serde_json::json!({
                                "type": "voice_speaking",
                                "channel_id": channel_id,
                                "speaking": speaking,
                            })
                        }
                        WsCommand::VoiceKeyOffer { channel_id, bundles } => {
                            serde_json::json!({
                                "type": "voice_key_offer",
                                "channel_id": channel_id,
                                "bundles": bundles,
                            })
                        }
                        WsCommand::Typing { channel_id, typing } => {
                            serde_json::json!({
                                "type": "typing",
                                "channel_id": channel_id,
                                "typing": typing,
                            })
                        }
                        WsCommand::DmTyping { conversation_id, typing } => {
                            serde_json::json!({
                                "type": "dm_typing",
                                "conversation_id": conversation_id,
                                "typing": typing,
                            })
                        }
                        WsCommand::Raw(raw_json) => {
                            if ws_tx.send(WsMessage::Text(raw_json.into())).await.is_err() {
                                break;
                            }
                            continue;
                        }
                    };
                    if ws_tx.send(WsMessage::Text(json.to_string().into())).await.is_err() {
                        break;
                    }
                }
            }
        }
        let _ = status_app.emit(
            "hub-ws-status",
            serde_json::json!({ "hub_id": status_hub_id, "connected": false }),
        );
    });

    Ok((cmd_tx, task))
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
    let info: crate::types::InfoResponse = client
        .get(format!("{hub_url}/info"))
        .send()
        .await
        .map_err(|e| format!("reauth info fetch: {e}"))?
        .json()
        .await
        .map_err(|e| format!("reauth info decode: {e}"))?;
    let auth_url = crate::hub_session::farm_auth_url(info.farm_url.as_deref(), &hub_url);
    let reauth = creds
        .authenticate(&auth_url, &client, None, None, None)
        .await?;
    let new_token = reauth.token;

    let (old_task, hub_id_clone) = {
        let mut hubs = state.hubs.lock().unwrap();
        let session = hubs.get_mut(hub_id).ok_or("Hub vanished mid-reauth")?;
        session.token = new_token.clone();
        session.canonical_pubkey = reauth.canonical_pubkey;
        let old_task = std::mem::replace(&mut session.ws_task, tokio::spawn(async {}));
        (old_task, session.hub_id.clone())
    };
    old_task.abort();

    let (new_cmd_tx, new_task) = spawn_ws_task(
        hub_id_clone.clone(),
        hub_url,
        new_token.clone(),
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
