use crate::state::{active_session, AppState};
use crate::types::{
    AttachmentInfo, ConversationInfo, DmMessageInfo, FriendInfo, RawDmMessageResponse,
};
use std::collections::HashMap;
use tauri::State;

/// What a DM ciphertext decrypts to (e2e-encryption.md "Attachment
/// encryption"): attachments ride inside the ciphertext, never beside the
/// envelope. Empty attachments are omitted so a text-only message encrypts
/// the same bytes it always did; packages/core encodeDmPlaintext mirrors it.
#[derive(serde::Serialize, serde::Deserialize, Clone, Default)]
pub(crate) struct DmPlaintext {
    #[serde(default)]
    pub content: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub attachments: Vec<AttachmentInfo>,
}

fn parse_dm_plaintext(bytes: &[u8]) -> Result<DmPlaintext, String> {
    serde_json::from_slice(bytes).map_err(|e| e.to_string())
}

fn encode_dm_plaintext(content: String, attachments: Option<Vec<AttachmentInfo>>) -> String {
    let p = DmPlaintext {
        content,
        attachments: attachments.unwrap_or_default(),
    };
    serde_json::to_string(&p).unwrap_or_default()
}

// ---------------------------------------------------------------------------
// Friends
// ---------------------------------------------------------------------------

/// The hub the friend list lives on. Friends are personal-axis state, so the
/// list belongs on a home hub, not on whichever hub is on screen: the first
/// hub of the cached designation this client has a session with, else the
/// active hub (Wavvon-clients#279). Reads and writes go to the same hub, so a
/// friend added once is found again from any hub.
fn friends_session(state: &AppState) -> Result<(String, String), String> {
    let home = crate::home_hub::read_cached_designation()
        .map(|d| d.hubs)
        .unwrap_or_default();
    for url in &home {
        if let Ok(token) = crate::state::session_for_url(state, url) {
            return Ok((url.trim_end_matches('/').to_string(), token));
        }
    }
    active_session(state)
}

#[tauri::command]
pub(crate) async fn list_friends(state: State<'_, AppState>) -> Result<Vec<FriendInfo>, String> {
    let (hub_url, token) = friends_session(&state)?;
    let client = state.http_client.clone();
    client
        .get(format!("{hub_url}/friends"))
        .bearer_auth(&token)
        .send()
        .await
        .map_err(|e| format!("Failed: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Invalid: {e}"))
}

#[tauri::command]
pub(crate) async fn list_pending_friends(
    state: State<'_, AppState>,
) -> Result<Vec<FriendInfo>, String> {
    let (hub_url, token) = friends_session(&state)?;
    let client = state.http_client.clone();
    client
        .get(format!("{hub_url}/friends/pending"))
        .bearer_auth(&token)
        .send()
        .await
        .map_err(|e| format!("Failed: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Invalid: {e}"))
}

