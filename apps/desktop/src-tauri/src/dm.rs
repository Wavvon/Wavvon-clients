//! Direct messages and friends on the identity's home hub
//! (multi-device-dms.md, home-hub.md "DM delivery"): every linked device reads
//! and writes every conversation. The SDK seals one body per message and wraps
//! its key for every device of both sides; this maps its answers to the shapes
//! and refusal codes the frontend translates.
//!
//! There is no fallback hub. An identity with no home hub has no DMs and no
//! friends: the frontend shows them disabled with the reason
//! (identity-control-ux.md §1).

use crate::hub_api::HubApi;
use crate::identity_layer::{
    home_hub_client, home_hub_client_and_url, home_hubs_on, read_own_home_hubs, NOT_ON_HOME_HUB,
    NO_HOME_HUB,
};
use crate::state::{active_api, AppState};
use crate::types::{AttachmentInfo, ConversationInfo, DmMessageInfo};
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use tauri::State;
use wavvon_sdk::dm::{MessagesPage, Via};
use wavvon_sdk::{Client, DmError, DmMessage, DmPlaintext, Dms, DmsOptions, Error};

/// The DMs of the active identity on `client`, which must be a home hub.
pub(crate) fn dms_on(client: &Client) -> Dms {
    Dms::new(
        client,
        DmsOptions {
            canonical_pubkey: crate::accounts::active_identity_id().ok(),
        },
    )
}

async fn home_dms(state: &AppState) -> Result<(Dms, String), String> {
    let client = home_hub_client(state).await?;
    let me = crate::accounts::active_identity_id()?;
    Ok((dms_on(&client), me))
}

/// The refusal codes the frontend translates; anything else is the SDK's text.
fn dm_err(e: Error) -> String {
    match e {
        Error::RecipientHasNoDevices { .. } => "dm:recipient_has_no_devices".into(),
        Error::IdentityConflict { .. } | Error::Dm(DmError::IdentityConflict) => {
            "dm:identity_conflict".into()
        }
        Error::Dm(DmError::NoPeer) => "dm:no_peer".into(),
        Error::Dm(DmError::PeerChanged) => "dm:peer_changed".into(),
        Error::NoHomeHub => NO_HOME_HUB.into(),
        other => crate::hub_api::sdk_error_text(&other),
    }
}

// ---------------------------------------------------------------------------
// Friends
// ---------------------------------------------------------------------------

/// The hub the friend list lives on: the first home hub this client has a
/// session with. Friends are personal-axis state, so a friend added once is
/// found again from any hub (Wavvon-clients#279).
async fn friends_api(state: &AppState) -> Result<HubApi, String> {
    let hubs = read_own_home_hubs(state, false).await?;
    if hubs.is_empty() {
        return Err(NO_HOME_HUB.into());
    }
    hubs.iter()
        .find_map(|url| crate::state::api_for(state, url).ok())
        .ok_or_else(|| NOT_ON_HOME_HUB.to_string())
}

#[tauri::command]
pub(crate) async fn list_friends(state: State<'_, AppState>) -> Result<Vec<Value>, String> {
    let hub = friends_api(&state).await?;
    hub.op_ok(|api| async move { api.list_friends().send().await })
        .await?
        .json()
        .map_err(|e| format!("Invalid: {e}"))
}

#[tauri::command]
pub(crate) async fn list_pending_friends(state: State<'_, AppState>) -> Result<Vec<Value>, String> {
    let hub = friends_api(&state).await?;
    hub.op_ok(|api| async move { api.list_pending_friends().send().await })
        .await?
        .json()
        .map_err(|e| format!("Invalid: {e}"))
}

