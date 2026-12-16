use crate::auth_creds::HubIdentity;
use crate::http::SendRetrying;
use crate::state::{active_session, AppState};
use crate::types::{AttachmentInfo, ConversationInfo, DmMessageInfo, FriendInfo};
use std::collections::HashMap;
use tauri::State;
use wavvon_sdk::dm::{MessagesPage, Via};
use wavvon_sdk::{AuthSession, DmMessage, DmPlaintext, Dms, DmsOptions, Error, StateStore};

// The hub the DM commands speak to, the way it knows us.
struct DmHub {
    hub_id: String,
    hub_url: String,
    token: String,
    canonical: String,
}

fn active_dm_hub(state: &AppState) -> Result<DmHub, String> {
    let active_id = state
        .active_hub
        .lock()
        .unwrap()
        .clone()
        .ok_or("No active hub")?;
    let hubs = state.hubs.lock().unwrap();
    let s = hubs.get(&active_id).ok_or("Active hub not connected")?;
    Ok(DmHub {
        hub_id: s.hub_id.clone(),
        hub_url: s.hub_url.clone(),
        token: s.token.clone(),
        canonical: s.canonical_pubkey.clone(),
    })
}

fn dm_hub_for_url(state: &AppState, hub_url: &str) -> Result<DmHub, String> {
    let wanted = hub_url.trim_end_matches('/');
    let hubs = state.hubs.lock().unwrap();
    hubs.values()
        .find(|s| s.hub_url.trim_end_matches('/') == wanted)
        .map(|s| DmHub {
            hub_id: s.hub_id.clone(),
            hub_url: s.hub_url.clone(),
            token: s.token.clone(),
            canonical: s.canonical_pubkey.clone(),
        })
        .ok_or_else(|| format!("No active session for hub: {hub_url}"))
}

async fn sdk_client(
    http: &reqwest::Client,
    hub: &DmHub,
    store: std::sync::Arc<dyn StateStore>,
) -> Result<wavvon_sdk::Client, String> {
    let creds = crate::auth_creds::load_active_credentials()?;
    creds
        .adopt_session(
            &hub.hub_url,
            http,
            AuthSession {
                token: hub.token.clone(),
                scope: "member".to_string(),
                canonical_pubkey: hub.canonical.clone(),
            },
            Some(hub.hub_id.as_str())
                .filter(|id| !id.is_empty() && !id.starts_with("alliance-visit:")),
            Some(store),
            |_| {},
        )
        .await
}

/// The active hub's DMs over the account's store.
async fn active_dms(state: &AppState) -> Result<(Dms, wavvon_sdk::Client, String), String> {
    let hub = active_dm_hub(state)?;
    let store = crate::dm_store::active()?;
    let client = sdk_client(&state.http_client, &hub, store.clone()).await?;
    let dms = Dms::new(
        &client,
        DmsOptions {
            store: Some(store),
            canonical_pubkey: Some(hub.canonical.clone()),
            key_client: None,
        },
    );
    Ok((dms, client, hub.canonical))
}

/// The error text the frontend matches on: a changed peer key is its own
/// answer, everything else is the SDK's message.
fn dm_err(e: Error) -> String {
    match e {
        Error::DhKeyChanged { .. } => "dh_key_changed".to_string(),
        other => other.to_string(),
    }
}