#[tauri::command]
pub(crate) async fn send_friend_request(
    target_public_key: String,
    friend_hub_url: Option<String>,
    display_name: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let (hub_url, token) = friends_session(&state)?;
    let client = state.http_client.clone();
    crate::http::send_ok(
        client
            .post(format!("{hub_url}/friends"))
            .bearer_auth(&token)
            .json(&serde_json::json!({
                "target_public_key": target_public_key,
                "hub_url": friend_hub_url,
                "display_name": display_name,
            })),
    )
    .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn accept_friend(
    from_public_key: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let (hub_url, token) = friends_session(&state)?;
    let client = state.http_client.clone();
    crate::http::send_ok(
        client
            .post(format!("{hub_url}/friends/{from_public_key}/accept"))
            .bearer_auth(&token),
    )
    .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn remove_friend(
    target_public_key: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let (hub_url, token) = friends_session(&state)?;
    let client = state.http_client.clone();
    crate::http::send_ok(
        client
            .delete(format!("{hub_url}/friends/{target_public_key}"))
            .bearer_auth(&token),
    )
    .await?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Conversations / DMs
// ---------------------------------------------------------------------------

#[tauri::command]
pub(crate) async fn list_conversations(
    state: State<'_, AppState>,
) -> Result<Vec<ConversationInfo>, String> {
    let (hub_url, token) = active_session(&state)?;
    let client = state.http_client.clone();
    crate::paging::fetch_all_pages_as(
        &client,
        &token,
        &format!("{hub_url}/conversations"),
        "id",
        "list_conversations",
    )
    .await
}

#[tauri::command]
pub(crate) async fn create_conversation(
    members: Vec<String>,
    member_hubs: Option<HashMap<String, String>>,
    member_masters: Option<HashMap<String, String>>,
    state: State<'_, AppState>,
) -> Result<ConversationInfo, String> {
    let (hub_url, token) = active_session(&state)?;
    let client = state.http_client.clone();
    crate::http::send_json(
        client
            .post(format!("{hub_url}/conversations"))
            .bearer_auth(&token)
            .json(&serde_json::json!({
                "members": members,
                "member_hubs": member_hubs.unwrap_or_default(),
                "member_masters": member_masters.unwrap_or_default(),
            })),
    )
    .await
}

#[tauri::command]
pub(crate) async fn get_dm_messages(
    conversation_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<DmMessageInfo>, String> {
    let (hub_url, token) = active_session(&state)?;
    let client = state.http_client.clone();
    let raw: Vec<RawDmMessageResponse> = client
        .get(format!(
            "{hub_url}/conversations/{conversation_id}/messages"
        ))
        .bearer_auth(&token)
        .send()
        .await
        .map_err(|e| format!("Failed: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Invalid: {e}"))?;

    let identity_path = crate::identity::Identity::default_path().map_err(|e| e.to_string())?;
    let identity = crate::identity::Identity::load(&identity_path).ok();
    let own_plaintexts = load_own_plaintexts();

    // Sender DH keys are only needed to responder-init a missing DR session
    // (first inbound v2 message) — skip the fetches entirely when a session
    // already exists. One fetch per distinct sender per call otherwise.
    let have_dr_session = load_dr_sessions()
        .map(|s| s.contains_key(&conversation_id))
        .unwrap_or(false);
    let mut dh_key_cache: std::collections::HashMap<String, Option<String>> =
        std::collections::HashMap::new();

    let mut result = Vec::with_capacity(raw.len());
    for msg in raw {
        let sender_dh_key: Option<String> = if !have_dr_session && msg.is_encrypted {
            if !dh_key_cache.contains_key(&msg.sender) {
                let fetched = fetch_dh_key_http(&client, &hub_url, &token, &msg.sender).await;
                dh_key_cache.insert(msg.sender.clone(), fetched);
            }
            dh_key_cache.get(&msg.sender).cloned().flatten()
        } else {
            None
        };
        let text = |s: &str| DmPlaintext {
            content: s.to_string(),
            attachments: Vec::new(),
        };
        // An encrypted message's attachments come from its plaintext only:
        // anything the hub lists beside an envelope is not covered by it.
        let shown = if (msg.is_encrypted || msg.is_group_encrypted)
            && own_plaintexts.contains_key(&msg.id)
        {
            // Our own encrypted send — the ratchet can't decrypt its own
            // outbound envelopes (and the group path only had a "[sent]"
            // placeholder); render the plaintext stashed at send time.
            own_plaintexts[&msg.id].clone()
        } else if [
            &msg.encrypted_envelope,
            &msg.dr_envelope,
            &msg.group_encrypted_envelope,
        ]
        .into_iter()
        .flatten()
        .any(|env| !envelope_signed_by(&conversation_id, env, &msg.sender))
        {
            // The hub relays envelopes and is not trusted with them: one its
            // sender did not sign is not shown, whatever it decrypts to.
            text("[decryption failed]")
        } else if msg.is_encrypted {
            if let Some(ref env) = msg.encrypted_envelope {
                let is_v2 = env["v"].as_u64().unwrap_or(1) == 2;
                if is_v2 {
                    decrypt_dm_dr_inner(&conversation_id, env, sender_dh_key.as_deref())
                        .unwrap_or_else(|_| text("[decryption failed]"))
                } else if let Some(ref id) = identity {
                    decrypt_dm_inner(&conversation_id, env, id)
                        .unwrap_or_else(|_| text("[decryption failed]"))
                } else {
                    text("[encrypted]")
                }
            } else if let Some(ref env) = msg.dr_envelope {
                decrypt_dm_dr_inner(&conversation_id, env, sender_dh_key.as_deref())
                    .unwrap_or_else(|_| text("[decryption failed]"))
            } else {
                text("[encrypted]")
            }
        } else if msg.is_group_encrypted {
            if let (Some(env), Some(ref id)) = (&msg.group_encrypted_envelope, &identity) {
                if env["sender_pubkey"].as_str() == Some(&id.public_key_hex()) {
                    text("[sent]")
                } else {
                    decrypt_group_dm_inner(&conversation_id, env, id)
                        .unwrap_or_else(|_| text("[encrypted]"))
                }
            } else {
                text("[encrypted]")
            }
        } else {
            DmPlaintext {
                content: msg.content.unwrap_or_default(),
                attachments: msg.attachments,
            }
        };
        result.push(DmMessageInfo {
            id: msg.id,
            conversation_id: msg.conversation_id,
            sender: msg.sender,
            sender_name: msg.sender_name,
            content: shown.content,
            created_at: msg.created_at,
            attachments: shown.attachments,
            is_encrypted: msg.is_encrypted || msg.is_group_encrypted,
            is_group_encrypted: msg.is_group_encrypted,
            delivery_failed: msg.delivery_failed,
        });
    }
    Ok(result)
}

/// Key of a static v1 DM (`dm-ciphertext/v1`), pinned by the `dm_key_v1` vector.
fn dm_key_v1(
    my_dh_sec: &x25519_dalek::StaticSecret,
    peer_dh_pub: &x25519_dalek::PublicKey,
    conv_id: &str,
) -> Result<[u8; 32], String> {
    use hkdf::Hkdf;
    use sha2::Sha256;
    let shared = my_dh_sec.diffie_hellman(peer_dh_pub);
    let hk = Hkdf::<Sha256>::new(Some(conv_id.as_bytes()), shared.as_bytes());
    let mut key_bytes = [0u8; 32];
    hk.expand(b"wavvon/dm-key/v1", &mut key_bytes)
        .map_err(|e| e.to_string())?;
    Ok(key_bytes)
}

fn decrypt_dm_inner(
    conv_id: &str,
    envelope: &serde_json::Value,
    identity: &crate::identity::Identity,
) -> Result<DmPlaintext, String> {
    use aes_gcm::aead::{Aead, KeyInit};
    use aes_gcm::{Aes256Gcm, Key, Nonce};

    let my_dh_sec = identity.e2e_dh_secret();
    let sender_dh_hex = envelope["dh_pubkey_hex"]
        .as_str()
        .ok_or("missing dh_pubkey_hex")?;
    let ciphertext_hex = envelope["ciphertext_hex"]
        .as_str()
        .ok_or("missing ciphertext_hex")?;
    let nonce_hex = envelope["nonce_hex"].as_str().ok_or("missing nonce_hex")?;

    let sender_bytes = hex::decode(sender_dh_hex).map_err(|e| e.to_string())?;
    let sender_arr: [u8; 32] = sender_bytes
        .try_into()
        .map_err(|_| "bad DH key".to_string())?;
    let sender_pub = x25519_dalek::PublicKey::from(sender_arr);
    let key_bytes = dm_key_v1(&my_dh_sec, &sender_pub, conv_id)?;

    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&key_bytes));
    let nonce_bytes = hex::decode(nonce_hex).map_err(|e| e.to_string())?;
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ct = hex::decode(ciphertext_hex).map_err(|e| e.to_string())?;
    let plaintext_bytes = cipher
        .decrypt(nonce, ct.as_slice())
        .map_err(|_| "decryption failed".to_string())?;
    parse_dm_plaintext(&plaintext_bytes)
}

/// Whether the hub takes `plaintext_signer_cert`. A failed lookup answers no:
/// the message then goes unsigned, which is what it did before the cert.
pub(crate) async fn hub_capabilities(client: &reqwest::Client, hub_url: &str) -> Vec<String> {
    let info: Option<serde_json::Value> = match client.get(format!("{hub_url}/info")).send().await {
        Ok(resp) => resp.json().await.ok(),
        Err(_) => None,
    };
    info.and_then(|i| i["capabilities"].as_array().cloned())
        .map(|caps| {
            caps.iter()
                .filter_map(|c| c.as_str().map(str::to_string))
                .collect()
        })
        .unwrap_or_default()
}

/// A random (v4) UUID, the id a v2 plaintext DM is signed under.
pub(crate) fn random_uuid() -> String {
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

#[tauri::command]
pub(crate) async fn send_dm(
    conversation_id: String,
    content: Option<String>,
    attachments: Option<Vec<AttachmentInfo>>,
    encrypted_envelope: Option<serde_json::Value>,
    group_encrypted_envelope: Option<serde_json::Value>,
    // Plaintext of an encrypted send, stashed locally per message id with
    // `attachments` so history reloads can render our own messages (see
    // load_own_plaintexts). Never sent to the hub.
    plaintext: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let (hub_url, token) = active_session(&state)?;
    let client = state.http_client.clone();
    let body = if let Some(env) = group_encrypted_envelope {
        // Attachments travel inside the ciphertext; the copy passed here is
        // only for our own stash below.
        serde_json::json!({ "group_encrypted_envelope": env })
    } else if let Some(env) = encrypted_envelope {
        serde_json::json!({ "encrypted_envelope": env })
    } else {
        let content = content.unwrap_or_default();
        // A recipient on another hub only takes a plaintext DM the sender
        // signed; unsigned, it is refused there and sits in our hub's outbox.
        // Sign as whoever the hub seated us as: the master for a self-certified
        // identity, the subkey plus its cert for a paired device.
        let me = crate::auth_creds::hub_identity(
            crate::state::active_canonical_pubkey(&state).as_deref(),
        )?;
        // The signed bytes name the conversation's type, which only the hub's
        // record states authoritatively.
        let conv: serde_json::Value = client
            .get(format!("{hub_url}/conversations/{conversation_id}"))
            .bearer_auth(&token)
            .send()
            .await
            .map_err(|e| format!("Failed: {e}"))?
            .json()
            .await
            .map_err(|e| format!("Invalid conversation: {e}"))?;
        let conv_type = conv["conv_type"].as_str().unwrap_or("dm");
        let caps = hub_capabilities(&client, &hub_url).await;
        // v2 signs an id and time we choose and the members as the hub just
        // told us, so a peer can neither replay the message nor move it into
        // a conversation we did not pick (Wavvon-server#311).
        let v2 = caps.iter().any(|c| c == "dms.plaintext.v2");
        let message_id = random_uuid();
        let created_at = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or_default();
        let members: Vec<String> = conv["members"]
            .as_array()
            .map(|a| {
                a.iter()
                    .filter_map(|m| m.as_str().map(str::to_string))
                    .collect()
            })
            .unwrap_or_default();
        let sb = if v2 {
            crate::identity::federated_plaintext_dm_v2_signing_bytes(
                &conversation_id,
                conv_type,
                &content,
                &message_id,
                created_at,
                &members,
            )
        } else {
            crate::identity::federated_plaintext_dm_signing_bytes(
                &conversation_id,
                conv_type,
                &content,
            )
        };
        // An older hub checks the signature against the canonical key alone
        // and refuses a subkey's, so there a paired device sends unsigned.
        let signer_cert = me.signer_cert();
        let can_sign =
            signer_cert.is_none() || caps.iter().any(|c| c == "dms.plaintext.signercert");
        let mut body = serde_json::json!({
            "content": content,
            "attachments": attachments.clone().unwrap_or_default(),
            "plaintext_signature": can_sign.then(|| hex::encode(me.sign(&sb))),
            "plaintext_signer_cert": signer_cert.filter(|_| can_sign),
        });
        if can_sign && v2 {
            body["message_id"] = serde_json::json!(message_id);
            body["created_at"] = serde_json::json!(created_at);
        }
        body
    };
    let resp = crate::http::send_ok(
        client
            .post(format!(
                "{hub_url}/conversations/{conversation_id}/messages"
            ))
            .bearer_auth(&token)
            .json(&body),
    )
    .await?;
    if let Some(pt) = plaintext {
        if let Ok(created) = resp.json::<serde_json::Value>().await {
            if let Some(id) = created["id"].as_str() {
                save_own_plaintext(
                    id,
                    DmPlaintext {
                        content: pt,
                        attachments: attachments.unwrap_or_default(),
                    },
                );
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn update_dm_blocks(
    blocked: Vec<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let (hub_url, token) = active_session(&state)?;
    let base = hub_url.trim_end_matches('/');
    #[derive(serde::Serialize)]
    struct Payload {
        blocked_pubkeys: Vec<String>,
    }
    crate::http::send_ok(
        state
            .http_client
            .put(format!("{base}/identity/dm-blocks"))
            .bearer_auth(&token)
            .json(&Payload {
                blocked_pubkeys: blocked,
            }),
    )
    .await?;
    Ok(())
}

// ---------------------------------------------------------------------------
// E2E DM encryption commands
// ---------------------------------------------------------------------------

#[tauri::command]
pub(crate) async fn publish_dh_key(state: State<'_, AppState>) -> Result<(), String> {
    // Per hub, not once for all of them: the hub verifies the record against
    // the pubkey in the URL and that must be the identity *it* seated us as,
    // which is not the same on every hub (see HubSession::canonical_pubkey).
    // Published under the wrong one the row fails its foreign key and nobody
    // can encrypt to this device at all — which is why a DM to a fresh
    // desktop identity arrived in plaintext until 2026-09-06.
    let hub_sessions: Vec<(String, String, String)> = {
        let sessions = state.hubs.lock().unwrap();
        sessions
            .values()
            .map(|s| {
                (
                    s.hub_url.clone(),
                    s.token.clone(),
                    s.canonical_pubkey.clone(),
                )
            })
            .collect()
    };

    for (hub_url, token, canonical) in hub_sessions {
        let _ = publish_dh_key_to(&state.http_client, &hub_url, &token, &canonical).await;
    }
    Ok(())
}

/// Publish this device's DH key on one hub, under the identity that hub
/// seated us as. Fails only when the hub refused it or could not be asked.
pub(crate) async fn publish_dh_key_to(
    client: &reqwest::Client,
    hub_url: &str,
    token: &str,
    canonical: &str,
) -> Result<(), String> {
    let identity_path = crate::identity::Identity::default_path().map_err(|e| e.to_string())?;
    let identity = crate::identity::Identity::load(&identity_path).map_err(|e| e.to_string())?;
    let (_, dh_pub) = identity.dh_keypair();
    let dh_pubkey_hex = hex::encode(dh_pub.as_bytes());
    let me = crate::auth_creds::hub_identity(Some(canonical))?;
    let pubkey_hex = me.pubkey();
    // A paired device holds a subkey, and a DH record carries no cert to
    // chain it — only the device that holds the canonical seed can sign
    // one. The enrolling device already published it. (Web skips for the
    // same reason: canPublishDhKey in platform/commands/dms.ts.)
    if pubkey_hex != canonical {
        return Ok(());
    }
    let signature_hex = hex::encode(me.sign(&crate::identity::DhKeyRecord::signing_bytes(
        &pubkey_hex,
        &dh_pubkey_hex,
    )));
    let resp = client
        .put(format!("{hub_url}/identity/{pubkey_hex}/dh-key"))
        .bearer_auth(token)
        .json(&serde_json::json!({
            "dh_pubkey_hex": &dh_pubkey_hex,
            "signature_hex": &signature_hex,
        }))
        .send()
        .await
        .map_err(|e| format!("DH key publish: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("DH key publish refused ({})", resp.status()));
    }
    Ok(())
}

/// Fetch a user's published static DH key from a hub. Returns None on any
/// failure (unpublished key, network error) — callers treat that as
/// "cannot responder-init".
pub(crate) async fn fetch_dh_key_http(
    client: &reqwest::Client,
    hub_url: &str,
    token: &str,
    pubkey: &str,
) -> Option<String> {
    let url = format!("{hub_url}/identity/{pubkey}/dh-key");
    let resp = client.get(&url).bearer_auth(token).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let v: serde_json::Value = resp.json().await.ok()?;
    let dh = verified_dh_key(&v, pubkey)?;
    check_dh_pin(pubkey, &dh).ok()?;
    Some(dh)
}

/// Trust on first use for a peer's DH key. The key is derived from the
/// peer's identity seed, so for one pubkey it never changes legitimately: a
/// different, validly signed key means that identity key signed something
/// new. Returns true when `dh` differs from the pinned key; pins it when
/// there was none.
pub(crate) fn pin_changed(pins: &mut HashMap<String, String>, pubkey: &str, dh: &str) -> bool {
    match pins.get(pubkey) {
        Some(pinned) => pinned != dh,
        None => {
            pins.insert(pubkey.to_string(), dh.to_string());
            false
        }
    }
}

/// One read-modify-write of the pin file at a time.
static DH_PINS_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn load_dh_pins() -> Result<HashMap<String, String>, String> {
    let path = crate::accounts::active_dh_pins_path()?;
    if !path.exists() {
        return Ok(HashMap::new());
    }
    let text = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    serde_json::from_str(&text).map_err(|e| e.to_string())
}

fn save_dh_pins(pins: &HashMap<String, String>) -> Result<(), String> {
    let path = crate::accounts::active_dh_pins_path()?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(pins).map_err(|e| e.to_string())?;
    std::fs::write(&path, text).map_err(|e| e.to_string())
}

/// `Err("dh_key_changed")` when `dh` is not the key pinned for `pubkey`:
/// nothing may be encrypted to it, or a message from it trusted, until the
/// user accepts it (`accept_dh_key`).
pub(crate) fn check_dh_pin(pubkey: &str, dh: &str) -> Result<(), String> {
    let _guard = DH_PINS_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut pins = load_dh_pins()?;
    let had = pins.len();
    if pin_changed(&mut pins, pubkey, dh) {
        return Err("dh_key_changed".to_string());
    }
    if pins.len() != had {
        save_dh_pins(&pins)?;
    }
    Ok(())
}

/// The user checked with the peer and accepts the key the hub now holds.
#[tauri::command]
pub(crate) async fn accept_dh_key(
    pubkey: String,
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let Some(dh) = fetch_verified_dh_key(&pubkey, &hub_url, &state).await? else {
        return Ok(());
    };
    let _guard = DH_PINS_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut pins = load_dh_pins()?;
    pins.insert(pubkey, dh);
    save_dh_pins(&pins)
}

/// The DH key a fetched record names, only if `pubkey` itself signed it. The
/// hub stores the record and is not trusted with it: a key it swapped in
/// would let it read and alter every DM and voice key wrapped to it.
pub(crate) fn verified_dh_key(record: &serde_json::Value, pubkey: &str) -> Option<String> {
    let dh = record["dh_pubkey_hex"].as_str()?;
    let sig = hex::decode(record["signature_hex"].as_str()?).ok()?;
    let signed = crate::identity::DhKeyRecord::signing_bytes(pubkey, dh);
    crate::identity::verify_signature(pubkey, &signed, &sig).ok()?;
    Some(dh.to_string())
}

/// The pinned-checked key: `Err("dh_key_changed")` when it differs from the
/// one first seen for this peer.
#[tauri::command]
pub(crate) async fn fetch_dh_key(
    pubkey: String,
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    let Some(dh) = fetch_verified_dh_key(&pubkey, &hub_url, &state).await? else {
        return Ok(None);
    };
    check_dh_pin(&pubkey, &dh)?;
    Ok(Some(dh))
}

async fn fetch_verified_dh_key(
    pubkey: &str,
    hub_url: &str,
    state: &State<'_, AppState>,
) -> Result<Option<String>, String> {
    let url = format!("{}/identity/{}/dh-key", hub_url, pubkey);
    let token: Option<String> = {
        let sessions = state.hubs.lock().unwrap();
        sessions
            .values()
            .find(|s| s.hub_url == hub_url)
            .map(|s| s.token.clone())
    };
    let client = state.http_client.clone();
    let mut req = client.get(&url);
    if let Some(t) = token {
        req = req.bearer_auth(t);
    }
    let resp = req.send().await.map_err(|e| e.to_string())?;
    if resp.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    if !resp.status().is_success() {
        return Err(format!("hub returned {}", resp.status()));
    }
    let body: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    if body["dh_pubkey_hex"].is_null() {
        return Ok(None);
    }
    // Present but not signed by its owner: refuse, never "no key".
    verified_dh_key(&body, pubkey)
        .map(Some)
        .ok_or_else(|| "DH key record is not signed by its owner".to_string())
}

// ---------------------------------------------------------------------------
// Group E2E sender-key commands
// ---------------------------------------------------------------------------

fn group_sender_keys_path() -> Result<std::path::PathBuf, String> {
    crate::accounts::active_group_sender_keys_path()
}

fn load_sender_key_state() -> Result<serde_json::Value, String> {
    let path = group_sender_keys_path()?;
    if !path.exists() {
        return Ok(serde_json::json!({ "my_keys": {}, "peer_keys": {} }));
    }
    let text = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    serde_json::from_str(&text).map_err(|e| e.to_string())
}

fn save_sender_key_state(state: &serde_json::Value) -> Result<(), String> {
    let path = group_sender_keys_path()?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(state).map_err(|e| e.to_string())?;
    std::fs::write(&path, text).map_err(|e| e.to_string())
}

/// One member's copy of a sender key: the wrapped key and the nonce that
/// wrapped it, kept apart.
///
/// They used to be packed into one `"wrapped:nonce"` string and passed as the
/// `wrapped_hex` half of the signing pairs, so this side signed over the pair
/// *including* the nonce while the hub signs over the wrapped key alone
/// (identity crate, `sender_key_dist_signing_bytes`). Every distribution was
/// rejected, which is every group conversation: nobody can send under a
/// sender key nobody could be given.
pub(crate) struct WrappedForRecipient {
    pub pubkey: String,
    pub wrapped_hex: String,
    pub nonce_hex: String,
}

/// Wrap the chain key for every member but ourselves.
///
/// One function for both the first distribution and the leave-triggered
/// rotation: they were copies, and the copies had already drifted — the
/// rotation signed with this device's own `Identity` instead of routing
/// through `auth_creds::hub_identity`, so it claimed the canonical pubkey and
/// signed with a key that is not it.
///
/// A member whose DH key cannot be fetched is skipped, deliberately: they get
/// no copy of this key and cannot read the messages under it, which is the
/// same outcome as any absent key and is repaired by the next rotation.
#[allow(clippy::too_many_arguments)]
async fn wrap_for_members(
    client: &reqwest::Client,
    hub_url: &str,
    token: &str,
    members: &[String],
    my_pubkey: &str,
    my_dh_sec: &x25519_dalek::StaticSecret,
    conv_id: &str,
    chain_key: &[u8; 32],
    iteration: u32,
) -> Vec<WrappedForRecipient> {
    let mut out = Vec::new();
    for member in members {
        if member == my_pubkey {
            continue;
        }
        let dh_resp: serde_json::Value = match client
            .get(format!("{hub_url}/identity/{member}/dh-key"))
            .bearer_auth(token)
            .send()
            .await
        {
            Ok(r) if r.status().is_success() => r.json().await.unwrap_or(serde_json::Value::Null),
            _ => continue,
        };
        let Some(dh_hex) = verified_dh_key(&dh_resp, member) else {
            continue;
        };
        // A member whose key changed gets no sender key until it is accepted.
        if check_dh_pin(member, &dh_hex).is_err() {
            continue;
        }
        let dh_hex = dh_hex.as_str();
        let Ok(dh_bytes) = hex::decode(dh_hex) else {
            continue;
        };
        let Ok(dh_arr) = <[u8; 32]>::try_from(dh_bytes) else {
            continue;
        };
        let rec_pub = x25519_dalek::PublicKey::from(dh_arr);
        let Ok((wrapped_hex, nonce_hex)) =
            wrap_chain_key(my_dh_sec, &rec_pub, conv_id, chain_key, iteration)
        else {
            continue;
        };
        out.push(WrappedForRecipient {
            pubkey: member.clone(),
            wrapped_hex,
            nonce_hex,
        });
    }
    out
}

/// The `(pubkey, wrapped_hex)` pairs the signature covers — the nonce is not
/// among them, which is the whole point of keeping the two apart.
fn dist_signing_pairs(recipients: &[WrappedForRecipient]) -> Vec<(String, String)> {
    recipients
        .iter()
        .map(|r| (r.pubkey.clone(), r.wrapped_hex.clone()))
        .collect()
}

/// The request blobs. `iteration` is required by the hub and was missing, so
/// the body failed to deserialize before any signature was even looked at.
fn dist_recipients_json(
    recipients: &[WrappedForRecipient],
    iteration: u32,
) -> Vec<serde_json::Value> {
    recipients
        .iter()
        .map(|r| {
            serde_json::json!({
                "recipient_pubkey": r.pubkey,
                "wrapped_key_hex": r.wrapped_hex,
                "wrap_nonce_hex": r.nonce_hex,
                "iteration": iteration,
            })
        })
        .collect()
}

pub(crate) fn sender_key_dist_signing_bytes(
    conv_id: &str,
    version: u32,
    recipients: &[(String, String)],
) -> Vec<u8> {
    fn len_prefixed(out: &mut Vec<u8>, s: &str) {
        let b = s.as_bytes();
        out.extend_from_slice(&(b.len() as u32).to_le_bytes());
        out.extend_from_slice(b);
    }
    let mut out = b"wavvon/group-key-dist/v1\0".to_vec();
    len_prefixed(&mut out, conv_id);
    len_prefixed(&mut out, &version.to_string());
    let mut sorted = recipients.to_vec();
    sorted.sort_by(|a, b| a.0.cmp(&b.0));
    for (pubkey, wrapped_hex) in &sorted {
        len_prefixed(&mut out, pubkey);
        len_prefixed(&mut out, wrapped_hex);
    }
    out
}

pub(crate) fn group_envelope_signing_bytes(
    conv_id: &str,
    version: u32,
    iteration: u32,
    ciphertext_hex: &str,
    nonce_hex: &str,
) -> Vec<u8> {
    fn len_prefixed(out: &mut Vec<u8>, s: &str) {
        let b = s.as_bytes();
        out.extend_from_slice(&(b.len() as u32).to_le_bytes());
        out.extend_from_slice(b);
    }
    let mut out = b"wavvon/group-dm-ciphertext/v1\0".to_vec();
    len_prefixed(&mut out, conv_id);
    len_prefixed(&mut out, &version.to_string());
    len_prefixed(&mut out, &iteration.to_string());
    len_prefixed(&mut out, ciphertext_hex);
    len_prefixed(&mut out, nonce_hex);
    out
}

// The group ratchet's three derivations (e2e-encryption.md "Group DMs — v2").
// packages/core crypto.ts mirrors them; the tests below pin both to one vector.
fn group_hkdf(ikm: &[u8], salt: &[u8], info: &[u8]) -> [u8; 32] {
    let hk = hkdf::Hkdf::<sha2::Sha256>::new(Some(salt), ikm);
    let mut out = [0u8; 32];
    hk.expand(info, &mut out)
        .expect("32 bytes is a valid HKDF-SHA256 output length");
    out
}

fn group_msg_key(chain_key: &[u8; 32], iteration: u32) -> [u8; 32] {
    group_hkdf(chain_key, &iteration.to_be_bytes(), b"wavvon/group-msg/v1")
}

fn group_next_chain_key(chain_key: &[u8; 32], iteration: u32) -> [u8; 32] {
    group_hkdf(
        chain_key,
        &iteration.to_be_bytes(),
        b"wavvon/group-chain/v1",
    )
}

fn group_wrap_key(
    my_dh_sec: &x25519_dalek::StaticSecret,
    peer_dh_pub: &x25519_dalek::PublicKey,
    conv_id: &str,
) -> [u8; 32] {
    let shared = my_dh_sec.diffie_hellman(peer_dh_pub);
    group_hkdf(
        shared.as_bytes(),
        conv_id.as_bytes(),
        b"wavvon/group-key-dist/v1",
    )
}

fn wrap_chain_key(
    my_dh_sec: &x25519_dalek::StaticSecret,
    recipient_dh_pub: &x25519_dalek::PublicKey,
    conv_id: &str,
    chain_key: &[u8; 32],
    iteration: u32,
) -> Result<(String, String), String> {
    use rand::RngCore;
    let mut nonce_bytes = [0u8; 12];
    rand::thread_rng().fill_bytes(&mut nonce_bytes);
    wrap_chain_key_with_nonce(
        my_dh_sec,
        recipient_dh_pub,
        conv_id,
        chain_key,
        iteration,
        nonce_bytes,
    )
}

fn wrap_chain_key_with_nonce(
    my_dh_sec: &x25519_dalek::StaticSecret,
    recipient_dh_pub: &x25519_dalek::PublicKey,
    conv_id: &str,
    chain_key: &[u8; 32],
    iteration: u32,
    nonce_bytes: [u8; 12],
) -> Result<(String, String), String> {
    use aes_gcm::aead::{Aead, KeyInit};
    use aes_gcm::{Aes256Gcm, Key, Nonce};

    let wrap_key = group_wrap_key(my_dh_sec, recipient_dh_pub, conv_id);
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&wrap_key));
    let nonce = Nonce::from_slice(&nonce_bytes);

    let mut plaintext = [0u8; 36];
    plaintext[..32].copy_from_slice(chain_key);
    plaintext[32..36].copy_from_slice(&iteration.to_be_bytes());

    let ciphertext = cipher
        .encrypt(nonce, plaintext.as_slice())
        .map_err(|e| e.to_string())?;
    Ok((hex::encode(ciphertext), hex::encode(nonce_bytes)))
}

#[tauri::command]
pub(crate) async fn push_group_sender_key(
    conv_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    use rand::RngCore;

    let identity_path = crate::identity::Identity::default_path().map_err(|e| e.to_string())?;
    let identity = crate::identity::Identity::load(&identity_path).map_err(|e| e.to_string())?;
    let my_dh_sec = identity.e2e_dh_secret();

    let mut key_state = load_sender_key_state()?;

    let (chain_key, version, iteration) =
        if let Some(existing) = key_state["my_keys"][&conv_id].as_object() {
            let ck_hex = existing
                .get("chain_key_hex")
                .and_then(|v| v.as_str())
                .ok_or("bad state")?;
            let ck_bytes = hex::decode(ck_hex).map_err(|e| e.to_string())?;
            let ck_arr: [u8; 32] = ck_bytes
                .try_into()
                .map_err(|_| "bad chain key length".to_string())?;
            let ver = existing
                .get("version")
                .and_then(|v| v.as_u64())
                .unwrap_or(1) as u32;
            let iter = existing
                .get("iteration")
                .and_then(|v| v.as_u64())
                .unwrap_or(0) as u32;
            (ck_arr, ver, iter)
        } else {
            let mut ck = [0u8; 32];
            rand::thread_rng().fill_bytes(&mut ck);
            (ck, 1u32, 0u32)
        };

    let (hub_url, token) = active_session(&state)?;
    let client = state.http_client.clone();

    // Walked to exhaustion: this looks a conversation up by id, and a single
    // page would silently miss it for anyone with more DM partners than fit.
    let convs = crate::paging::fetch_all_pages(
        &client,
        &token,
        &format!("{hub_url}/conversations"),
        "id",
        "conversation lookup",
    )
    .await?;

    let members: Vec<String> = convs
        .iter()
        .find(|c| c["id"].as_str() == Some(&conv_id))
        .and_then(|c| c["members"].as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(|s| s.to_string()))
                .collect()
        })
        .unwrap_or_default();

    let me = crate::auth_creds::hub_identity(
        crate::state::canonical_for_url(&state, &hub_url).as_deref(),
    )?;
    let my_pubkey = me.pubkey();
    let recipients = wrap_for_members(
        &client, &hub_url, &token, &members, &my_pubkey, &my_dh_sec, &conv_id, &chain_key,
        iteration,
    )
    .await;

    let signing_bytes =
        sender_key_dist_signing_bytes(&conv_id, version, &dist_signing_pairs(&recipients));
    let signature_hex = hex::encode(me.sign(&signing_bytes));

    let resp = client
        .put(format!("{hub_url}/conversations/{conv_id}/sender-keys"))
        .bearer_auth(&token)
        .json(&serde_json::json!({
            "sender_pubkey": my_pubkey,
            "sender_key_version": version,
            "iteration": iteration,
            "recipients": dist_recipients_json(&recipients, iteration),
            "signature_hex": signature_hex,
            // A paired device signs with its subkey; the cert is what ties
            // that signature to the canonical pubkey claimed above.
            "signer_cert": me.signer_cert(),
        }))
        .send()
        .await
        .map_err(|e| format!("Failed: {e}"))?;

    if !resp.status().is_success() {
        return Err(resp.text().await.unwrap_or_default());
    }

    if key_state["my_keys"].is_null() || !key_state["my_keys"].is_object() {
        key_state["my_keys"] = serde_json::json!({});
    }
    key_state["my_keys"][&conv_id] = serde_json::json!({
        "version": version,
        "chain_key_hex": hex::encode(chain_key),
        "iteration": iteration,
    });
    save_sender_key_state(&key_state)
}

#[tauri::command]
pub(crate) async fn rotate_group_sender_key(
    conv_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    use rand::RngCore;

    let identity_path = crate::identity::Identity::default_path().map_err(|e| e.to_string())?;
    let identity = crate::identity::Identity::load(&identity_path).map_err(|e| e.to_string())?;
    let my_dh_sec = identity.e2e_dh_secret();

    let mut key_state = load_sender_key_state()?;

    let old_version = key_state["my_keys"][&conv_id]
        .as_object()
        .and_then(|o| o.get("version"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;
    let mut new_chain_key = [0u8; 32];
    rand::rngs::OsRng.fill_bytes(&mut new_chain_key);
    let new_version = old_version + 1;
    let iteration = 0u32;

    let (hub_url, token) = active_session(&state)?;
    let client = state.http_client.clone();

    // Walked to exhaustion: this looks a conversation up by id, and a single
    // page would silently miss it for anyone with more DM partners than fit.
    let convs = crate::paging::fetch_all_pages(
        &client,
        &token,
        &format!("{hub_url}/conversations"),
        "id",
        "conversation lookup",
    )
    .await?;

    let members: Vec<String> = convs
        .iter()
        .find(|c| c["id"].as_str() == Some(&conv_id))
        .and_then(|c| c["members"].as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(|s| s.to_string()))
                .collect()
        })
        .unwrap_or_default();

    let me = crate::auth_creds::hub_identity(
        crate::state::canonical_for_url(&state, &hub_url).as_deref(),
    )?;
    let my_pubkey = me.pubkey();
    let recipients = wrap_for_members(
        &client,
        &hub_url,
        &token,
        &members,
        &my_pubkey,
        &my_dh_sec,
        &conv_id,
        &new_chain_key,
        iteration,
    )
    .await;

    let signing_bytes =
        sender_key_dist_signing_bytes(&conv_id, new_version, &dist_signing_pairs(&recipients));
    let signature_hex = hex::encode(me.sign(&signing_bytes));

    crate::http::send_ok(
        client
            .put(format!("{hub_url}/conversations/{conv_id}/sender-keys"))
            .bearer_auth(&token)
            .json(&serde_json::json!({
                "sender_pubkey": my_pubkey,
                "sender_key_version": new_version,
                "iteration": iteration,
                "recipients": dist_recipients_json(&recipients, iteration),
                "signature_hex": signature_hex,
                "signer_cert": me.signer_cert(),
            })),
    )
    .await?;

    if key_state["my_keys"].is_null() || !key_state["my_keys"].is_object() {
        key_state["my_keys"] = serde_json::json!({});
    }
    key_state["my_keys"][&conv_id] = serde_json::json!({
        "version": new_version,
        "chain_key_hex": hex::encode(new_chain_key),
        "iteration": iteration,
    });
    save_sender_key_state(&key_state)
}

#[tauri::command]
pub(crate) async fn fetch_group_sender_keys(
    conv_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let identity_path = crate::identity::Identity::default_path().map_err(|e| e.to_string())?;
    let identity = crate::identity::Identity::load(&identity_path).map_err(|e| e.to_string())?;
    let my_dh_sec = identity.e2e_dh_secret();

    let (hub_url, token) = active_session(&state)?;
    let client = state.http_client.clone();

    let entries: Vec<serde_json::Value> = client
        .get(format!("{hub_url}/conversations/{conv_id}/sender-keys"))
        .bearer_auth(&token)
        .send()
        .await
        .map_err(|e| format!("Failed: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Invalid: {e}"))?;

    let mut key_state = load_sender_key_state()?;

    for entry in &entries {
        let sender_pubkey = match entry["sender_pubkey"].as_str() {
            Some(s) => s.to_string(),
            None => continue,
        };
        let sender_key_version = entry["sender_key_version"].as_u64().unwrap_or(1) as u32;
        let wrapped_key_hex = match entry["wrapped_key_hex"].as_str() {
            Some(s) => s,
            None => continue,
        };
        let wrap_nonce_hex = match entry["wrap_nonce_hex"].as_str() {
            Some(s) => s,
            None => continue,
        };

        let dh_resp: serde_json::Value = match client
            .get(format!("{hub_url}/identity/{sender_pubkey}/dh-key"))
            .bearer_auth(&token)
            .send()
            .await
        {
            Ok(r) if r.status().is_success() => r.json().await.unwrap_or(serde_json::Value::Null),
            _ => continue,
        };
        let Some(sender_dh_hex) = verified_dh_key(&dh_resp, &sender_pubkey) else {
            continue;
        };
        if check_dh_pin(&sender_pubkey, &sender_dh_hex).is_err() {
            continue;
        }
        let sender_dh_hex = sender_dh_hex.as_str();
        let sender_dh_bytes = match hex::decode(sender_dh_hex) {
            Ok(b) => b,
            Err(_) => continue,
        };
        let sender_dh_arr: [u8; 32] = match sender_dh_bytes.try_into() {
            Ok(a) => a,
            Err(_) => continue,
        };
        let sender_dh_pub = x25519_dalek::PublicKey::from(sender_dh_arr);

        use aes_gcm::aead::{Aead, KeyInit};
        use aes_gcm::{Aes256Gcm, Key, Nonce};

        let wrap_key = group_wrap_key(&my_dh_sec, &sender_dh_pub, &conv_id);
        let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&wrap_key));
        let nonce_bytes = match hex::decode(wrap_nonce_hex) {
            Ok(b) => b,
            Err(_) => continue,
        };
        let wrapped_bytes = match hex::decode(wrapped_key_hex) {
            Ok(b) => b,
            Err(_) => continue,
        };
        let nonce = Nonce::from_slice(&nonce_bytes);
        let plaintext = match cipher.decrypt(nonce, wrapped_bytes.as_slice()) {
            Ok(p) => p,
            Err(_) => continue,
        };
        if plaintext.len() < 36 {
            continue;
        }
        let chain_key_hex = hex::encode(&plaintext[..32]);
        let unwrapped_iteration =
            u32::from_be_bytes(plaintext[32..36].try_into().unwrap_or([0; 4]));

        let existing_version = key_state["peer_keys"][&conv_id][&sender_pubkey]["version"]
            .as_u64()
            .unwrap_or(0) as u32;
        if sender_key_version <= existing_version {
            continue;
        }

        if key_state["peer_keys"].is_null() || !key_state["peer_keys"].is_object() {
            key_state["peer_keys"] = serde_json::json!({});
        }
        if key_state["peer_keys"][&conv_id].is_null()
            || !key_state["peer_keys"][&conv_id].is_object()
        {
            key_state["peer_keys"][&conv_id] = serde_json::json!({});
        }
        key_state["peer_keys"][&conv_id][&sender_pubkey] = serde_json::json!({
            "version": sender_key_version,
            "chain_key_hex": chain_key_hex,
            "iteration": unwrapped_iteration,
        });
    }

    save_sender_key_state(&key_state)
}

#[tauri::command]
pub(crate) async fn encrypt_group_dm(
    conv_id: String,
    content: String,
    attachments: Option<Vec<AttachmentInfo>>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    use aes_gcm::aead::{Aead, KeyInit};
    use aes_gcm::{Aes256Gcm, Key, Nonce};

    let mut key_state = load_sender_key_state()?;

    let (chain_key, version, iteration) = {
        let entry = key_state["my_keys"]
            .get(&conv_id)
            .filter(|v| v.is_object())
            .cloned()
            .ok_or_else(|| "no_sender_key".to_string())?;
        let ck_hex = entry["chain_key_hex"].as_str().ok_or("bad state")?;
        let ck_bytes = hex::decode(ck_hex).map_err(|e| e.to_string())?;
        let ck_arr: [u8; 32] = ck_bytes
            .try_into()
            .map_err(|_| "bad chain key length".to_string())?;
        let ver = entry["version"].as_u64().unwrap_or(1) as u32;
        let iter = entry["iteration"].as_u64().unwrap_or(0) as u32;
        (ck_arr, ver, iter)
    };

    let msg_key = group_msg_key(&chain_key, iteration);

    let mut nonce_bytes = [0u8; 12];
    nonce_bytes[8..12].copy_from_slice(&iteration.to_be_bytes());
    let nonce = Nonce::from_slice(&nonce_bytes);

    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&msg_key));
    let plaintext = encode_dm_plaintext(content, attachments);
    let ciphertext = cipher
        .encrypt(nonce, plaintext.as_bytes())
        .map_err(|e| e.to_string())?;

    let new_chain_key = group_next_chain_key(&chain_key, iteration);
    let new_iteration = iteration + 1;

    key_state["my_keys"][&conv_id] = serde_json::json!({
        "version": version,
        "chain_key_hex": hex::encode(new_chain_key),
        "iteration": new_iteration,
    });
    save_sender_key_state(&key_state)?;

    let ciphertext_hex = hex::encode(&ciphertext);
    let nonce_hex = hex::encode(nonce_bytes);
    let signing_bytes =
        group_envelope_signing_bytes(&conv_id, version, iteration, &ciphertext_hex, &nonce_hex);
    let me =
        crate::auth_creds::hub_identity(crate::state::active_canonical_pubkey(&state).as_deref())?;
    let signature_hex = hex::encode(me.sign(&signing_bytes));

    Ok(serde_json::json!({
        "sender_pubkey": me.pubkey(),
        "conv_id": conv_id,
        "sender_key_version": version,
        "iteration": iteration,
        "ciphertext_hex": ciphertext_hex,
        "nonce_hex": nonce_hex,
        "signature_hex": signature_hex,
        // Same as the 1:1 envelope: on a paired device `me.sign` is the
        // subkey, and this is what ties it to the canonical pubkey claimed
        // above. `None` on a device that signs as itself.
        "signer_cert": me.signer_cert(),
    }))
}