#[tauri::command]
pub(crate) async fn send_friend_request(
    target_public_key: String,
    friend_hub_url: Option<String>,
    display_name: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = friends_api(&state).await?;
    // Without an address typed in, the hub on screen is where the person was
    // met; only a home hub with `friends.federated` takes it as that, an
    // older one records the request accepted on this side alone
    // (Wavvon-server#733).
    let hub_url = match friend_hub_url {
        Some(url) => Some(url),
        None => {
            let federates = crate::http::info(hub.hub_url(), 1, crate::http::ATTEMPT_TIMEOUT)
                .await
                .ok()
                .and_then(|info| info["capabilities"].as_array().cloned())
                .is_some_and(|caps| caps.iter().any(|c| c == "friends.federated"));
            if federates {
                crate::state::active_api(&state)
                    .ok()
                    .map(|a| a.hub_url().to_string())
            } else {
                None
            }
        }
    };
    let body = wavvon_sdk::generated::types::CreateFriendBody {
        target_public_key,
        hub_url,
        display_name,
    };
    hub.op_ok(|api| {
        let body = body.clone();
        async move { api.create_friend().body(body).send().await }
    })
    .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn accept_friend(
    from_public_key: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = friends_api(&state).await?;
    hub.op_ok(|api| {
        let pubkey = from_public_key.clone();
        async move { api.accept_friend().pubkey(pubkey).send().await }
    })
    .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn remove_friend(
    target_public_key: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = friends_api(&state).await?;
    hub.op_ok(|api| {
        let pubkey = target_public_key.clone();
        async move { api.delete_friend().pubkey(pubkey).send().await }
    })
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
        member_names: c.member_names,
        created_at: c.created_at.unwrap_or_default(),
        last_activity_at: c.last_activity_at,
    }
}

#[tauri::command]
pub(crate) async fn list_conversations(
    state: State<'_, AppState>,
) -> Result<Vec<ConversationInfo>, String> {
    let (dms, _) = home_dms(&state).await?;
    Ok(dms
        .conversations()
        .await
        .map_err(dm_err)?
        .into_iter()
        .map(conversation_info)
        .collect())
}

/// `member_hubs` is for a person found through an alliance: a stranger to
/// our hub, so the conversation needs their hub's URL to deliver to.
#[tauri::command]
pub(crate) async fn create_conversation(
    members: Vec<String>,
    member_hubs: Option<HashMap<String, String>>,
    state: State<'_, AppState>,
) -> Result<ConversationInfo, String> {
    let [member] = members.as_slice() else {
        return Err("dm:no_peer".to_string());
    };
    let home = home_hub_client_and_url(&state).await?;
    let met_at = member_hubs.and_then(|mut hubs| hubs.remove(member));
    create_on(&home, member, met_at)
        .await
        .map(conversation_info)
        .map_err(dm_err)
}

/// `met_at` is the hub where the person was met. When that is the home hub
/// itself they are local there, with no other address.
async fn create_on(
    (home, url): &(Client, String),
    member: &str,
    met_at: Option<String>,
) -> Result<wavvon_sdk::dm::Conversation, Error> {
    let own = url.trim_end_matches('/');
    let dms = dms_on(home);
    match met_at.filter(|met| met.trim_end_matches('/') != own) {
        Some(hub_url) => dms.create_conversation_via(member, &Via { hub_url }).await,
        None => dms.create_conversation(member).await,
    }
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

/// Which i18n key explains an encrypted message this device could not read.
/// One with no slot for this device was sent before it was linked: only the
/// history handed over at linking brings those, and that is not breakage.
/// One's own messages sent before a recovery are the same case: the device is
/// gone and the recovery voided its certificate.
fn unreadable_key(e: &Error, own: bool) -> &'static str {
    match e {
        Error::Dm(DmError::UnknownDevice | DmError::NotSignedBySender) if own => {
            "dm.not_for_this_device"
        }
        Error::Dm(DmError::NotForThisDevice) => "dm.not_for_this_device",
        Error::Dm(DmError::DeviceBlocked) => "dm.device_blocked",
        Error::Dm(DmError::IdentityConflict) | Error::IdentityConflict { .. } => {
            "dm.identity_conflict.unreadable"
        }
        _ => "dm.decryption_failed",
    }
}

/// The failures worth reading again and telling the sender about: another
/// copy, or the message sent again, may open. Not a message held back until
/// the user accepts a key.
fn open_failed(e: &Error) -> bool {
    matches!(
        e,
        Error::Dm(
            DmError::NotSignedBySender
                | DmError::DecryptionFailed
                | DmError::NoSession
                | DmError::TooManySkipped
                | DmError::Malformed(_)
                | DmError::UnknownDevice
        )
    )
}

fn message_info(m: DmMessage, me: &str) -> DmMessageInfo {
    let own = m.sender == me;
    let (plain, unreadable, open_failed) = match m.content {
        Ok(plain) => (plain, None, false),
        Err(e) => (
            DmPlaintext::default(),
            Some(unreadable_key(&e, own).to_string()),
            open_failed(&e),
        ),
    };
    DmMessageInfo {
        id: m.id,
        conversation_id: m.conversation_id,
        sender: m.sender,
        sender_name: m.sender_name,
        content: plain.content,
        unreadable,
        created_at: m.created_at,
        attachments: attachment_infos(&plain.attachments),
        is_encrypted: m.encrypted,
        delivery_failed: m.delivery_failed,
        guardian: plain.guardian,
        poll: plain.poll,
        event: plain.event,
        sticker: plain.sticker,
        unopened: plain.unreadable,
        open_failed,
    }
}

/// `fresh_devices_of`: the sender whose device list is asked anew first. What
/// still does not open is then read from the other home hubs.
#[tauri::command]
pub(crate) async fn get_dm_messages(
    conversation_id: String,
    before: Option<String>,
    limit: Option<u32>,
    fresh_devices_of: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<DmMessageInfo>, String> {
    let (home, url) = home_hub_client_and_url(&state).await?;
    let dms = dms_on(&home);
    if let Some(sender) = &fresh_devices_of {
        dms.devices().invalidate(sender);
    }
    let page = MessagesPage {
        limit: Some(limit.unwrap_or(50)),
        cursor: before,
    };
    let mut messages = dms
        .messages(&conversation_id, &page)
        .await
        .map_err(dm_err)?;
    if let Some(sender) = &fresh_devices_of {
        read_other_copies(&state, &url, &conversation_id, sender, &page, &mut messages).await;
    }
    let me = crate::accounts::active_identity_id()?;
    Ok(messages.into_iter().map(|m| message_info(m, &me)).collect())
}

/// Each home hub holds its own copy of a message. Only an encrypted one is
/// taken: its signature ties it to the sender and the message id.
async fn read_other_copies(
    state: &AppState,
    read_from: &str,
    conversation_id: &str,
    sender: &str,
    page: &MessagesPage,
    messages: &mut [DmMessage],
) {
    let failed = |m: &DmMessage| m.content.as_ref().is_err_and(open_failed);
    if !messages.iter().any(failed) {
        return;
    }
    for (client, url) in home_hubs_on(state).await.unwrap_or_default() {
        if url == read_from {
            continue;
        }
        let dms = dms_on(&client);
        dms.devices().invalidate(sender);
        // One that does not answer, or never got the conversation: the next one.
        let Ok(copies) = dms.messages(conversation_id, page).await else {
            continue;
        };
        for copy in copies
            .into_iter()
            .filter(|c| c.encrypted && c.content.is_ok())
        {
            if let Some(m) = messages
                .iter_mut()
                .find(|m| m.id == copy.id && m.sender == copy.sender && failed(m))
            {
                *m = copy;
            }
        }
        if !messages.iter().any(failed) {
            return;
        }
    }
}

/// Sends a DM, encrypted to every device of both sides. Only when the peer
/// has no device at all, and only with `allow_plaintext` (the user confirmed
/// after a first `dm:recipient_has_no_devices`), does it go as the signed
/// plaintext DM. A lookup that merely failed never takes the clear path.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) async fn send_dm(
    id: String,
    conversation_id: String,
    members: Option<Vec<String>>,
    member_hubs: Option<HashMap<String, String>>,
    content: String,
    attachments: Option<Vec<AttachmentInfo>>,
    allow_plaintext: Option<bool>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let (dms, me) = home_dms(&state).await?;
    let attachments = attachment_values(&attachments.unwrap_or_default());
    let plain = DmPlaintext {
        content: content.clone(),
        attachments: attachments.clone(),
        ..Default::default()
    };
    let mut conversation_id = conversation_id;
    let mut sent = dms.send_with_id(&conversation_id, &id, &plain).await;
    // The home hub on duty never saw this conversation (it was made on
    // another home hub, now down): make it here, under the same id the hub
    // derives from the pair, and send once more (Wavvon-server#695).
    if let Err(Error::Status { status: 404, .. }) = &sent {
        if let Some(peer) = members.iter().flatten().find(|m| **m != me) {
            // Where the peer is reached, when they are on another hub: made
            // without it, the conversation could neither find their keys nor
            // deliver to them.
            let met_at = member_hubs.as_ref().and_then(|h| h.get(peer)).cloned();
            let home = home_hub_client_and_url(&state).await?;
            let made = create_on(&home, peer, met_at).await;
            conversation_id = made.map_err(dm_err)?.id;
            sent = dms.send_with_id(&conversation_id, &id, &plain).await;
        }
    }
    match sent {
        Ok(_) => Ok(()),
        Err(Error::RecipientHasNoDevices { .. }) if allow_plaintext == Some(true) => dms
            .send_plaintext_with_id(&conversation_id, &id, &content, &attachments)
            .await
            .map(|_| ())
            .map_err(dm_err),
        Err(Error::RecipientHasNoDevices { .. }) => {
            let peer = members.iter().flatten().find(|m| **m != me);
            let met_at = peer.and_then(|p| member_hubs.as_ref()?.get(p)).cloned();
            Err(match peer {
                Some(p) if has_no_home_hub(&state, p, met_at).await => NO_PEER_HOME_HUB,
                _ => "dm:recipient_has_no_devices",
            }
            .into())
        }
        Err(e) => Err(dm_err(e)),
    }
}

/// The other person has no device to encrypt to because they have chosen no
/// home hub: they receive no direct messages.
const NO_PEER_HOME_HUB: &str = "dm:recipient_has_no_home_hub";

/// Whether the hub where `peer` was met holds no home hub for them.
async fn has_no_home_hub(state: &AppState, peer: &str, met_at: Option<String>) -> bool {
    let hub = match met_at {
        Some(hub) => hub,
        None => match home_hub_client_and_url(state).await {
            Ok((_, url)) => url,
            Err(_) => return false,
        },
    };
    let opts = crate::identity_layer::call_opts(state);
    match wavvon_sdk::home_hub::get_home_hub_designation(&hub, peer, None, &opts).await {
        Ok(list) => list.is_none_or(|l| l.hubs.is_empty()),
        Err(_) => false,
    }
}

/// A guardian invitation or its answer: encrypted or not at all, since the
/// signature in an acceptance is for the inviter's devices only.
#[tauri::command]
pub(crate) async fn send_dm_guardian(
    id: String,
    conversation_id: String,
    content: String,
    guardian: wavvon_sdk::GuardianMessage,
    state: State<'_, AppState>,
) -> Result<i64, String> {
    let (dms, _) = home_dms(&state).await?;
    dms.send_with_id(
        &conversation_id,
        &id,
        &DmPlaintext {
            content,
            guardian: Some(guardian),
            ..Default::default()
        },
    )
    .await
    .map(|sent| sent.created_at)
    .map_err(dm_err)
}

/// A poll, vote, event, answer or notice of messages this device could not
/// open (wire-format.md, "DM plaintext"): encrypted
/// or not at all, like a guardian message.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) async fn send_dm_item(
    id: String,
    conversation_id: String,
    content: String,
    poll: Option<wavvon_sdk::DmPollMessage>,
    event: Option<wavvon_sdk::DmEventMessage>,
    sticker: Option<wavvon_sdk::DmSticker>,
    unopened: Option<Vec<String>>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let (dms, _) = home_dms(&state).await?;
    dms.send_with_id(
        &conversation_id,
        &id,
        &DmPlaintext {
            content,
            poll,
            event,
            sticker,
            unreadable: unopened.unwrap_or_default(),
            ..Default::default()
        },
    )
    .await
    .map(|_| ())
    .map_err(dm_err)
}