/// The key that signs a DH record: whichever one the hub seated us as. A
/// self-certified identity is seated as its master, so the record is signed
/// by that, not by the device key.
fn dh_signer(me: &HubIdentity) -> Result<wavvon_sdk::Identity, String> {
    let seed: [u8; 32] = match me {
        HubIdentity::Device(id) => hex::decode(id.secret_key_hex().as_str())
            .map_err(|e| format!("decode secret: {e}"))?
            .try_into()
            .map_err(|_| "secret must be 32 bytes".to_string())?,
        HubIdentity::Master(m) => *m.secret_seed(),
        HubIdentity::Paired { .. } => return Err("a paired device cannot sign a DH record".into()),
    };
    Ok(wavvon_sdk::Identity::from_seed(seed))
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
        .send_retrying()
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
        .send_retrying()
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

fn conversation_info(c: wavvon_sdk::dm::Conversation) -> ConversationInfo {
    ConversationInfo {
        id: c.id,
        conv_type: c.conv_type,
        members: c.members,
        created_at: c.created_at.unwrap_or_default(),
    }
}

#[tauri::command]
pub(crate) async fn list_conversations(
    state: State<'_, AppState>,
) -> Result<Vec<ConversationInfo>, String> {
    let (dms, _, _) = active_dms(&state).await?;
    Ok(dms
        .conversations()
        .await
        .map_err(dm_err)?
        .into_iter()
        .map(conversation_info)
        .collect())
}

#[tauri::command]
pub(crate) async fn create_conversation(
    members: Vec<String>,
    member_hubs: Option<HashMap<String, String>>,
    member_masters: Option<HashMap<String, String>>,
    state: State<'_, AppState>,
) -> Result<ConversationInfo, String> {
    let [member] = members.as_slice() else {
        return Err("a direct message has exactly one other member".to_string());
    };
    let (dms, _, _) = active_dms(&state).await?;
    let hub_url = member_hubs.and_then(|mut hubs| hubs.remove(member));
    let created = match hub_url {
        Some(hub_url) => {
            let master_pubkey = member_masters.and_then(|mut m| m.remove(member));
            dms.create_conversation_via(
                member,
                &Via {
                    hub_url,
                    master_pubkey,
                },
            )
            .await
        }
        None => dms.create_conversation(member).await,
    };
    created.map(conversation_info).map_err(dm_err)
}

const UNREADABLE: &str = "[decryption failed]";

fn plain_key(message_id: &str) -> String {
    format!("plain/{message_id}")
}

/// A ratchet key opens one message once, so what was read has to be kept to
/// be read again after a restart. Own sends are kept by the SDK (`own/<id>`).
fn remember_received(store: &dyn StateStore, message_id: &str, plain: &DmPlaintext) {
    if let Ok(bytes) = serde_json::to_vec(plain) {
        let _ = store.put(&plain_key(message_id), &bytes);
    }
}

fn recall_received(store: &dyn StateStore, message_id: &str) -> Option<DmPlaintext> {
    let bytes = store.get(&plain_key(message_id)).ok()??;
    serde_json::from_slice(&bytes).ok()
}

fn attachment_infos(values: &[serde_json::Value]) -> Vec<AttachmentInfo> {
    values
        .iter()
        .filter_map(|v| serde_json::from_value(v.clone()).ok())
        .collect()
}

fn attachment_values(attachments: &[AttachmentInfo]) -> Vec<serde_json::Value> {
    attachments
        .iter()
        .filter_map(|a| serde_json::to_value(a).ok())
        .collect()
}

fn shown(store: &dyn StateStore, m: &DmMessage, me: &str) -> (String, Vec<AttachmentInfo>) {
    let received = m.encrypted && m.sender != me;
    match &m.content {
        Ok(plain) => {
            if received {
                remember_received(store, &m.id, plain);
            }
            (plain.content.clone(), attachment_infos(&plain.attachments))
        }
        Err(_) => match received.then(|| recall_received(store, &m.id)).flatten() {
            Some(plain) => (plain.content, attachment_infos(&plain.attachments)),
            None => (UNREADABLE.to_string(), Vec::new()),
        },
    }
}

#[tauri::command]
pub(crate) async fn get_dm_messages(
    conversation_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<DmMessageInfo>, String> {
    let (dms, _, me) = active_dms(&state).await?;
    let store = crate::dm_store::active()?;
    let messages = dms
        .messages(&conversation_id, &MessagesPage::default())
        .await
        .map_err(dm_err)?;
    Ok(messages
        .into_iter()
        .map(|m| {
            let (content, attachments) = shown(store.as_ref(), &m, &me);
            DmMessageInfo {
                id: m.id,
                conversation_id: m.conversation_id,
                sender: m.sender,
                sender_name: m.sender_name,
                content,
                created_at: m.created_at,
                attachments,
                is_encrypted: m.encrypted,
                delivery_failed: m.delivery_failed,
            }
        })
        .collect())
}

/// Whether the hub takes `plaintext_signer_cert`. A failed lookup answers no:
/// the message then goes unsigned, which is what it did before the cert.
pub(crate) async fn hub_capabilities(client: &reqwest::Client, hub_url: &str) -> Vec<String> {
    let info: Option<serde_json::Value> =
        match client.get(format!("{hub_url}/info")).send_retrying().await {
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

/// Sends a DM. With `plaintext` it is encrypted (double ratchet, to the
/// peer's published key) and never leaves in the clear: a missing or changed
/// key is a refusal. Without it, `content` goes as the explicit signed
/// plaintext DM, which the frontend only asks for after the user confirmed.
/// `attachments` ride inside the ciphertext in the first case.
#[tauri::command]
pub(crate) async fn send_dm(
    conversation_id: String,
    content: Option<String>,
    attachments: Option<Vec<AttachmentInfo>>,
    plaintext: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let (dms, _, _) = active_dms(&state).await?;
    let attachments = attachment_values(&attachments.unwrap_or_default());
    let plaintext_given = plaintext.is_some();
    let sent = match plaintext {
        Some(text) => {
            dms.send(
                &conversation_id,
                &DmPlaintext {
                    content: text,
                    attachments,
                },
            )
            .await
        }
        None => {
            dms.send_plaintext_with(&conversation_id, &content.unwrap_or_default(), &attachments)
                .await
        }
    }
    .map_err(dm_err)?;
    if plaintext_given && !sent.stashed {
        eprintln!(
            "DM {} sent, but its readable copy could not be stored",
            sent.id
        );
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
// DH keys
// ---------------------------------------------------------------------------

#[tauri::command]
pub(crate) async fn publish_dh_key(state: State<'_, AppState>) -> Result<(), String> {
    // Per hub, not once for all of them: the hub verifies the record against
    // the pubkey in the URL and that must be the identity *it* seated us as,
    // which is not the same on every hub (see HubSession::canonical_pubkey).
    // Published under the wrong one the row fails its foreign key and nobody
    // can encrypt to this device at all.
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
    http: &reqwest::Client,
    hub_url: &str,
    token: &str,
    canonical: &str,
) -> Result<(), String> {
    let me = crate::auth_creds::hub_identity(Some(canonical))?;
    // A paired device holds a subkey, and a DH record carries no cert to
    // chain it — only the device that holds the canonical seed can sign
    // one. The enrolling device already published it. (Web skips for the
    // same reason: canPublishDhKey in platform/commands/dms.ts.)
    if matches!(me, HubIdentity::Paired { .. }) || me.pubkey() != canonical {
        return Ok(());
    }
    let hub = DmHub {
        hub_id: String::new(),
        hub_url: hub_url.to_string(),
        token: token.to_string(),
        canonical: canonical.to_string(),
    };
    let client = sdk_client(http, &hub, crate::dm_store::active()?).await?;
    let signer = dh_signer(&me)?;
    // The SDK takes the signer as a bare `&dyn DhSigner`, which is not `Sync`,
    // so the call cannot sit in a command future that has to be `Send`: it
    // runs to completion on a blocking thread instead.
    tokio::task::spawn_blocking(move || {
        tokio::runtime::Handle::current().block_on(client.publish_dh_key_as(&signer))
    })
    .await
    .map_err(|e| format!("DH key publish: {e}"))?
    .map(|_| ())
    .map_err(|e| format!("DH key publish: {e}"))
}

/// Fetch a user's published static DH key from a hub. Returns None on any
/// failure (unpublished key, network error) — callers treat that as
/// "cannot wrap a voice key for them", which is the right reading there and
/// nowhere near a DM.
pub(crate) async fn fetch_dh_key_http(
    client: &reqwest::Client,
    hub_url: &str,
    token: &str,
    pubkey: &str,
) -> Option<String> {
    let url = format!("{hub_url}/identity/{pubkey}/dh-key");
    let resp = client
        .get(&url)
        .bearer_auth(token)
        .send_retrying()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let v: serde_json::Value = resp.json().await.ok()?;
    let dh = verified_dh_key(&v, pubkey)?;
    check_dh_pin(pubkey, &dh).ok()?;
    Some(dh)
}

/// One read-modify-write of a pin at a time.
static DH_PINS_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// Trust on first use for a peer's DH key, in the store the SDK pins in
/// (`dh-pin/<pubkey>`). The key is derived from the peer's identity seed, so
/// for one pubkey it never changes legitimately: a different, validly signed
/// key means that identity key signed something new. `Err("dh_key_changed")`
/// when `dh` is not the key pinned: nothing may be encrypted to it, or a
/// message from it trusted, until the user accepts it (`accept_dh_key`).
fn pin_check(store: &dyn StateStore, pubkey: &str, dh: &str) -> Result<(), String> {
    let _guard = DH_PINS_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let key = format!("dh-pin/{pubkey}");
    match store.get(&key).map_err(|e| e.to_string())? {
        None => store.put(&key, dh.as_bytes()).map_err(|e| e.to_string()),
        Some(pinned) if pinned == dh.as_bytes() => Ok(()),
        Some(_) => Err("dh_key_changed".to_string()),
    }
}

pub(crate) fn check_dh_pin(pubkey: &str, dh: &str) -> Result<(), String> {
    pin_check(crate::dm_store::active()?.as_ref(), pubkey, dh)
}

/// The user checked with the peer and accepts the key the hub now holds.
#[tauri::command]
pub(crate) async fn accept_dh_key(
    pubkey: String,
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = dm_hub_for_url(&state, &hub_url)?;
    let client = sdk_client(&state.http_client, &hub, crate::dm_store::active()?).await?;
    match client.accept_dh_key(&pubkey).await {
        Ok(()) | Err(Error::RecipientHasNoKey { .. }) => Ok(()),
        Err(e) => Err(dm_err(e)),
    }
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
/// one first seen for this peer, `None` when the hub holds none. A failed
/// lookup is an error, never "no key".
#[tauri::command]
pub(crate) async fn fetch_dh_key(
    pubkey: String,
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    let hub = dm_hub_for_url(&state, &hub_url)?;
    let client = sdk_client(&state.http_client, &hub, crate::dm_store::active()?).await?;
    match client.peer_dh_key(&pubkey).await {
        Ok(key) => Ok(Some(hex::encode(key))),
        Err(Error::RecipientHasNoKey { .. }) => Ok(None),
        Err(e) => Err(dm_err(e)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use wavvon_sdk::MemoryStore;

    #[test]
    fn first_key_is_pinned_and_a_different_one_is_a_change() {
        let store = MemoryStore::default();
        assert!(pin_check(&store, "alice", "k1").is_ok());
        assert!(pin_check(&store, "alice", "k1").is_ok());
        assert_eq!(
            pin_check(&store, "alice", "k2"),
            Err("dh_key_changed".to_string())
        );
        assert_eq!(
            store.get("dh-pin/alice").unwrap().unwrap(),
            b"k1",
            "a change never overwrites the pin"
        );
    }

    #[test]
    fn a_received_message_reads_again_from_the_store() {
        let store = MemoryStore::default();
        let plain = DmPlaintext::text("hello");
        assert!(recall_received(&store, "m1").is_none());
        remember_received(&store, "m1", &plain);
        assert_eq!(recall_received(&store, "m1"), Some(plain));
    }

    fn message(
        sender: &str,
        encrypted: bool,
        content: wavvon_sdk::Result<DmPlaintext>,
    ) -> DmMessage {
        DmMessage {
            id: "m1".into(),
            conversation_id: "c".into(),
            sender: sender.into(),
            sender_name: None,
            created_at: 0,
            encrypted,
            content,
            delivery_failed: false,
        }
    }

    #[test]
    fn a_received_message_survives_the_ratchet_refusing_it_the_second_time() {
        let store = MemoryStore::default();
        let first = message("peer", true, Ok(DmPlaintext::text("secret")));
        assert_eq!(shown(&store, &first, "me").0, "secret");
        // After a restart the SDK's own cache is empty and the spent key fails.
        let again = message(
            "peer",
            true,
            Err(Error::Dm(wavvon_sdk::DmError::DecryptionFailed)),
        );
        assert_eq!(shown(&store, &again, "me").0, "secret");
        let unknown = DmMessage {
            id: "other".into(),
            ..message(
                "peer",
                true,
                Err(Error::Dm(wavvon_sdk::DmError::DecryptionFailed)),
            )
        };
        assert_eq!(shown(&store, &unknown, "me").0, UNREADABLE);
    }

    #[test]
    fn nothing_but_a_received_message_is_kept_or_recalled() {
        let store = MemoryStore::default();
        shown(
            &store,
            &message("me", true, Ok(DmPlaintext::text("mine"))),
            "me",
        );
        shown(
            &store,
            &message("peer", false, Ok(DmPlaintext::text("clear"))),
            "me",
        );
        assert!(recall_received(&store, "m1").is_none());
    }

    #[test]
    fn attachments_cross_between_the_shell_and_the_sdk_shapes() {
        let a = AttachmentInfo {
            name: "n".into(),
            mime: "text/plain".into(),
            data_b64: "AA==".into(),
        };
        let values = attachment_values(std::slice::from_ref(&a));
        let back = attachment_infos(&values);
        assert_eq!(
            (back[0].name.as_str(), back[0].data_b64.as_str()),
            ("n", "AA==")
        );
    }

    #[test]
    fn only_a_record_its_owner_signed_is_used() {
        use ed25519_dalek::{Signer, SigningKey};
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