// ---------------------------------------------------------------------------
// Group membership: add people, leave
// ---------------------------------------------------------------------------

/// The actor's signature over a membership change (the hub's
/// `SignedMemberChange`), so the other members' hubs apply it too. None on a
/// hub that predates `dms.group.signedmembers`: the change then holds there only.
async fn signed_member_change(
    state: &AppState,
    client: &reqwest::Client,
    hub_url: &str,
    conv_id: &str,
    added: &[String],
    removed: &[String],
) -> Result<Option<serde_json::Value>, String> {
    let caps = hub_capabilities(client, hub_url).await;
    if !caps.iter().any(|c| c == "dms.group.signedmembers") {
        return Ok(None);
    }
    let me =
        crate::auth_creds::hub_identity(crate::state::active_canonical_pubkey(state).as_deref())?;
    let issued_at = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or_default();
    let sb = crate::identity::dm_member_change_signing_bytes(
        conv_id,
        &me.pubkey(),
        added,
        removed,
        issued_at,
    );
    let mut signed = serde_json::json!({
        "issued_at": issued_at,
        "signature": hex::encode(me.sign(&sb)),
    });
    if let Some(cert) = me.signer_cert() {
        signed["signer_cert"] = serde_json::json!(cert);
    }
    Ok(Some(signed))
}