#[tauri::command]
pub(crate) async fn update_dm_blocks(
    blocked: Vec<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    let body = wavvon_sdk::generated::types::SetIdentityDmBlocksBody { pubkeys: blocked };
    hub.op_ok(|api| {
        let body = body.clone();
        async move { api.set_identity_dm_blocks().body(body).send().await }
    })
    .await?;
    Ok(())
}

// ---------------------------------------------------------------------------
// What a conversation shows about devices (multi-device-dms.md §7)
// ---------------------------------------------------------------------------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BlockedDevice {
    identity_id: String,
    device_id: String,
    label: String,
    own: bool,
}

/// The shared `DmSecurityState` without its notices, which the frontend keeps.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DmSecurity {
    peer: Option<String>,
    conflict: bool,
    blocked_devices: Vec<BlockedDevice>,
}

/// Whether the peer's identity is in conflict (the whole conversation is
/// blocked) and which devices are left out because their key changed. A
/// failed lookup blocks nothing here: sending checks again and refuses then.
#[tauri::command]
pub(crate) async fn dm_security_state(
    members: Vec<String>,
    state: State<'_, AppState>,
) -> Result<DmSecurity, String> {
    let (dms, me) = home_dms(&state).await?;
    let peer = members.into_iter().find(|m| *m != me);
    let mut out = DmSecurity {
        peer: peer.clone(),
        conflict: false,
        blocked_devices: Vec::new(),
    };
    for id in peer.iter().chain(std::iter::once(&me)) {
        match dms
            .devices()
            .list(id, &wavvon_sdk::ListOptions::default())
            .await
        {
            Ok(list) => {
                for d in list.devices.into_iter().filter(|d| d.blocked) {
                    out.blocked_devices.push(BlockedDevice {
                        identity_id: id.clone(),
                        device_id: d.record.device_id,
                        label: d.record.label,
                        own: *id == me,
                    });
                }
            }
            Err(Error::IdentityConflict { .. }) if Some(id) == peer.as_ref() => {
                out.conflict = true;
            }
            Err(_) => {}
        }
    }
    Ok(out)
}