/// One member per request, as the hub takes them.
#[tauri::command]
pub(crate) async fn add_group_members(
    conv_id: String,
    pubkeys: Vec<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let (hub_url, token) = active_session(&state)?;
    let client = state.http_client.clone();
    for public_key in pubkeys {
        let signed = signed_member_change(
            &state,
            &client,
            &hub_url,
            &conv_id,
            std::slice::from_ref(&public_key),
            &[],
        )
        .await?;
        let mut body = serde_json::json!({ "public_key": public_key });
        if let Some(signed) = signed {
            body["signed"] = signed;
        }
        crate::http::send_ok(
            client
                .post(format!("{hub_url}/conversations/{conv_id}/members"))
                .bearer_auth(&token)
                .json(&body),
        )
        .await?;
    }
    Ok(())
}

/// The hub lets a member remove only themselves.
#[tauri::command]
pub(crate) async fn leave_group(conv_id: String, state: State<'_, AppState>) -> Result<(), String> {
    let (hub_url, token) = active_session(&state)?;
    let client = state.http_client.clone();
    let me =
        crate::auth_creds::hub_identity(crate::state::active_canonical_pubkey(&state).as_deref())?
            .pubkey();
    let signed = signed_member_change(
        &state,
        &client,
        &hub_url,
        &conv_id,
        &[],
        std::slice::from_ref(&me),
    )
    .await?;
    let mut req = client
        .delete(format!("{hub_url}/conversations/{conv_id}/members/{me}"))
        .bearer_auth(&token);
    if let Some(signed) = signed {
        req = req.json(&signed);
    }
    let resp = req.send().await.map_err(|e| format!("Failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text().await.unwrap_or_default());
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Double Ratchet v2 — session state, KDF helpers, Tauri commands
// ---------------------------------------------------------------------------

/// Persisted Double Ratchet session state for one conversation.
#[derive(serde::Serialize, serde::Deserialize, Clone, Default)]
struct DrSession {
    /// Root key (hex).
    rk: String,
    /// Sending chain key (hex), None before first send.
    cks: Option<String>,
    /// Receiving chain key (hex), None before first receive on a new ratchet step.
    ckr: Option<String>,
    /// Number of messages sent in current sending chain.
    ns: u32,
    /// Number of messages received in current receiving chain.
    nr: u32,
    /// Number of messages sent in previous sending chain (carried into next ratchet header).
    pn: u32,
    /// Current ratchet DH private key (hex of 32-byte X25519 scalar).
    dhs_priv: String,
    /// Current ratchet DH public key (hex).
    dhs_pub: String,
    /// Peer's current ratchet DH public key (hex), None until first message received.
    dhr: Option<String>,
    /// Cached skipped message keys. Key: `"<dhr_hex>:<n>"`, value: msg_key hex.
    mkskipped: std::collections::HashMap<String, String>,
}

/// Wire envelope for a Double Ratchet v2 DM.
#[derive(serde::Serialize, serde::Deserialize, Clone, Debug)]
pub struct DrDmEnvelope {
    pub sender_pubkey: String,
    pub conv_id: String,
    pub ciphertext_hex: String,
    /// Always empty for v2 — the nonce is derived from the message key and is
    /// not transmitted. Present because the hub's `EncryptedDmEnvelope`
    /// requires the field; web sends the same empty string.
    pub nonce_hex: String,
    /// Sender's current ratchet DH public key.
    pub dh_pubkey_hex: String,
    pub signature_hex: String,
    /// Always 2 for v2 envelopes.
    pub v: u8,
    pub message_index: u32,
    pub prev_count: u32,
    /// Present when the signing key is not the sender: a paired device signs
    /// with its subkey and chains it to the canonical identity through this
    /// cert (decisions.md, "Paired-device DMs attribute to canonical via
    /// cert-chained envelopes"). Omitted otherwise, which keeps a
    /// single-device envelope byte-identical to what the vectors pin.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub signer_cert: Option<crate::identity::SubkeyCert>,
}

fn dr_sessions_path() -> Result<std::path::PathBuf, String> {
    crate::accounts::active_dr_sessions_path()
}

// A ratchet can't decrypt its own outbound envelopes (the message keys are
// consumed at encrypt time, the receiving chain belongs to the peer), so the
// sender's plaintext is stashed per message id at send time and read back
// when rendering history. Mirrors web's scoped-localStorage stash.
// One flat JSON map, never pruned — split per conversation if a
// heavy DM user ever notices.
fn load_own_plaintexts() -> std::collections::HashMap<String, DmPlaintext> {
    // Entries written before attachments were stashed are bare strings.
    #[derive(serde::Deserialize)]
    #[serde(untagged)]
    enum Stashed {
        Full(DmPlaintext),
        Text(String),
    }
    let Ok(path) = crate::accounts::active_own_dm_plaintexts_path() else {
        return std::collections::HashMap::new();
    };
    let map: std::collections::HashMap<String, Stashed> = std::fs::read_to_string(&path)
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default();
    map.into_iter()
        .map(|(id, s)| match s {
            Stashed::Full(p) => (id, p),
            Stashed::Text(content) => (
                id,
                DmPlaintext {
                    content,
                    attachments: Vec::new(),
                },
            ),
        })
        .collect()
}

fn save_own_plaintext(message_id: &str, plaintext: DmPlaintext) {
    let Ok(path) = crate::accounts::active_own_dm_plaintexts_path() else {
        return;
    };
    let mut map = load_own_plaintexts();
    map.insert(message_id.to_string(), plaintext);
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(text) = serde_json::to_string(&map) {
        let _ = std::fs::write(&path, text);
    }
}

fn load_dr_sessions() -> Result<std::collections::HashMap<String, DrSession>, String> {
    let path = dr_sessions_path()?;
    if !path.exists() {
        return Ok(std::collections::HashMap::new());
    }
    let text = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    serde_json::from_str(&text).map_err(|e| e.to_string())
}

fn save_dr_sessions(sessions: &std::collections::HashMap<String, DrSession>) -> Result<(), String> {
    let path = dr_sessions_path()?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(sessions).map_err(|e| e.to_string())?;
    std::fs::write(&path, text).map_err(|e| e.to_string())
}

/// KDF_RK — derive a new root key and chain key from the current root key and a DH output.
/// `out = HKDF-SHA256(ikm=dh_output, salt=rk, info="wavvon/dr-rk/v2", len=64)`
fn kdf_rk(rk: &[u8; 32], dh_output: &[u8; 32]) -> ([u8; 32], [u8; 32]) {
    use hkdf::Hkdf;
    use sha2::Sha256;
    let hk = Hkdf::<Sha256>::new(Some(rk), dh_output);
    let mut out = [0u8; 64];
    hk.expand(b"wavvon/dr-rk/v2", &mut out)
        .expect("HKDF expand 64 bytes always succeeds");
    let mut new_rk = [0u8; 32];
    let mut new_ck = [0u8; 32];
    new_rk.copy_from_slice(&out[..32]);
    new_ck.copy_from_slice(&out[32..]);
    (new_rk, new_ck)
}

/// KDF_CK — derive a message key and the next chain key from the current chain key.
/// `out = HKDF-SHA256(ikm=ck, salt=&[], info="wavvon/dr-ck-step/v2", len=64)`
fn kdf_ck(ck: &[u8; 32]) -> ([u8; 32], [u8; 32]) {
    use hkdf::Hkdf;
    use sha2::Sha256;
    let hk = Hkdf::<Sha256>::new(None, ck);
    let mut out = [0u8; 64];
    hk.expand(b"wavvon/dr-ck-step/v2", &mut out)
        .expect("HKDF expand 64 bytes always succeeds");
    let mut msg_key = [0u8; 32];
    let mut new_ck = [0u8; 32];
    msg_key.copy_from_slice(&out[..32]);
    new_ck.copy_from_slice(&out[32..]);
    (msg_key, new_ck)
}

/// derive_nonce — produce a 12-byte AES-GCM nonce deterministically from a message key.
/// `HKDF-SHA256(ikm=msg_key, salt=&[], info="wavvon/dr-nonce/v2", len=12)`
fn derive_nonce_dr(msg_key: &[u8; 32]) -> [u8; 12] {
    use hkdf::Hkdf;
    use sha2::Sha256;
    let hk = Hkdf::<Sha256>::new(None, msg_key);
    let mut out = [0u8; 12];
    hk.expand(b"wavvon/dr-nonce/v2", &mut out)
        .expect("HKDF expand 12 bytes always succeeds");
    out
}

/// Signing bytes for a DR v2 DM envelope.
/// Tag: `b"wavvon/dm-ciphertext/v2\0"` — matches `wavvon_identity::dr_envelope_signing_bytes`.
/// Signing bytes of a legacy 1:1 envelope (`wavvon/dm-ciphertext/v1`).
/// Ciphertext and nonce are their hex strings, as the sender signed them.
pub(crate) fn dm_envelope_signing_bytes(
    conv_id: &str,
    ciphertext_hex: &str,
    nonce_hex: &str,
    dh_pubkey_hex: &str,
) -> Vec<u8> {
    let mut out = b"wavvon/dm-ciphertext/v1\0".to_vec();
    for field in [conv_id, ciphertext_hex, nonce_hex, dh_pubkey_hex] {
        out.extend_from_slice(&(field.len() as u32).to_le_bytes());
        out.extend_from_slice(field.as_bytes());
    }
    out
}

/// Whether `sender` (the conversation member the hub names as the message's
/// sender) signed this envelope: directly, or through a device whose cert
/// `sender` issued. 1:1 v1, double-ratchet v2 and group envelopes each sign
/// their own bytes.
pub(crate) fn envelope_signed_by(conv_id: &str, env: &serde_json::Value, sender: &str) -> bool {
    let str_of = |k: &str| env[k].as_str().unwrap_or_default();
    let u32_of = |k: &str| env[k].as_u64().and_then(|v| u32::try_from(v).ok());
    if str_of("sender_pubkey") != sender {
        return false;
    }
    let signed = if env.get("sender_key_version").is_some() {
        let (Some(version), Some(iteration)) = (u32_of("sender_key_version"), u32_of("iteration"))
        else {
            return false;
        };
        group_envelope_signing_bytes(
            conv_id,
            version,
            iteration,
            str_of("ciphertext_hex"),
            str_of("nonce_hex"),
        )
    } else if env["v"].as_u64() == Some(2) {
        let (Some(index), Some(prev)) = (u32_of("message_index"), u32_of("prev_count")) else {
            return false;
        };
        dr_envelope_signing_bytes(
            conv_id,
            index,
            prev,
            str_of("ciphertext_hex"),
            str_of("dh_pubkey_hex"),
        )
    } else {
        dm_envelope_signing_bytes(
            conv_id,
            str_of("ciphertext_hex"),
            str_of("nonce_hex"),
            str_of("dh_pubkey_hex"),
        )
    };
    let Ok(sig) = hex::decode(str_of("signature_hex")) else {
        return false;
    };
    let signer = match env.get("signer_cert").filter(|c| !c.is_null()) {
        None => sender.to_string(),
        Some(cert) => {
            let Ok(cert) = serde_json::from_value::<crate::identity::SubkeyCert>(cert.clone())
            else {
                return false;
            };
            if cert.master_pubkey != sender || cert.verify().is_err() {
                return false;
            }
            cert.subkey_pubkey
        }
    };
    crate::identity::verify_signature(&signer, &signed, &sig).is_ok()
}

pub(crate) fn dr_envelope_signing_bytes(
    conv_id: &str,
    message_index: u32,
    prev_count: u32,
    ciphertext_hex: &str,
    dh_pubkey_hex: &str,
) -> Vec<u8> {
    fn len_prefixed(out: &mut Vec<u8>, s: &str) {
        let b = s.as_bytes();
        out.extend_from_slice(&(b.len() as u32).to_le_bytes());
        out.extend_from_slice(b);
    }
    let mut out = b"wavvon/dm-ciphertext/v2\0".to_vec();
    len_prefixed(&mut out, conv_id);
    out.extend_from_slice(&message_index.to_le_bytes());
    out.extend_from_slice(&prev_count.to_le_bytes());
    len_prefixed(&mut out, ciphertext_hex);
    len_prefixed(&mut out, dh_pubkey_hex);
    out
}

/// Generate a fresh X25519 keypair for use as a ratchet DH key.
/// Returns `(priv_hex, pub_hex)`.
fn generate_ratchet_keypair() -> (String, String) {
    use rand::RngCore;
    let mut seed = zeroize::Zeroizing::new([0u8; 32]);
    rand::rngs::OsRng.fill_bytes(&mut *seed);
    let priv_key = x25519_dalek::StaticSecret::from(*seed);
    let pub_key = x25519_dalek::PublicKey::from(&priv_key);
    (
        hex::encode(priv_key.to_bytes()),
        hex::encode(pub_key.as_bytes()),
    )
}

/// Decode a hex string into a 32-byte X25519 StaticSecret.
fn static_secret_from_hex(hex_str: &str) -> Result<x25519_dalek::StaticSecret, String> {
    let bytes = hex::decode(hex_str).map_err(|e| e.to_string())?;
    let arr: [u8; 32] = bytes
        .try_into()
        .map_err(|_| "DH key must be 32 bytes".to_string())?;
    Ok(x25519_dalek::StaticSecret::from(arr))
}

/// Decode a hex string into a 32-byte X25519 PublicKey.
fn public_key_from_hex(hex_str: &str) -> Result<x25519_dalek::PublicKey, String> {
    let bytes = hex::decode(hex_str).map_err(|e| e.to_string())?;
    let arr: [u8; 32] = bytes
        .try_into()
        .map_err(|_| "DH pubkey must be 32 bytes".to_string())?;
    Ok(x25519_dalek::PublicKey::from(arr))
}

/// rk0 = HKDF(ikm=X25519(my_static, their_static), salt=conv_id,
/// info="wavvon/dr-init/v2", len=32) — the shared DR root both sides derive.
fn dr_root_key(
    conv_id: &str,
    my_static_priv: &x25519_dalek::StaticSecret,
    their_static_pub: &x25519_dalek::PublicKey,
) -> Result<[u8; 32], String> {
    use hkdf::Hkdf;
    use sha2::Sha256;
    let static_shared = my_static_priv.diffie_hellman(their_static_pub);
    let hk = Hkdf::<Sha256>::new(Some(conv_id.as_bytes()), static_shared.as_bytes());
    let mut rk0 = [0u8; 32];
    hk.expand(b"wavvon/dr-init/v2", &mut rk0)
        .map_err(|e| e.to_string())?;
    Ok(rk0)
}

/// Initialise a DR v2 session as Alice (the initiator). Pure — no disk I/O.
fn initiator_init_session(
    conv_id: &str,
    my_static_priv: &x25519_dalek::StaticSecret,
    their_dh_pub_hex: &str,
) -> Result<DrSession, String> {
    let their_static_pub = public_key_from_hex(their_dh_pub_hex)?;
    let rk0 = dr_root_key(conv_id, my_static_priv, &their_static_pub)?;

    // Fresh ephemeral ratchet keypair; (rk, cks) = KDF_RK(rk0, X25519(eph, their_static))
    let (eph_priv_hex, eph_pub_hex) = generate_ratchet_keypair();
    let eph_priv = static_secret_from_hex(&eph_priv_hex)?;
    let dh_out = eph_priv.diffie_hellman(&their_static_pub);
    let dh_out_arr: [u8; 32] = *dh_out.as_bytes();
    let (rk, cks) = kdf_rk(&rk0, &dh_out_arr);

    Ok(DrSession {
        rk: hex::encode(rk),
        cks: Some(hex::encode(cks)),
        ckr: None,
        ns: 0,
        nr: 0,
        pn: 0,
        dhs_priv: eph_priv_hex,
        dhs_pub: eph_pub_hex,
        dhr: None,
        mkskipped: std::collections::HashMap::new(),
    })
}

/// Initialise a DR v2 session as Bob (the responder), from the first inbound
/// envelope's ratchet key. Pure — no disk I/O. Mirrors packages/core
/// `decryptDmDr`'s empty-session branch: the receiving chain must equal the
/// initiator's sending chain (KDF_RK(rk0, X25519(my_static, their_eph))),
/// and our own fresh ratchet keypair seeds the sending chain the initiator
/// will derive on its next ratchet step.
fn responder_init_session(
    conv_id: &str,
    my_static_priv: &x25519_dalek::StaticSecret,
    their_static_dh_pub_hex: &str,
    incoming_dhr_hex: &str,
) -> Result<DrSession, String> {
    let their_static_pub = public_key_from_hex(their_static_dh_pub_hex)?;
    let incoming_dhr = public_key_from_hex(incoming_dhr_hex)?;
    let rk0 = dr_root_key(conv_id, my_static_priv, &their_static_pub)?;

    let dh_recv = my_static_priv.diffie_hellman(&incoming_dhr);
    let dh_recv_arr: [u8; 32] = *dh_recv.as_bytes();
    let (rk, ckr) = kdf_rk(&rk0, &dh_recv_arr);

    let (eph_priv_hex, eph_pub_hex) = generate_ratchet_keypair();
    let eph_priv = static_secret_from_hex(&eph_priv_hex)?;
    let dh_send = eph_priv.diffie_hellman(&incoming_dhr);
    let dh_send_arr: [u8; 32] = *dh_send.as_bytes();
    let (rk2, cks) = kdf_rk(&rk, &dh_send_arr);

    Ok(DrSession {
        rk: hex::encode(rk2),
        cks: Some(hex::encode(cks)),
        ckr: Some(hex::encode(ckr)),
        ns: 0,
        nr: 0,
        pn: 0,
        dhs_priv: eph_priv_hex,
        dhs_pub: eph_pub_hex,
        dhr: Some(incoming_dhr_hex.to_string()),
        mkskipped: std::collections::HashMap::new(),
    })
}

/// Initialise a Double Ratchet v2 session as Alice (the initiator).
///
/// Idempotent: if the session already exists for `conv_id`, returns Ok immediately.
#[tauri::command]
pub(crate) async fn init_dr_session(
    conv_id: String,
    their_dh_pub_hex: String,
) -> Result<(), String> {
    let mut sessions = load_dr_sessions()?;
    if sessions.contains_key(&conv_id) {
        return Ok(());
    }

    let identity_path = crate::identity::Identity::default_path().map_err(|e| e.to_string())?;
    let identity = crate::identity::Identity::load(&identity_path).map_err(|e| e.to_string())?;
    let my_dh_priv = identity.e2e_dh_secret();

    let session = initiator_init_session(&conv_id, &my_dh_priv, &their_dh_pub_hex)?;
    sessions.insert(conv_id, session);
    save_dr_sessions(&sessions)
}

/// Encrypt a message using Double Ratchet v2, returning a signed `DrDmEnvelope`.
#[tauri::command]
pub(crate) async fn encrypt_dm_dr(
    conv_id: String,
    content: String,
    attachments: Option<Vec<AttachmentInfo>>,
    state: State<'_, AppState>,
) -> Result<DrDmEnvelope, String> {
    use aes_gcm::aead::{Aead, KeyInit};
    use aes_gcm::{Aes256Gcm, Key, Nonce};

    // Who the hub seated this session as, not who this device is: it verifies
    // the signature against that pubkey and refuses the message otherwise.
    let me =
        crate::auth_creds::hub_identity(crate::state::active_canonical_pubkey(&state).as_deref())?;

    let mut sessions = load_dr_sessions()?;
    let session = sessions
        .get_mut(&conv_id)
        .ok_or_else(|| "dr_session_not_initialised".to_string())?;

    let cks_hex = session
        .cks
        .clone()
        .ok_or_else(|| "no_sending_chain_key".to_string())?;
    let cks_bytes = hex::decode(&cks_hex).map_err(|e| e.to_string())?;
    let cks_arr: [u8; 32] = cks_bytes
        .try_into()
        .map_err(|_| "bad chain key length".to_string())?;

    let (mk, new_cks) = kdf_ck(&cks_arr);
    let nonce_bytes = derive_nonce_dr(&mk);

    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&mk));
    let nonce = Nonce::from_slice(&nonce_bytes);
    let plaintext = encode_dm_plaintext(content, attachments);
    let ciphertext = cipher
        .encrypt(nonce, plaintext.as_bytes())
        .map_err(|e| e.to_string())?;
    let ciphertext_hex = hex::encode(&ciphertext);

    let message_index = session.ns;
    let prev_count = session.pn;
    let dhs_pub = session.dhs_pub.clone();

    let signing_bytes = dr_envelope_signing_bytes(
        &conv_id,
        message_index,
        prev_count,
        &ciphertext_hex,
        &dhs_pub,
    );
    let signature_hex = hex::encode(me.sign(&signing_bytes));

    // Advance state
    session.cks = Some(hex::encode(new_cks));
    session.ns += 1;

    save_dr_sessions(&sessions)?;

    Ok(DrDmEnvelope {
        sender_pubkey: me.pubkey(),
        conv_id,
        ciphertext_hex,
        nonce_hex: String::new(),
        dh_pubkey_hex: dhs_pub,
        signature_hex,
        v: 2,
        message_index,
        prev_count,
        signer_cert: me.signer_cert(),
    })
}

/// Inner synchronous DR decrypt used both by `decrypt_dm_dr` and `get_dm_messages`.
fn decrypt_dm_dr_inner(
    conv_id: &str,
    envelope: &serde_json::Value,
    sender_static_dh_pub_hex: Option<&str>,
) -> Result<DmPlaintext, String> {
    use aes_gcm::aead::{Aead, KeyInit};
    use aes_gcm::{Aes256Gcm, Key, Nonce};

    let ciphertext_hex = envelope["ciphertext_hex"]
        .as_str()
        .ok_or("missing ciphertext_hex")?;
    let dh_pubkey_hex = envelope["dh_pubkey_hex"]
        .as_str()
        .ok_or("missing dh_pubkey_hex")?;
    let message_index = envelope["message_index"]
        .as_u64()
        .ok_or("missing message_index")? as u32;
    let prev_count = envelope["prev_count"].as_u64().unwrap_or(0) as u32;

    let mut sessions = load_dr_sessions()?;
    if !sessions.contains_key(conv_id) {
        // First inbound DR message of a conversation this side never sent
        // in: responder-init from the envelope's ratchet key + the sender's
        // published static DH key. Only for a MISSING session — an existing
        // initiator session (ckr still None) must take the DH-ratchet step
        // below instead, never re-init.
        let Some(sender_key) = sender_static_dh_pub_hex else {
            return Err("dr_session_not_initialised".to_string());
        };
        let identity_path = crate::identity::Identity::default_path().map_err(|e| e.to_string())?;
        let identity =
            crate::identity::Identity::load(&identity_path).map_err(|e| e.to_string())?;
        let my_dh_priv = identity.e2e_dh_secret();
        let session = responder_init_session(conv_id, &my_dh_priv, sender_key, dh_pubkey_hex)?;
        sessions.insert(conv_id.to_string(), session);
    }
    let session = sessions
        .get_mut(conv_id)
        .ok_or_else(|| "dr_session_not_initialised".to_string())?;

    // Check skipped-key cache first
    let skipped_key_entry = format!("{}:{}", dh_pubkey_hex, message_index);
    if let Some(mk_hex) = session.mkskipped.remove(&skipped_key_entry) {
        let mk_bytes = hex::decode(&mk_hex).map_err(|e| e.to_string())?;
        let mk_arr: [u8; 32] = mk_bytes
            .try_into()
            .map_err(|_| "bad msg key length".to_string())?;
        let nonce_bytes = derive_nonce_dr(&mk_arr);
        let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&mk_arr));
        let ct = hex::decode(ciphertext_hex).map_err(|e| e.to_string())?;
        let plaintext_bytes = cipher
            .decrypt(Nonce::from_slice(&nonce_bytes), ct.as_slice())
            .map_err(|_| "decryption failed".to_string())?;
        save_dr_sessions(&sessions)?;
        return parse_dm_plaintext(&plaintext_bytes);
    }

    const MAX_SKIP: usize = 1000;

    // Check whether the message uses a new ratchet key
    let is_new_ratchet = session.dhr.as_deref() != Some(dh_pubkey_hex);

    if is_new_ratchet {
        // Cache skipped keys in old receiving chain up to prev_count
        if let Some(ref ckr_hex) = session.ckr.clone() {
            let old_dhr = session.dhr.clone().unwrap_or_default();
            let ckr_bytes = hex::decode(ckr_hex).map_err(|e| e.to_string())?;
            let mut ckr: [u8; 32] = ckr_bytes
                .try_into()
                .map_err(|_| "bad chain key length".to_string())?;

            let to_skip = prev_count.saturating_sub(session.nr);
            if session.mkskipped.len() + to_skip as usize > MAX_SKIP {
                return Err("too_many_skipped_messages".to_string());
            }
            for n in session.nr..prev_count {
                let (mk, new_ckr) = kdf_ck(&ckr);
                session
                    .mkskipped
                    .insert(format!("{}:{}", old_dhr, n), hex::encode(mk));
                ckr = new_ckr;
            }
        }

        // DH ratchet step
        let rk_bytes = hex::decode(&session.rk).map_err(|e| e.to_string())?;
        let rk: [u8; 32] = rk_bytes
            .try_into()
            .map_err(|_| "bad root key length".to_string())?;
        let my_dhs_priv = static_secret_from_hex(&session.dhs_priv)?;
        let their_new_pub = public_key_from_hex(dh_pubkey_hex)?;
        let dh_recv = my_dhs_priv.diffie_hellman(&their_new_pub);
        let dh_recv_arr: [u8; 32] = *dh_recv.as_bytes();
        let (new_rk, new_ckr) = kdf_rk(&rk, &dh_recv_arr);

        // Generate new sending DH keypair
        let (new_dhs_priv_hex, new_dhs_pub_hex) = generate_ratchet_keypair();
        let new_dhs_priv = static_secret_from_hex(&new_dhs_priv_hex)?;
        let dh_send = new_dhs_priv.diffie_hellman(&their_new_pub);
        let dh_send_arr: [u8; 32] = *dh_send.as_bytes();
        let (new_rk2, new_cks) = kdf_rk(&new_rk, &dh_send_arr);

        session.rk = hex::encode(new_rk2);
        session.cks = Some(hex::encode(new_cks));
        session.pn = session.ns;
        session.ns = 0;
        session.nr = 0;
        session.dhr = Some(dh_pubkey_hex.to_string());
        session.ckr = Some(hex::encode(new_ckr));
        session.dhs_priv = new_dhs_priv_hex;
        session.dhs_pub = new_dhs_pub_hex;
    }

    // Advance receiving chain to message_index, caching skipped keys
    let ckr_hex = session
        .ckr
        .clone()
        .ok_or_else(|| "no_receiving_chain_key".to_string())?;
    let ckr_bytes = hex::decode(&ckr_hex).map_err(|e| e.to_string())?;
    let mut ckr: [u8; 32] = ckr_bytes
        .try_into()
        .map_err(|_| "bad chain key length".to_string())?;

    let to_skip = message_index.saturating_sub(session.nr);
    if session.mkskipped.len() + to_skip as usize > MAX_SKIP {
        return Err("too_many_skipped_messages".to_string());
    }
    for n in session.nr..message_index {
        let (mk, new_ckr) = kdf_ck(&ckr);
        let cache_key = format!("{}:{}", dh_pubkey_hex, n);
        session.mkskipped.insert(cache_key, hex::encode(mk));
        ckr = new_ckr;
    }

    // Decrypt message at message_index
    let (mk, new_ckr) = kdf_ck(&ckr);
    let nonce_bytes = derive_nonce_dr(&mk);
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&mk));
    let ct = hex::decode(ciphertext_hex).map_err(|e| e.to_string())?;
    let plaintext_bytes = cipher
        .decrypt(Nonce::from_slice(&nonce_bytes), ct.as_slice())
        .map_err(|_| "decryption failed".to_string())?;

    session.ckr = Some(hex::encode(new_ckr));
    session.nr = message_index + 1;

    save_dr_sessions(&sessions)?;

    parse_dm_plaintext(&plaintext_bytes)
}

fn decrypt_group_dm_inner(
    conv_id: &str,
    envelope: &serde_json::Value,
    identity: &crate::identity::Identity,
) -> Result<DmPlaintext, String> {
    use aes_gcm::aead::{Aead, KeyInit};
    use aes_gcm::{Aes256Gcm, Key, Nonce};

    let sender_pubkey = envelope["sender_pubkey"]
        .as_str()
        .ok_or("missing sender_pubkey")?;
    let sender_key_version = envelope["sender_key_version"].as_u64().unwrap_or(1) as u32;
    let iteration = envelope["iteration"].as_u64().ok_or("missing iteration")? as u32;
    let ciphertext_hex = envelope["ciphertext_hex"]
        .as_str()
        .ok_or("missing ciphertext_hex")?;
    let nonce_hex = envelope["nonce_hex"].as_str().ok_or("missing nonce_hex")?;

    if sender_pubkey == identity.public_key_hex() {
        return Err("own_message".to_string());
    }

    let key_state = load_sender_key_state()?;

    let peer_entry = key_state["peer_keys"][conv_id][sender_pubkey]
        .as_object()
        .ok_or_else(|| "key_not_found".to_string())?;

    let stored_version = peer_entry
        .get("version")
        .and_then(|v| v.as_u64())
        .unwrap_or(1) as u32;
    if stored_version != sender_key_version {
        return Err("version_mismatch".to_string());
    }

    let stored_ck_hex = peer_entry
        .get("chain_key_hex")
        .and_then(|v| v.as_str())
        .ok_or("bad state")?;
    let stored_ck_bytes = hex::decode(stored_ck_hex).map_err(|e| e.to_string())?;
    let mut chain_key: [u8; 32] = stored_ck_bytes
        .try_into()
        .map_err(|_| "bad chain key length".to_string())?;
    let stored_iteration = peer_entry
        .get("iteration")
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;

    if stored_iteration > iteration {
        return Err("chain_advanced_past_message".to_string());
    }

    for i in stored_iteration..iteration {
        chain_key = group_next_chain_key(&chain_key, i);
    }

    let msg_key = group_msg_key(&chain_key, iteration);

    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&msg_key));
    let nonce_bytes = hex::decode(nonce_hex).map_err(|e| e.to_string())?;
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ct = hex::decode(ciphertext_hex).map_err(|e| e.to_string())?;
    let plaintext_bytes = cipher
        .decrypt(nonce, ct.as_slice())
        .map_err(|_| "decryption failed".to_string())?;
    parse_dm_plaintext(&plaintext_bytes)
}