/// The user checked with the peer out of band and accepts the identity served now.
#[tauri::command]
pub(crate) async fn dm_accept_identity(
    identity_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let (dms, _) = home_dms(&state).await?;
    dms.accept_identity_head(&identity_id).await.map_err(dm_err)
}

/// The user checked and accepts one device's new key.
#[tauri::command]
pub(crate) async fn dm_accept_device(
    identity_id: String,
    device_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let (dms, _) = home_dms(&state).await?;
    dms.accept_device_key(&identity_id, &device_id)
        .map_err(dm_err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_unreadable_message_says_why() {
        assert_eq!(
            unreadable_key(&Error::Dm(DmError::NotForThisDevice), false),
            "dm.not_for_this_device"
        );
        assert_eq!(
            unreadable_key(&Error::Dm(DmError::DeviceBlocked), false),
            "dm.device_blocked"
        );
        assert_eq!(
            unreadable_key(&Error::Dm(DmError::DecryptionFailed), true),
            "dm.decryption_failed"
        );
        // Sent by a device a recovery unlinked.
        assert_eq!(
            unreadable_key(&Error::Dm(DmError::UnknownDevice), true),
            "dm.not_for_this_device"
        );
        assert_eq!(
            unreadable_key(&Error::Dm(DmError::NotSignedBySender), true),
            "dm.not_for_this_device"
        );
        assert_eq!(
            unreadable_key(&Error::Dm(DmError::NotSignedBySender), false),
            "dm.decryption_failed"
        );
    }

    #[test]
    fn a_peer_with_no_device_is_its_own_refusal() {
        let e = Error::RecipientHasNoDevices { pubkey: "p".into() };
        assert_eq!(dm_err(e), "dm:recipient_has_no_devices");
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
}