#[cfg(test)]
mod tests {
    use super::{dist_recipients_json, dist_signing_pairs, WrappedForRecipient};

    fn wrapped() -> Vec<WrappedForRecipient> {
        vec![
            WrappedForRecipient {
                pubkey: "bb".repeat(32),
                wrapped_hex: "11".repeat(48),
                nonce_hex: "0102030405060708090a0b0c".to_string(),
            },
            WrappedForRecipient {
                pubkey: "cc".repeat(32),
                wrapped_hex: "22".repeat(48),
                nonce_hex: "0c0b0a090807060504030201".to_string(),
            },
        ]
    }

    /// The signature covers the wrapped key, and not the nonce beside it.
    ///
    /// The two used to be packed into one `"wrapped:nonce"` string that was
    /// passed as the `wrapped_hex` half of the pairs, so this side signed over
    /// something the hub — which signs over `wrapped_key_hex` alone — could
    /// never reproduce. Every sender-key distribution was refused, and with it
    /// every group conversation, since nobody can send under a key nobody
    /// could be handed. The mirror of the signing function was correct all
    /// along; the caller was not, which is why no wire vector caught it.
    #[test]
    fn the_signed_pairs_carry_the_wrapped_key_and_not_the_nonce() {
        let pairs = dist_signing_pairs(&wrapped());
        assert_eq!(pairs.len(), 2);
        for (_, wrapped_hex) in &pairs {
            assert!(
                !wrapped_hex.contains(':'),
                "the nonce must not be packed into the signed value: {wrapped_hex}"
            );
        }
        assert_eq!(pairs[0].1, "11".repeat(48));
        assert_eq!(pairs[1].1, "22".repeat(48));
    }

    /// Every blob carries its iteration.
    ///
    /// The hub's `SenderKeyRecipientBlob` requires it and has no default, so a
    /// body without it was refused as unprocessable before any signature was
    /// looked at — a second, independent reason the same request could never
    /// succeed.
    #[test]
    fn every_recipient_blob_carries_its_iteration() {
        let blobs = dist_recipients_json(&wrapped(), 7);
        assert_eq!(blobs.len(), 2);
        for blob in &blobs {
            assert_eq!(blob["iteration"], 7);
            assert!(blob["recipient_pubkey"].is_string());
            assert!(blob["wrapped_key_hex"].is_string());
            assert!(blob["wrap_nonce_hex"].is_string());
        }
        assert_eq!(blobs[0]["wrap_nonce_hex"], "0102030405060708090a0b0c");
    }

    use super::*;

    fn static_keypair(seed_byte: u8) -> (x25519_dalek::StaticSecret, String) {
        // Same ed25519-seed -> x25519 derivation as Identity::dh_keypair /
        // packages/core dhKeypairFromSeed.
        use sha2::{Digest, Sha512};
        let seed = [seed_byte; 32];
        let hash = Sha512::digest(seed);
        let mut scalar = [0u8; 32];
        scalar.copy_from_slice(&hash[..32]);
        scalar[0] &= 248;
        scalar[31] &= 127;
        scalar[31] |= 64;
        let secret = x25519_dalek::StaticSecret::from(scalar);
        let public = x25519_dalek::PublicKey::from(&secret);
        (secret, hex::encode(public.as_bytes()))
    }

    /// The responder's receiving chain must equal the initiator's sending
    /// chain — the load-bearing equality behind first-message decryption.
    #[test]
    fn responder_receiving_chain_matches_initiator_sending_chain() {
        let (alice_priv, alice_pub_hex) = static_keypair(1);
        let (bob_priv, bob_pub_hex) = static_keypair(2);

        let alice = initiator_init_session("conv-t", &alice_priv, &bob_pub_hex).unwrap();
        let bob =
            responder_init_session("conv-t", &bob_priv, &alice_pub_hex, &alice.dhs_pub).unwrap();

        assert_eq!(bob.ckr, alice.cks);
        assert_eq!(bob.dhr.as_deref(), Some(alice.dhs_pub.as_str()));
    }

    /// Cross-language vector: a real envelope produced by packages/core
    /// (TS initiator, seeds 0x07/0x08, conv "conv-vector") must decrypt via
    /// the Rust responder init + chain advance — the exact web->desktop DM
    /// path. Regenerate with initDrSession + encryptDmDr if the DR scheme
    /// ever changes version.
    #[test]
    fn decrypts_ts_initiator_envelope() {
        use aes_gcm::aead::{Aead, KeyInit};
        use aes_gcm::{Aes256Gcm, Key, Nonce};

        let alice_static_dh_pub =
            "761d88ec830413919dfe9d4d1d56f17e653c8c994082df5b137b90a0ae6edf74";
        let envelope_dh_pub = "3425a8a1af9131f1eb9b254629a36f169beb721ee972d9f0475597abb2f1826a";
        let ciphertext_hex = "82d09b7ad0a6c8096a96579fabb071904f59db8cdf6ebeed0d762f2206985b81396b3bb664865dcc2c187730258966011dd950";

        let (bob_priv, _) = static_keypair(0x08);
        let session = responder_init_session(
            "conv-vector",
            &bob_priv,
            alice_static_dh_pub,
            envelope_dh_pub,
        )
        .unwrap();

        // Advance the receiving chain to message_index 0 and decrypt —
        // the same steps decrypt_dm_dr_inner performs after init.
        let ckr_bytes = hex::decode(session.ckr.unwrap()).unwrap();
        let ckr: [u8; 32] = ckr_bytes.try_into().unwrap();
        let (mk, _) = kdf_ck(&ckr);
        let nonce_bytes = derive_nonce_dr(&mk);
        let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&mk));
        let ct = hex::decode(ciphertext_hex).unwrap();
        let plaintext_bytes = cipher
            .decrypt(Nonce::from_slice(&nonce_bytes), ct.as_slice())
            .expect("TS-initiator envelope must decrypt under the Rust responder chain");
        let v: serde_json::Value = serde_json::from_slice(&plaintext_bytes).unwrap();
        assert_eq!(v["content"], "cross-language vector");
    }

    /// Decrypt message 0 of a TS-initiated conversation with Bob (seed 0x08)
    /// as the responder — the steps decrypt_dm_dr_inner takes after init.
    fn responder_decrypt_first(conv: &str, envelope_dh_pub: &str, ciphertext_hex: &str) -> Vec<u8> {
        use aes_gcm::aead::{Aead, KeyInit};
        use aes_gcm::{Aes256Gcm, Key, Nonce};
        let (_, alice_pub) = static_keypair(0x07);
        let (bob_priv, _) = static_keypair(0x08);
        let session = responder_init_session(conv, &bob_priv, &alice_pub, envelope_dh_pub).unwrap();
        let ckr: [u8; 32] = hex::decode(session.ckr.unwrap())
            .unwrap()
            .try_into()
            .unwrap();
        let (mk, _) = kdf_ck(&ckr);
        let nonce_bytes = derive_nonce_dr(&mk);
        Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&mk))
            .decrypt(
                Nonce::from_slice(&nonce_bytes),
                hex::decode(ciphertext_hex).unwrap().as_slice(),
            )
            .unwrap()
    }

    /// Cross-language vector with an attachment inside the ciphertext, made
    /// by packages/core encryptDmDr (seeds 0x07/0x08, conv
    /// "conv-attach-vector"). crypto.test.ts pins the opposite direction.
    #[test]
    fn decrypts_ts_envelope_with_attachment() {
        let pt = responder_decrypt_first(
            "conv-attach-vector",
            "ca6ef9a0cc4898a1d8c2949db97e496d4756d0be299d74db549671771af4dd0e",
            "978ff2cf1764eeba6e972163314f6f64e9925c4146de87de1c4d395b024339eafa58206baec8a8545e4a711b2b7288ac96f0c4ecf2bfde04247c858455bf5179dd2d442b264b895c764557a3b6ba6d7d4b1396931109e98eb4e3e00ea67dbec71d285febbd4058be970f2e2ea4d03021fdb4eb2e30e09fc3907b2614",
        );
        let p = parse_dm_plaintext(&pt).unwrap();
        assert_eq!(p.content, "ts attachment vector");
        assert_eq!(p.attachments.len(), 1);
        assert_eq!(p.attachments[0].name, "b.png");
        assert_eq!(p.attachments[0].mime, "image/png");
        assert_eq!(p.attachments[0].data_b64, "iVBORw==");
    }

    #[test]
    fn dm_plaintext_round_trips_attachments_and_omits_none() {
        let att = AttachmentInfo {
            name: "a.txt".into(),
            mime: "text/plain".into(),
            data_b64: "aGk=".into(),
        };
        let with = encode_dm_plaintext("hi".into(), Some(vec![att]));
        let back = parse_dm_plaintext(with.as_bytes()).unwrap();
        assert_eq!(back.content, "hi");
        assert_eq!(back.attachments[0].data_b64, "aGk=");
        // Text-only stays byte-identical to the pre-attachment layout.
        assert_eq!(
            encode_dm_plaintext("hi".into(), None),
            r#"{"content":"hi"}"#
        );
        assert_eq!(
            encode_dm_plaintext("hi".into(), Some(vec![])),
            r#"{"content":"hi"}"#
        );
    }

    /// The hub's `EncryptedDmEnvelope` requires every field, `nonce_hex`
    /// included, so an envelope that omits it is rejected at
    /// deserialization: 422, no row, nothing stored. That is how desktop DMs
    /// reached nothing silently until 2026-09-06. Web sends the same empty
    /// string.
    #[test]
    fn dr_envelope_carries_every_field_the_hub_requires() {
        let env = DrDmEnvelope {
            sender_pubkey: "aa".into(),
            conv_id: "conv-shape".into(),
            ciphertext_hex: "bb".into(),
            nonce_hex: String::new(),
            dh_pubkey_hex: "cc".into(),
            signature_hex: "dd".into(),
            v: 2,
            message_index: 0,
            prev_count: 0,
            signer_cert: None,
        };
        let json: serde_json::Value = serde_json::to_value(&env).unwrap();
        for field in [
            "sender_pubkey",
            "conv_id",
            "ciphertext_hex",
            "nonce_hex",
            "dh_pubkey_hex",
            "signature_hex",
            "v",
        ] {
            assert!(json.get(field).is_some(), "missing {field}");
        }
        assert_eq!(json["nonce_hex"], "");
    }
}

#[cfg(test)]
mod envelope_vector_tests {
    use super::{
        dm_envelope_signing_bytes, dr_envelope_signing_bytes, envelope_signed_by,
        group_envelope_signing_bytes,
    };
    use crate::wire_vectors::{n, out, s, vector};
    use ed25519_dalek::{Signer, SigningKey};

    #[test]
    fn signing_bytes_match_the_shared_vectors() {
        let v = vector("dm_envelope");
        assert_eq!(
            hex::encode(dm_envelope_signing_bytes(
                &s(v, "conversation_id"),
                &s(v, "ciphertext"),
                &s(v, "nonce"),
                &s(v, "sender_dh_pubkey")
            )),
            out(v, "signing_bytes")
        );
        let v = vector("dr_envelope");
        assert_eq!(
            hex::encode(dr_envelope_signing_bytes(
                &s(v, "conversation_id"),
                n(v, "message_index") as u32,
                n(v, "prev_count") as u32,
                &s(v, "ciphertext"),
                &s(v, "dh_pubkey")
            )),
            out(v, "signing_bytes")
        );
        let v = vector("group_dm_envelope");
        assert_eq!(
            hex::encode(group_envelope_signing_bytes(
                &s(v, "conversation_id"),
                n(v, "sender_key_version") as u32,
                n(v, "iteration") as u32,
                &s(v, "ciphertext"),
                &s(v, "nonce")
            )),
            out(v, "signing_bytes")
        );
    }

    #[test]
    fn only_the_named_sender_can_have_signed_an_envelope() {
        let alice = SigningKey::from_bytes(&[5u8; 32]);
        let hub = SigningKey::from_bytes(&[6u8; 32]);
        let alice_pk = hex::encode(alice.verifying_key().as_bytes());
        let signed = super::dr_envelope_signing_bytes("c1", 1, 0, "aa", "bb");
        let env = |key: &SigningKey, sender: &str| {
            serde_json::json!({
                "v": 2, "sender_pubkey": sender, "message_index": 1, "prev_count": 0,
                "ciphertext_hex": "aa", "dh_pubkey_hex": "bb",
                "signature_hex": hex::encode(key.sign(&signed).to_bytes()),
            })
        };
        assert!(envelope_signed_by("c1", &env(&alice, &alice_pk), &alice_pk));
        // Forged by the relaying hub, or attributed to somebody else.
        assert!(!envelope_signed_by("c1", &env(&hub, &alice_pk), &alice_pk));
        assert!(!envelope_signed_by(
            "c1",
            &env(&alice, &alice_pk),
            &"ff".repeat(32)
        ));
        // Moved to another conversation.
        assert!(!envelope_signed_by(
            "c2",
            &env(&alice, &alice_pk),
            &alice_pk
        ));
    }
}

#[cfg(test)]
mod dh_record_tests {
    use super::verified_dh_key;
    use ed25519_dalek::{Signer, SigningKey};

    #[test]
    fn only_a_record_its_owner_signed_is_used() {
        let owner = SigningKey::from_bytes(&[3u8; 32]);
        let hub = SigningKey::from_bytes(&[4u8; 32]);
        let pubkey = hex::encode(owner.verifying_key().as_bytes());
        let dh = "ab".repeat(32);
        let signed = crate::identity::DhKeyRecord::signing_bytes(&pubkey, &dh);
        let record = |key: &SigningKey, dh: &str| {
            serde_json::json!({
                "dh_pubkey_hex": dh,
                "signature_hex": hex::encode(key.sign(&signed).to_bytes()),
            })
        };

        assert_eq!(
            verified_dh_key(&record(&owner, &dh), &pubkey),
            Some(dh.clone())
        );
        assert_eq!(verified_dh_key(&record(&hub, &dh), &pubkey), None);
        assert_eq!(
            verified_dh_key(&record(&owner, &"cd".repeat(32)), &pubkey),
            None
        );
    }
}

#[cfg(test)]
mod dh_pin_tests {
    use super::pin_changed;
    use std::collections::HashMap;

    #[test]
    fn first_key_is_pinned_and_a_different_one_is_a_change() {
        let mut pins = HashMap::new();
        assert!(!pin_changed(&mut pins, "alice", "k1"));
        assert_eq!(pins.get("alice").map(String::as_str), Some("k1"));
        assert!(!pin_changed(&mut pins, "alice", "k1"));
        assert!(pin_changed(&mut pins, "alice", "k2"));
        assert_eq!(
            pins.get("alice").map(String::as_str),
            Some("k1"),
            "a change never overwrites the pin"
        );
    }
}

#[cfg(test)]
mod dm_crypto_vector_tests {
    use super::*;
    use crate::wire_vectors::{n, out, s, vector};
    use aes_gcm::aead::{Aead, KeyInit};
    use aes_gcm::{Aes256Gcm, Key, Nonce};
    use x25519_dalek::{PublicKey, StaticSecret};

    // dh_keypair, not e2e_dh_secret: the latter reads this machine's pairing state.
    fn dh(seed_hex: &str) -> (StaticSecret, PublicKey) {
        crate::identity::Identity::from_secret_key_hex(seed_hex)
            .unwrap()
            .dh_keypair()
    }

    fn b32(h: &str) -> [u8; 32] {
        hex::decode(h).unwrap().try_into().unwrap()
    }

    fn pubkey(sec: &StaticSecret) -> PublicKey {
        PublicKey::from(sec)
    }

    fn seal(key: &[u8; 32], nonce: &[u8; 12], pt: &str) -> String {
        let c = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(key));
        hex::encode(c.encrypt(Nonce::from_slice(nonce), pt.as_bytes()).unwrap())
    }

    #[test]
    fn dm_key_v1_matches_the_shared_vector() {
        let v = vector("dm_key_v1");
        let (a_sec, a_pub) = dh(&s(v, "alice_seed"));
        let (b_sec, b_pub) = dh(&s(v, "bob_seed"));
        let conv = s(v, "conversation_id");
        let key = dm_key_v1(&a_sec, &b_pub, &conv).unwrap();
        assert_eq!(key, dm_key_v1(&b_sec, &a_pub, &conv).unwrap());
        assert_eq!(hex::encode(key), out(v, "key"));
        let nonce: [u8; 12] = hex::decode(s(v, "nonce")).unwrap().try_into().unwrap();
        assert_eq!(seal(&key, &nonce, &s(v, "plaintext")), out(v, "ciphertext"));
    }

    #[test]
    fn dr_session_matches_the_shared_vector() {
        let v = vector("dr_session");
        let (a_sec, a_pub) = dh(&s(v, "alice_seed"));
        let (b_sec, b_pub) = dh(&s(v, "bob_seed"));
        let conv = s(v, "conversation_id");
        let a_eph = StaticSecret::from(b32(&s(v, "alice_eph_secret")));
        let b_eph = StaticSecret::from(b32(&s(v, "bob_eph_secret")));
        let (a_eph_pub, b_eph_pub) = (pubkey(&a_eph), pubkey(&b_eph));

        let rk0 = dr_root_key(&conv, &a_sec, &b_pub).unwrap();
        assert_eq!(rk0, dr_root_key(&conv, &b_sec, &a_pub).unwrap());
        assert_eq!(hex::encode(rk0), out(v, "rk0"));

        // The initiator step, with the vector's ratchet key in place of a random one.
        let (rk, cks) = kdf_rk(&rk0, a_eph.diffie_hellman(&b_pub).as_bytes());
        assert_eq!(hex::encode(a_eph_pub.as_bytes()), out(v, "alice_eph_pub"));
        assert_eq!(hex::encode(rk), out(v, "alice_rk"));
        assert_eq!(hex::encode(cks), out(v, "alice_cks"));

        let (mk, next) = kdf_ck(&cks);
        assert_eq!(hex::encode(mk), out(v, "message_key"));
        assert_eq!(hex::encode(derive_nonce_dr(&mk)), out(v, "nonce"));
        assert_eq!(hex::encode(next), out(v, "next_cks"));
        assert_eq!(
            seal(&mk, &derive_nonce_dr(&mk), &s(v, "plaintext")),
            out(v, "ciphertext")
        );

        // responder_init_session picks its own random ratchet key, so only the
        // receiving chain is pinned through it.
        let session = responder_init_session(
            &conv,
            &b_sec,
            &hex::encode(a_pub.as_bytes()),
            &hex::encode(a_eph_pub.as_bytes()),
        )
        .unwrap();
        assert_eq!(session.ckr.as_deref(), Some(out(v, "bob_ckr").as_str()));
        // Its sending chain, with the vector's ratchet key.
        let (rk1, _) = kdf_rk(&rk0, b_sec.diffie_hellman(&a_eph_pub).as_bytes());
        let (bob_rk, bob_cks) = kdf_rk(&rk1, b_eph.diffie_hellman(&a_eph_pub).as_bytes());
        assert_eq!(hex::encode(bob_rk), out(v, "bob_rk"));
        assert_eq!(hex::encode(bob_cks), out(v, "bob_cks"));
        assert_eq!(hex::encode(b_eph_pub.as_bytes()), out(v, "bob_eph_pub"));

        let (reply_mk, _) = kdf_ck(&bob_cks);
        assert_eq!(hex::encode(reply_mk), out(v, "reply_message_key"));
        assert_eq!(
            seal(
                &reply_mk,
                &derive_nonce_dr(&reply_mk),
                &s(v, "reply_plaintext")
            ),
            out(v, "reply_ciphertext")
        );

        let (step_rk, step_ckr) = kdf_rk(&rk, a_eph.diffie_hellman(&b_eph_pub).as_bytes());
        assert_eq!(hex::encode(step_rk), out(v, "reply_step_rk"));
        assert_eq!(hex::encode(step_ckr), out(v, "reply_step_ckr"));
    }

    #[test]
    fn group_ratchet_matches_the_shared_vector() {
        let v = vector("group_ratchet");
        let ck = b32(&s(v, "chain_key"));
        let it = n(v, "iteration") as u32;
        assert_eq!(hex::encode(group_msg_key(&ck, it)), out(v, "message_key"));
        assert_eq!(
            hex::encode(group_next_chain_key(&ck, it)),
            out(v, "next_chain_key")
        );
        let mut nonce = [0u8; 12];
        nonce[8..].copy_from_slice(&it.to_be_bytes());
        assert_eq!(hex::encode(nonce), out(v, "nonce"));
        assert_eq!(
            seal(&group_msg_key(&ck, it), &nonce, &s(v, "plaintext")),
            out(v, "ciphertext")
        );
    }

    #[test]
    fn group_key_wrap_matches_the_shared_vector() {
        let v = vector("group_key_wrap");
        let (a_sec, _) = dh(&s(v, "sender_seed"));
        let (_, b_pub) = dh(&s(v, "recipient_seed"));
        let nonce: [u8; 12] = hex::decode(s(v, "nonce")).unwrap().try_into().unwrap();
        let (wrapped, nonce_hex) = wrap_chain_key_with_nonce(
            &a_sec,
            &b_pub,
            &s(v, "conversation_id"),
            &b32(&s(v, "chain_key")),
            n(v, "iteration") as u32,
            nonce,
        )
        .unwrap();
        assert_eq!(wrapped, out(v, "ciphertext"));
        assert_eq!(nonce_hex, s(v, "nonce"));
    }
}
