//! Recovery by guardians (identity-recovery-guardians.md,
//! identity-recovery-flow.md, identity-control-ux.md §3-§7): the master sets
//! up the guardians and signs the policy, cancels a recovery it did not ask
//! for; a friend approves; a hub admin decides; a new device recovers. The
//! protocol is the SDK's `wavvon_sdk::recovery`; this holds what the wizard
//! keeps between steps and the commands the shared screens call (the web
//! client's `platform/commands/recovery.ts`).

use std::collections::HashMap;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager, State};
use wavvon_identity::{
    verify_control_chain, Factor, FactorKind, GuardianAcceptance, PasskeyCredential, PolicyHub,
    RecoveryPolicy,
};
use wavvon_sdk::recovery::{
    accept_guardian_role, admin_factor, anchor_recovery_policy, approve_as_friend, cancel_recovery,
    confirm_recovery_totp, decide_admin_recovery, drop_recovery_totp, enrol_recovery_totp,
    friend_factor, friend_guardian, get_recovery_guardians, get_recovery_policy, hub_pubkey,
    list_admin_recovery_requests, list_recovery_passkeys, lookup_recovery_phrase, passkey_factor,
    phrase_factor, policy_hubs, publish_recovery_policy, put_recovery_friends, put_recovery_policy,
    recovery_policies, replicate_recovery_totp, start_passkey_registration, start_recovery,
    totp_factor, AdminDecision, ApprovalRequest, FriendGuardian, PolicyDraft, RecoveryAttempt,
    RecoveryPhrase, RecoveryRequestView, RequestState, StartRecovery,
};

use crate::identity_layer::{
    call_opts, client_on, home_hub_client, read_own_home_hubs, sdk_err, trim,
};
use crate::state::AppState;

fn random_id() -> String {
    use rand::RngCore;
    let mut b = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut b);
    hex::encode(b)
}

/// Signing waits on every home hub while a person watches: a hub that does
/// not answer gets two tries, not the default six with backoff, or one hub
/// down holds the wizard for a minute (Wavvon-clients#1061).
fn sign_opts(state: &AppState) -> wavvon_sdk::HubCallOptions {
    wavvon_sdk::HubCallOptions {
        retry: wavvon_sdk::retry::RetryPolicy {
            max_attempts: 2,
            ..Default::default()
        },
        ..call_opts(state)
    }
}

fn kept_policy_path() -> Result<std::path::PathBuf, String> {
    Ok(crate::accounts::active_account_dir()?.join("recovery_policy.json"))
}

fn keep_policy(policy: &RecoveryPolicy) -> Result<(), String> {
    let text = serde_json::to_string(policy).map_err(|e| e.to_string())?;
    std::fs::write(kept_policy_path()?, text).map_err(|e| e.to_string())
}

/// The policy last signed on this device, while the control chain carries it:
/// the home hubs may not hold it yet.
pub(crate) fn kept_policy(identity: &wavvon_sdk::Identity) -> Option<RecoveryPolicy> {
    let text = std::fs::read_to_string(kept_policy_path().ok()?).ok()?;
    let policy: RecoveryPolicy = serde_json::from_str(&text).ok()?;
    let hash = policy.record_hash().ok()?;
    identity
        .chain()
        .is_some_and(|c| c.anchors_policy(&hash))
        .then_some(policy)
}

async fn current_policy(
    state: &AppState,
    identity_id: &str,
    hubs: &[String],
) -> Option<RecoveryPolicy> {
    let opts = sign_opts(state);
    let opts = &opts;
    let mut best: Option<RecoveryPolicy> = None;
    let answers = wavvon_sdk::from_every_hub(hubs, |h| async move {
        if crate::identity_layer::marked_down(&trim(&h)) {
            return Ok(None);
        }
        get_recovery_policy(&h, identity_id, opts).await
    })
    .await;
    for (_, answer) in answers {
        if let Ok(Some(p)) = answer {
            if best.as_ref().is_none_or(|b| p.sequence > b.sequence) {
                best = Some(p);
            }
        }
    }
    best
}

/// How long one hub may take to answer a step that follows a change the user
/// already made: a home hub that is down must not hold the wizard.
const HUB_STEP: std::time::Duration = std::time::Duration::from_secs(10);

async fn bounded<T>(step: impl std::future::Future<Output = T>) -> Option<T> {
    tokio::time::timeout(HUB_STEP, step).await.ok()
}

/// The synced key holding the highest recovery policy sequence seen. A hub
/// that left the home hubs keeps an older policy: the next one signed is
/// numbered above every policy seen, so the sequence never goes back.
const POLICY_SEQ_KEY: &str = "wavvon.recoveryPolicySeq";

async fn known_policy_seq(state: &AppState) -> u64 {
    bounded(crate::prefs_blob::setting_get(state, POLICY_SEQ_KEY))
        .await
        .and_then(Result::ok)
        .flatten()
        .and_then(|v| v.parse().ok())
        .unwrap_or(0)
}

async fn remember_policy_seq(state: &AppState, sequence: u64) {
    if sequence > known_policy_seq(state).await {
        let value = sequence.to_string();
        let _ = bounded(crate::prefs_blob::setting_set(
            state,
            POLICY_SEQ_KEY,
            &value,
        ))
        .await;
    }
}

// ---- the master's setup (identity-control-ux.md §3) ----

/// What the wizard holds for a guardian being added until the policy is
/// signed: its factor, or for a passkey the credentials each home hub held
/// before the ceremony, so the new one can be told apart.
#[derive(Default)]
struct Pending {
    factor: Option<Factor>,
    baseline: HashMap<String, Vec<String>>,
    /// The credentials a passkey already published, when it is being
    /// registered on home hubs added since.
    keep: Vec<String>,
}

static PENDING: Mutex<Option<HashMap<String, Pending>>> = Mutex::new(None);

fn with_pending<T>(f: impl FnOnce(&mut HashMap<String, Pending>) -> T) -> T {
    f(PENDING
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get_or_insert_with(HashMap::new))
}

/// One guardian of the wizard's draft, as the frontend sends it.
#[derive(Deserialize)]
pub(crate) struct DraftGuardian {
    #[serde(rename = "factorId")]
    factor_id: String,
    kind: String,
}

async fn factors_for(state: &AppState, guardians: &[DraftGuardian]) -> Result<Vec<Factor>, String> {
    let identity = crate::accounts::active_identity()?;
    let hubs = read_own_home_hubs(state, false).await?;
    let published = current_policy(state, &identity.identity_id(), &hubs).await;
    guardians
        .iter()
        .map(|g| {
            if let Some(f) = with_pending(|p| p.get(&g.factor_id).and_then(|x| x.factor.clone())) {
                return Ok(f);
            }
            if g.kind == "totp" {
                return Ok(totp_factor(&g.factor_id));
            }
            published
                .as_ref()
                .and_then(|p| p.factor(&g.factor_id).cloned())
                .ok_or_else(|| "lost_guardian".to_string())
        })
        .collect()
}

/// `{url, hub_pubkey}` for each home hub, all asked at once. A home hub that
/// does not answer keeps the key the current policy names for it, so one hub
/// down does not stop a new policy; only a hub never named before needs to
/// answer (`hub_unreachable:<url>` otherwise, which the frontend words).
async fn home_hub_keys(
    state: &AppState,
    id: &str,
    hubs: &[String],
) -> Result<Vec<PolicyHub>, String> {
    let opts = sign_opts(state);
    let opts = &opts;
    let answers = wavvon_sdk::from_every_hub(hubs, |h| async move {
        if crate::identity_layer::marked_down(&trim(&h)) {
            return Err(wavvon_sdk::Error::Request(format!("{h} is down")));
        }
        hub_pubkey(&h, opts).await
    })
    .await;
    let known = if answers.iter().all(|(_, a)| a.is_ok()) {
        None
    } else {
        current_policy(state, id, hubs).await
    };
    answers
        .into_iter()
        .map(|(url, key)| {
            let url = trim(&url);
            match key {
                Ok(hub_pubkey) => Ok(PolicyHub { url, hub_pubkey }),
                Err(_) => known
                    .as_ref()
                    .and_then(|p| p.home_hubs.iter().find(|h| trim(&h.url) == url))
                    .map(|h| PolicyHub {
                        url: url.clone(),
                        hub_pubkey: h.hub_pubkey.clone(),
                    })
                    .ok_or_else(|| format!("hub_unreachable:{url}")),
            }
        })
        .collect()
}

async fn draft(
    state: &AppState,
    guardians: &[DraftGuardian],
    threshold: u32,
    wait_days: u64,
) -> Result<PolicyDraft, String> {
    let hubs = read_own_home_hubs(state, false).await?;
    let id = crate::accounts::active_identity_id()?;
    let home_hubs = home_hub_keys(state, &id, &hubs).await?;
    let seen = current_policy(state, &id, &hubs)
        .await
        .map_or(0, |p| p.sequence)
        .max(known_policy_seq(state).await);
    Ok(PolicyDraft {
        threshold,
        wait_seconds: wait_days * 86_400,
        home_hubs: home_hubs.clone(),
        factors: factors_for_hubs(factors_for(state, guardians).await?, &home_hubs),
        sequence: Some(seen + 1),
        issued_at: None,
    })
}

/// Step 1: the home hubs. Signs the list, turns on DMs, linking and synced
/// preferences, and copies the authenticator secret to a home hub added later
/// (identity-recovery-guardians.md §2).
#[tauri::command]
pub(crate) async fn recovery_save_home_hubs(
    urls: Vec<String>,
    state: State<'_, AppState>,
    app: tauri::AppHandle,
) -> Result<(), String> {
    let identity = crate::accounts::active_identity()?;
    let id = identity.identity_id();
    // Bounded: a home hub that is down must not hold the save.
    let before = bounded(read_own_home_hubs(&state, false))
        .await
        .and_then(Result::ok)
        .unwrap_or_default();
    crate::identity_layer::choose_home_hubs(&state, &urls).await?;
    crate::identity_layer::spawn_share_home_hubs(&app);
    let mut asked = before;
    for u in &urls {
        if !asked.contains(u) {
            asked.push(u.clone());
        }
    }
    // The list is signed: the wizard moves on now. Following the policy to the
    // new hubs talks to every hub old and new, and one that is down costs
    // seconds per step; the page is told when it is done, and shows the
    // review banner if it could not be.
    let worker = app.clone();
    tauri::async_runtime::spawn(async move {
        let state = worker.state::<AppState>();
        follow_home_hubs(&state, &identity, &id, &asked, &urls).await;
        let _ = worker.emit("identity-recovery-policy-followed", ());
    });
    // Starting the device layer reads the chain, the preferences and the
    // devices from the home hubs, a step at a time: off the save as well. A
    // layer already running starts again, so this device's DM key reaches a
    // home hub just added now rather than at the next daily report
    // (Wavvon-clients#1053).
    let starter = app.clone();
    tauri::async_runtime::spawn(async move {
        let state = starter.state::<AppState>();
        crate::identity_layer::stop();
        if let Err(e) = crate::identity_layer::start(&state, &starter).await {
            eprintln!("identity layer: {e}");
        }
    });
    Ok(())
}

/// Has the authenticator secrets of `policy` copied to the home hubs that lack
/// them, which would refuse the policy.
async fn copy_totp_secrets(state: &AppState, policy: &RecoveryPolicy, id: &str, urls: &[String]) {
    for f in policy.factors.iter().filter(|f| f.kind == FactorKind::Totp) {
        for hub in urls {
            let Some(client) = client_on(state, hub) else {
                continue;
            };
            if let Some(Ok(_)) = bounded(replicate_recovery_totp(&client, id, &f.factor_id)).await {
                break;
            }
        }
    }
}

/// After the home hubs change: copy the authenticator secret to the new ones
/// and sign the policy again over the new list.
async fn follow_home_hubs(
    state: &AppState,
    identity: &wavvon_sdk::Identity,
    id: &str,
    asked: &[String],
    urls: &[String],
) {
    if let Some(policy) = current_policy(state, id, asked).await {
        remember_policy_seq(state, policy.sequence).await;
        // The secret is copied from the first home hub that answers: the first
        // in the list may be the one that is down.
        let urls = crate::identity_layer::answering_first(state, urls).await;
        copy_totp_secrets(state, &policy, id, &urls).await;
        // The user may have signed a policy in the wizard meanwhile: that one
        // is newer than the one being followed and must not be replaced.
        if known_policy_seq(state).await > policy.sequence {
            return;
        }
        // When this fails the page shows the policy naming other hubs.
        resign_for_hubs(state, identity, &policy, &urls).await;
    }
}

/// After the home hubs change, the policy is signed again over the new list
/// with the same guardians, threshold and wait, so recovery runs at the hubs
/// the user now chose (identity-recovery-guardians.md §3). False when that
/// could not be done everywhere.
/// The guardians a policy can still name once its home hubs are `hubs`: a
/// passkey keeps the credentials registered on those hubs and is dropped when
/// none is left; an admin guardian goes with its hub. Every other kind does
/// not depend on the hubs.
fn factors_for_hubs(factors: Vec<Factor>, hubs: &[PolicyHub]) -> Vec<Factor> {
    let keys: std::collections::HashSet<&str> =
        hubs.iter().map(|h| h.hub_pubkey.as_str()).collect();
    factors
        .into_iter()
        .filter_map(|mut f| match f.kind {
            FactorKind::Admin => f
                .admin_hub
                .as_deref()
                .is_some_and(|h| keys.contains(h))
                .then_some(f),
            FactorKind::Passkey => {
                f.public_data.retain(|d| {
                    PasskeyCredential::from_datum(d)
                        .is_ok_and(|c| keys.contains(c.hub_pubkey.as_str()))
                });
                (!f.public_data.is_empty()).then_some(f)
            }
            _ => Some(f),
        })
        .collect()
}

async fn resign_for_hubs(
    state: &AppState,
    identity: &wavvon_sdk::Identity,
    policy: &RecoveryPolicy,
    urls: &[String],
) -> bool {
    let norm = |u: &str| u.trim_end_matches('/').to_string();
    let named: std::collections::BTreeSet<String> =
        policy.home_hubs.iter().map(|h| norm(&h.url)).collect();
    let wanted: std::collections::BTreeSet<String> = urls.iter().map(|u| norm(u)).collect();
    if named == wanted {
        return true;
    }
    let opts = crate::identity_layer::opts_for(state, urls);
    let Some(Ok(home_hubs)) = bounded(policy_hubs(urls, &opts)).await else {
        return false;
    };
    // A passkey credential or an admin guardian on a hub that left the list
    // goes with it; if that leaves fewer guardians than the threshold, the
    // policy is refused and the page asks for a review.
    let factors = factors_for_hubs(policy.factors.clone(), &home_hubs);
    let draft = PolicyDraft {
        threshold: policy.threshold,
        wait_seconds: policy.wait_seconds,
        home_hubs,
        factors,
        sequence: Some(policy.sequence.max(known_policy_seq(state).await) + 1),
        issued_at: None,
    };
    // Several calls to every hub: it reads what is live, sends the control
    // chain, then the policy.
    let publish = publish_recovery_policy(identity, draft, &opts);
    match tokio::time::timeout(3 * HUB_STEP, publish).await {
        Ok(Ok((signed, fan))) if !fan.accepted.is_empty() => {
            remember_policy_seq(state, signed.sequence).await;
            fan.failed.is_empty()
        }
        _ => false,
    }
}

/// A home hub offering the admin guardian, with its admins' own words.
#[derive(Serialize)]
pub(crate) struct AdminGuardianHub {
    url: String,
    text: Option<String>,
}

/// Which of `urls` offer an admin guardian (`recovery.admin.guardian`), each
/// with the text its admins wrote on how they decide.
#[tauri::command]
pub(crate) async fn recovery_admin_hubs(
    urls: Vec<String>,
    state: State<'_, AppState>,
) -> Result<Vec<AdminGuardianHub>, String> {
    let id = crate::accounts::active_identity_id()?;
    let on: HashMap<String, wavvon_sdk::Client> = urls
        .iter()
        .filter_map(|u| client_on(&state, u).map(|c| (trim(u), c)))
        .collect();
    let asked: Vec<String> = urls
        .iter()
        .map(|u| trim(u))
        .filter(|u| on.contains_key(u))
        .collect();
    let (on, id) = (&on, &id);
    let answers = wavvon_sdk::from_every_hub(&asked, |hub| async move {
        get_recovery_guardians(&on[&hub], id).await
    })
    .await;
    let answered = answers.iter().filter(|(_, g)| g.is_ok()).count();
    let offered: Vec<AdminGuardianHub> = answers
        .into_iter()
        .filter_map(|(url, g)| {
            let g = g.ok().filter(|g| g.offers_admin_guardian)?;
            Some(AdminGuardianHub {
                url,
                text: g.admin_guardian_text,
            })
        })
        .collect();
    if offered.is_empty() && answered < urls.len() {
        return Err("hub unreachable".into());
    }
    Ok(offered)
}

/// A friend guardian as a home hub holds it, with what the policy names it by.
#[derive(Serialize)]
pub(crate) struct HeldFriend {
    commitment: String,
    guardian: FriendGuardian,
}

/// The friend guardians the home hubs hold, each with a verified acceptance:
/// a device that recovered the identity has no other copy. A row from an older
/// hub has no acceptance and is left out.
#[tauri::command]
pub(crate) async fn recovery_friend_table(
    state: State<'_, AppState>,
) -> Result<Vec<HeldFriend>, String> {
    let id = crate::accounts::active_identity_id()?;
    let hubs = read_own_home_hubs(&state, false).await?;
    let on: HashMap<String, wavvon_sdk::Client> = hubs
        .iter()
        .filter_map(|u| client_on(&state, u).map(|c| (trim(u), c)))
        .collect();
    let asked: Vec<String> = on.keys().cloned().collect();
    let (on, id) = (&on, &id);
    let answers = wavvon_sdk::from_every_hub(&asked, |hub| async move {
        get_recovery_guardians(&on[&hub], id).await
    })
    .await;
    Ok(answers
        .into_iter()
        .filter_map(|(_, g)| g.ok())
        .flat_map(|g| g.friends)
        .filter_map(|row| held_friend(row, id))
        .collect())
}

fn held_friend(row: serde_json::Value, identity_id: &str) -> Option<HeldFriend> {
    let guardian: FriendGuardian = serde_json::from_value(row).ok()?;
    if guardian.acceptance.friend_id != guardian.friend_id {
        return None;
    }
    // The checks of a new acceptance; its fresh salt is not used.
    friend_guardian(identity_id, guardian.acceptance.clone(), vec![]).ok()?;
    let commitment = friend_factor("", &guardian).ok()?.public_data.pop()?;
    Some(HeldFriend {
        commitment,
        guardian,
    })
}

#[derive(Serialize)]
pub(crate) struct NewPhrase {
    #[serde(rename = "factorId")]
    factor_id: String,
    words: Vec<String>,
}

/// A fresh recovery phrase guardian: 24 words, shown once.
#[tauri::command]
pub(crate) fn recovery_new_phrase() -> NewPhrase {
    let phrase = RecoveryPhrase::generate();
    let factor_id = random_id();
    let factor = phrase_factor(&factor_id, &phrase);
    with_pending(|p| {
        p.insert(
            factor_id.clone(),
            Pending {
                factor: Some(factor),
                ..Default::default()
            },
        )
    });
    NewPhrase {
        factor_id,
        words: phrase.words().split(' ').map(str::to_string).collect(),
    }
}

#[derive(Serialize)]
pub(crate) struct TotpStart {
    #[serde(rename = "factorId")]
    factor_id: String,
    #[serde(rename = "otpauthUri")]
    otpauth_uri: String,
    secret: String,
}

#[tauri::command]
pub(crate) async fn recovery_enrol_totp(state: State<'_, AppState>) -> Result<TotpStart, String> {
    let id = crate::accounts::active_identity_id()?;
    let client = home_hub_client(&state).await?;
    let e = enrol_recovery_totp(&client, &id).await.map_err(sdk_err)?;
    let factor = totp_factor(&e.factor_id);
    with_pending(|p| {
        p.insert(
            e.factor_id.clone(),
            Pending {
                factor: Some(factor),
                ..Default::default()
            },
        )
    });
    Ok(TotpStart {
        factor_id: e.factor_id,
        otpauth_uri: e.otpauth_uri,
        secret: e.secret_base32,
    })
}

#[tauri::command]
pub(crate) async fn recovery_confirm_totp(
    factor_id: String,
    code: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let id = crate::accounts::active_identity_id()?;
    let client = home_hub_client(&state).await?;
    confirm_recovery_totp(&client, &id, &factor_id, &code)
        .await
        .map(|_| ())
        .map_err(sdk_err)
}

/// Takes back an authenticator enrolled in a setup that does not keep it.
#[tauri::command]
pub(crate) async fn recovery_drop_totp(
    factor_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let id = crate::accounts::active_identity_id()?;
    let client = home_hub_client(&state).await?;
    drop_recovery_totp(&client, &id, &factor_id)
        .await
        .map_err(sdk_err)
}

/// A passkey guardian: what each home hub holds now, so the registration that
/// follows can be found.
#[tauri::command]
pub(crate) async fn recovery_start_passkey(state: State<'_, AppState>) -> Result<String, String> {
    let id = crate::accounts::active_identity_id()?;
    let factor_id = random_id();
    let baseline = passkey_baseline(&state, &id).await?;
    with_pending(|p| {
        p.insert(
            factor_id.clone(),
            Pending {
                baseline,
                ..Default::default()
            },
        )
    });
    Ok(factor_id)
}

/// A passkey guardian of the published policy, to be registered on home hubs
/// added since: its credentials are kept and the new ones join them.
#[tauri::command]
pub(crate) async fn recovery_extend_passkey(
    factor_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let id = crate::accounts::active_identity_id()?;
    let hubs = read_own_home_hubs(&state, false).await?;
    let keep = current_policy(&state, &id, &hubs)
        .await
        .and_then(|p| p.factor(&factor_id).map(|f| f.public_data.clone()))
        .unwrap_or_default();
    let baseline = passkey_baseline(&state, &id).await?;
    with_pending(|p| {
        p.insert(
            factor_id,
            Pending {
                baseline,
                keep,
                ..Default::default()
            },
        )
    });
    Ok(())
}

/// The credentials each home hub holds now, so a new one can be told apart.
async fn passkey_baseline(
    state: &AppState,
    id: &str,
) -> Result<HashMap<String, Vec<String>>, String> {
    let mut baseline = HashMap::new();
    for (hub, list) in passkeys_on_home_hubs(state, id).await? {
        baseline.insert(
            hub,
            list.into_iter()
                .map(|p| p.credential.credential_id_hex)
                .collect(),
        );
    }
    Ok(baseline)
}

/// The passkeys each home hub with a session holds, all asked at once; a hub
/// that does not answer holds none.
async fn passkeys_on_home_hubs(
    state: &AppState,
    id: &str,
) -> Result<Vec<(String, Vec<wavvon_sdk::recovery::RegisteredPasskey>)>, String> {
    let on: HashMap<String, wavvon_sdk::Client> = read_own_home_hubs(state, false)
        .await?
        .into_iter()
        .filter_map(|h| client_on(state, &h).map(|c| (trim(&h), c)))
        .collect();
    let hubs: Vec<String> = on.keys().cloned().collect();
    let on = &on;
    Ok(wavvon_sdk::from_every_hub(&hubs, |hub| async move {
        list_recovery_passkeys(&on[&hub], id).await
    })
    .await
    .into_iter()
    .map(|(hub, list)| (hub, list.unwrap_or_default()))
    .collect())
}

/// The ceremony page of `hub_url`, opened by the frontend in the system
/// browser (identity-control-ux.md §3: one ceremony per home hub).
#[tauri::command]
pub(crate) async fn recovery_register_passkey(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let id = crate::accounts::active_identity_id()?;
    let client = client_on(&state, &hub_url).ok_or_else(|| format!("no_session:{hub_url}"))?;
    start_passkey_registration(&client, &id)
        .await
        .map(|r| r.page_url)
        .map_err(sdk_err)
}

/// The home hubs the new passkey is registered on so far.
#[tauri::command]
pub(crate) async fn recovery_passkey_hubs(
    factor_id: String,
    state: State<'_, AppState>,
) -> Result<Vec<String>, String> {
    let id = crate::accounts::active_identity_id()?;
    let Some((baseline, keep)) = with_pending(|p| {
        p.get(&factor_id)
            .map(|x| (x.baseline.clone(), x.keep.clone()))
    }) else {
        return Ok(Vec::new());
    };
    let mut data = Vec::new();
    let mut hubs = Vec::new();
    for (hub, list) in passkeys_on_home_hubs(&state, &id).await? {
        let known = baseline.get(&hub).cloned().unwrap_or_default();
        if let Some(fresh) = list
            .into_iter()
            .find(|p| !known.contains(&p.credential.credential_id_hex))
        {
            data.push(fresh);
            hubs.push(hub);
        }
    }
    if !data.is_empty() {
        let mut factor = passkey_factor(&factor_id, &data);
        factor.public_data.splice(0..0, keep);
        with_pending(|p| {
            if let Some(entry) = p.get_mut(&factor_id) {
                entry.factor = Some(factor);
            }
        });
    }
    Ok(hubs)
}

#[tauri::command]
pub(crate) async fn recovery_admin_guardian(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let factor_id = random_id();
    let key = hub_pubkey(&hub_url, &call_opts(&state))
        .await
        .map_err(sdk_err)?;
    let factor = admin_factor(&factor_id, &key);
    with_pending(|p| {
        p.insert(
            factor_id.clone(),
            Pending {
                factor: Some(factor),
                ..Default::default()
            },
        )
    });
    Ok(factor_id)
}

// ---- a friend as a guardian (decisions.md, "A guardian invitation is a direct message") ----

/// The friend side: this identity's signed consent to guard `inviter_id`,
/// sent back in the DM the invitation came in.
#[tauri::command]
pub(crate) fn recovery_accept_guardian(inviter_id: String) -> Result<GuardianAcceptance, String> {
    let identity = crate::accounts::active_identity()?;
    accept_guardian_role(&identity, &inviter_id, None).map_err(sdk_err)
}

/// The master: checks a friend's acceptance and picks the salt. The friend's
/// home hubs, where a recovery's approval request must reach them, are read
/// from any of ours that holds them and checked against the friend's chain.
/// Ours may never have heard of someone on another hub: `friend_hub`, the
/// address on the friend row, is asked too, and kept when no list can be read.
#[tauri::command]
pub(crate) async fn recovery_friend_guardian(
    acceptance: GuardianAcceptance,
    friend_hub: Option<String>,
    state: State<'_, AppState>,
) -> Result<FriendGuardian, String> {
    let identity = crate::accounts::active_identity()?;
    let mut friend_hubs = Vec::new();
    if let Ok(chain) = verify_control_chain(&acceptance.friend_id, &acceptance.signer_chain) {
        let opts = call_opts(&state);
        let own = read_own_home_hubs(&state, false).await.unwrap_or_default();
        for hub in own.into_iter().chain(friend_hub.clone()) {
            if let Ok(Some(list)) = wavvon_sdk::home_hub::get_home_hub_designation(
                &hub,
                &acceptance.friend_id,
                Some(&chain),
                &opts,
            )
            .await
            {
                if !list.hubs.is_empty() {
                    friend_hubs = list.hubs;
                    break;
                }
            }
        }
    }
    if friend_hubs.is_empty() {
        friend_hubs.extend(friend_hub);
    }
    friend_guardian(&identity.identity_id(), acceptance, friend_hubs).map_err(sdk_err)
}

/// A friend who accepted, as a guardian of the policy being written.
#[tauri::command]
pub(crate) fn recovery_friend_add(friend: FriendGuardian) -> Result<String, String> {
    let factor_id = random_id();
    let factor = friend_factor(&factor_id, &friend).map_err(sdk_err)?;
    with_pending(|p| {
        p.insert(
            factor_id.clone(),
            Pending {
                factor: Some(factor),
                ..Default::default()
            },
        )
    });
    Ok(factor_id)
}

#[derive(Serialize)]
pub(crate) struct PolicyCheck {
    /// What the identity rules refuse, in their own words.
    refusal: Option<String>,
    /// The factors as they would be signed: the frontend reads the
    /// warnings from them with the SDK's `recoveryPolicyWarnings`.
    factors: Vec<Factor>,
    home_hubs: Vec<PolicyHub>,
    /// The home hubs without `recovery.simple`, asked only for a policy such a
    /// hub refuses.
    older_hubs: Vec<String>,
}

/// Asks every home hub for `/info` once, so the steps after it pass over a
/// hub that is down instead of each waiting on it (Wavvon-clients#1061).
async fn probe_home_hubs(state: &AppState) -> Result<(), String> {
    crate::identity_layer::answering(state, &read_own_home_hubs(state, false).await?).await;
    Ok(())
}

/// Step 5: what the hubs would refuse, before anything is signed.
#[tauri::command]
pub(crate) async fn recovery_review(
    guardians: Vec<DraftGuardian>,
    threshold: u32,
    wait_days: u64,
    state: State<'_, AppState>,
) -> Result<PolicyCheck, String> {
    let identity = crate::accounts::active_identity()?;
    probe_home_hubs(&state).await?;
    let d = draft(&state, &guardians, threshold, wait_days).await?;
    let candidate = RecoveryPolicy {
        identity_id: identity.identity_id(),
        control_seq: identity.chain().map(|c| c.sequence()).unwrap_or(0),
        sequence: 1,
        threshold: d.threshold,
        wait_seconds: d.wait_seconds,
        home_hubs: d.home_hubs.clone(),
        factors: d.factors.clone(),
        issued_at: 0,
        signature: String::new(),
    };
    let refusal = candidate.validate().err().map(|e| e.to_string());
    let mut older_hubs = Vec::new();
    if refusal.is_none() && (threshold < 2 || candidate.hub_alone().is_some()) {
        let urls: Vec<String> = d.home_hubs.iter().map(|h| h.url.clone()).collect();
        let opts = &call_opts(&state);
        let up = crate::identity_layer::not_down(&urls);
        let infos =
            wavvon_sdk::from_every_hub(
                &up,
                |h| async move { wavvon_sdk::hub_info(&h, opts).await },
            )
            .await;
        older_hubs = infos
            .into_iter()
            .filter(|(_, i)| {
                i.as_ref()
                    .is_ok_and(|i| !i.capabilities.iter().any(|c| c == "recovery.simple"))
            })
            .map(|(url, _)| url)
            .collect();
    }
    Ok(PolicyCheck {
        refusal,
        factors: d.factors,
        home_hubs: d.home_hubs,
        older_hubs,
    })
}

/// The master signs the policy and writes it to every home hub. The hubs
/// refuse a policy naming a friend their table does not hold, and the table
/// is replaced whole, so every friend of this policy is written first.
#[tauri::command]
pub(crate) async fn recovery_sign(
    guardians: Vec<DraftGuardian>,
    threshold: u32,
    wait_days: u64,
    friends: Option<Vec<FriendGuardian>>,
    state: State<'_, AppState>,
) -> Result<SignOutcome, String> {
    let identity = crate::accounts::active_identity()?;
    probe_home_hubs(&state).await?;
    // The answer of an earlier try may have been lost: sign on the head the
    // hubs hold.
    let _ = crate::identity_layer::refresh_own_control(&state).await;
    let d = draft(&state, &guardians, threshold, wait_days).await?;
    let friends = friends.unwrap_or_default();
    // Every home hub at once: one that is down misses the table, then
    // refuses the policy, and the page shows the policy naming it.
    // The friend table goes to the hubs answering now; one that is down
    // misses the policy too, and the page names it as behind.
    let (up, _) =
        crate::identity_layer::answering(&state, &read_own_home_hubs(&state, false).await?).await;
    let on: HashMap<String, wavvon_sdk::Client> = up
        .into_iter()
        .filter_map(|h| client_on(&state, &h).map(|c| (trim(&h), c)))
        .collect();
    let hubs: Vec<String> = on.keys().cloned().collect();
    let id = identity.identity_id();
    let (on, id, friends_ref) = (&on, &id, &friends);
    let put = wavvon_sdk::to_every_hub(&hubs, |hub| async move {
        put_recovery_friends(&on[&hub], id, friends_ref).await
    })
    .await;
    if put.accepted.is_empty() {
        return Err(put
            .failed
            .into_iter()
            .next()
            .map_or_else(|| "no_session".to_string(), |(_, e)| sdk_err(e)));
    }
    // Signed here and written to the home hubs that answer: one just found
    // down is not waited on, and is named as behind.
    let signed = identity
        .sign_recovery_policy(wavvon_sdk::RecoveryPolicyBody {
            sequence: d.sequence.unwrap_or(1),
            threshold: d.threshold,
            wait_seconds: d.wait_seconds,
            home_hubs: d.home_hubs,
            factors: d.factors,
            issued_at: d.issued_at.unwrap_or_else(unix_now),
        })
        .map_err(sdk_err)?;
    let targets = crate::identity_layer::not_down(
        &signed
            .home_hubs
            .iter()
            .map(|h| h.url.clone())
            .collect::<Vec<_>>(),
    );
    let opts = sign_opts(&state);
    // With one down, the copying hub would wait on it: the resend does it later.
    if targets.len() == signed.home_hubs.len() {
        copy_totp_secrets(&state, &signed, id, &targets).await;
    }
    // Kept first: the app may close before a hub takes it.
    keep_policy(&signed)?;
    anchor_recovery_policy(&identity, &signed, &targets, None, &opts)
        .await
        .map_err(sdk_err)?;
    let (policy, opts) = (&signed, &opts);
    let fan = wavvon_sdk::to_every_hub(&targets, |hub| async move {
        put_recovery_policy(&hub, policy, opts).await
    })
    .await;
    if fan.accepted.is_empty() {
        return Err(fan.failed.into_iter().next().map_or_else(
            || "no home hub took the policy".to_string(),
            |(_, e)| sdk_err(e),
        ));
    }
    remember_policy_seq(&state, signed.sequence).await;
    with_pending(|p| {
        for g in &guardians {
            p.remove(&g.factor_id);
        }
    });
    crate::accounts::set_recovery_review(&identity.identity_id(), false)?;
    // The home hubs that do not hold it yet: named on the identity page and
    // sent it again once they answer (#1061).
    let missed = signed
        .home_hubs
        .iter()
        .map(|h| trim(&h.url))
        .filter(|u| !fan.accepted.iter().any(|a| trim(a) == *u))
        .collect();
    Ok(SignOutcome {
        sequence: signed.sequence,
        missed,
    })
}

#[derive(Serialize)]
pub(crate) struct SignOutcome {
    sequence: u64,
    missed: Vec<String>,
}

/// Sends the current policy, and the friend table it needs first, to home
/// hubs that hold an older one.
#[tauri::command]
pub(crate) async fn recovery_resend_policy(
    hubs: Vec<String>,
    friends: Vec<FriendGuardian>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let identity = crate::accounts::active_identity()?;
    if !identity.is_master() {
        return Ok(());
    }
    let id = identity.identity_id();
    let home = read_own_home_hubs(&state, false).await?;
    let held = current_policy(&state, &id, &home).await;
    let kept =
        kept_policy(&identity).filter(|k| held.as_ref().is_none_or(|h| k.sequence > h.sequence));
    let Some(p) = kept.or(held) else {
        return Ok(());
    };
    for hub in &hubs {
        if let Some(client) = client_on(&state, hub) {
            let _ = bounded(put_recovery_friends(&client, &id, &friends)).await;
        }
    }
    let answering = crate::identity_layer::not_down(&home);
    copy_totp_secrets(&state, &p, &id, &answering).await;
    // The policy as signed, to the hubs named and nowhere else.
    let opts = sign_opts(&state);
    // After the control chain that carries it.
    let records = identity.control_chain();
    let (policy, opts, id, records) = (&p, &opts, &id, &records);
    let fan = wavvon_sdk::to_every_hub(&hubs, |hub| async move {
        wavvon_sdk::control::post_control_chain(&hub, id, records, opts).await?;
        put_recovery_policy(&hub, policy, opts).await
    })
    .await;
    match fan.failed.into_iter().next() {
        Some((_, e)) if fan.accepted.is_empty() => Err(sdk_err(e)),
        _ => Ok(()),
    }
}

fn unix_now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

// ---- the master's answer to a recovery (identity-control-ux.md §6) ----

#[tauri::command]
pub(crate) async fn recovery_cancel(
    request_hash: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let identity = crate::accounts::active_identity()?;
    let hubs = read_own_home_hubs(&state, false).await?;
    let (_, fan) = cancel_recovery(&identity, &request_hash, &hubs, None, &call_opts(&state))
        .await
        .map_err(sdk_err)?;
    if fan.accepted.is_empty() {
        return Err(fan.failed.into_iter().next().map_or_else(
            || "no home hub took the cancel".to_string(),
            |(_, e)| sdk_err(e),
        ));
    }
    Ok(())
}

// ---- a friend's approval (identity-control-ux.md §6) ----

#[derive(Deserialize)]
pub(crate) struct FriendApproval {
    #[serde(rename = "identityId")]
    identity_id: String,
    #[serde(rename = "requestId")]
    request_id: String,
    #[serde(rename = "requestHash")]
    request_hash: String,
    #[serde(rename = "factorId")]
    factor_id: String,
    salt: String,
    #[serde(rename = "runningHubUrl")]
    running_hub_url: String,
}

#[tauri::command]
pub(crate) async fn recovery_approve_friend(
    approval: FriendApproval,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let identity = crate::accounts::active_identity()?;
    approve_as_friend(
        &identity,
        &ApprovalRequest {
            identity_id: approval.identity_id,
            request_id: approval.request_id,
            request_hash: approval.request_hash,
            factor_id: approval.factor_id,
            salt: approval.salt,
            running_hub_url: approval.running_hub_url,
        },
        None,
        &call_opts(&state),
    )
    .await
    .map(|_| ())
    .map_err(sdk_err)
}

// ---- a hub admin's queue (identity-recovery-guardians.md §2) ----

/// The JS SDK's `AdminRecoveryItem`, which the shared queue renders.
#[derive(Serialize)]
pub(crate) struct AdminRecoveryRow {
    identity_id: String,
    request_id: String,
    request_hash: String,
    factor_id: String,
    device_label: String,
    opened_at: u64,
    wait_ends_at: Option<u64>,
    proven_factor_ids: Vec<String>,
    decision: Option<String>,
}

#[tauri::command]
pub(crate) async fn recovery_admin_list(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<Vec<AdminRecoveryRow>, String> {
    let client = crate::state::api_for(&state, &hub_url)?.client().clone();
    let list = list_admin_recovery_requests(&client)
        .await
        .map_err(sdk_err)?;
    Ok(list
        .into_iter()
        .map(|r| AdminRecoveryRow {
            identity_id: r.identity_id,
            request_id: r.request_id,
            request_hash: r.request_hash,
            factor_id: r.factor_id,
            device_label: r.device_label,
            opened_at: r.opened_at,
            wait_ends_at: r.wait_ends_at,
            proven_factor_ids: r.proven_factor_ids,
            decision: r.decision,
        })
        .collect())
}

#[tauri::command]
pub(crate) async fn recovery_admin_decide(
    hub_url: String,
    request_hash: String,
    factor_id: String,
    approve: bool,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let client = crate::state::api_for(&state, &hub_url)?.client().clone();
    let decision = if approve {
        AdminDecision::Approve
    } else {
        AdminDecision::Decline
    };
    decide_admin_recovery(&client, &request_hash, &factor_id, decision)
        .await
        .map(|_| ())
        .map_err(sdk_err)
}

// ---- the recovering device (identity-control-ux.md §7) ----

fn load_attempt() -> Option<RecoveryAttempt> {
    read_attempt(crate::accounts::recovery_attempt_path().ok()?)
}

fn read_attempt(path: std::path::PathBuf) -> Option<RecoveryAttempt> {
    let text = std::fs::read_to_string(path).ok()?;
    RecoveryAttempt::from_json(&text).ok()
}

fn save_attempt(a: Option<&RecoveryAttempt>) -> Result<(), String> {
    write_attempt(crate::accounts::recovery_attempt_path()?, a)
}

fn write_attempt(path: std::path::PathBuf, a: Option<&RecoveryAttempt>) -> Result<(), String> {
    match a {
        Some(a) => {
            if let Some(dir) = path.parent() {
                std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
            }
            std::fs::write(&path, a.to_json()).map_err(|e| e.to_string())
        }
        None => match std::fs::remove_file(&path) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(e.to_string()),
        },
    }
}

fn current() -> Result<RecoveryAttempt, String> {
    load_attempt().ok_or_else(|| "no recovery in progress".to_string())
}

fn kind_name(kind: &FactorKind) -> String {
    serde_json::to_value(kind)
        .ok()
        .and_then(|v| v.as_str().map(str::to_string))
        .unwrap_or_default()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FactorState {
    factor_id: String,
    kind: String,
    proven: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    passkey_pages: Option<usize>,
}

/// The shared `RecoveryAttemptView`: the status page of §6.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AttemptView {
    identity_id: String,
    running_hub: String,
    threshold: u32,
    factors: Vec<FactorState>,
    state: String,
    wait_ends_at: Option<u64>,
    /// The master can no longer cancel it.
    #[serde(rename = "final")]
    is_final: bool,
    /// It runs under guardians replaced since.
    earlier: bool,
    /// The running hub does not answer: what was proven is not known.
    unknown: bool,
    vouched: bool,
    fingerprint: String,
}

fn attempt_view(a: &RecoveryAttempt, v: Option<&RecoveryRequestView>) -> AttemptView {
    AttemptView {
        identity_id: a.identity_id().to_string(),
        running_hub: a.state().running_hub_url.clone(),
        threshold: v.map_or(a.guardians_needed() as u32, |v| v.threshold),
        factors: a
            .factors()
            .iter()
            .map(|f| FactorState {
                factor_id: f.factor_id.clone(),
                kind: kind_name(&f.kind),
                proven: v.is_some_and(|v| v.proven_factor_ids.contains(&f.factor_id)),
                passkey_pages: (f.kind == FactorKind::Passkey)
                    .then(|| a.passkey_pages(&f.factor_id).map(|p| p.len()).unwrap_or(0)),
            })
            .collect(),
        state: v.map_or_else(
            || "open".to_string(),
            |v| {
                serde_json::to_value(v.state)
                    .ok()
                    .and_then(|s| s.as_str().map(str::to_string))
                    .unwrap_or_default()
            },
        ),
        wait_ends_at: v.and_then(|v| v.wait_ends_at),
        earlier: a.state().earlier,
        is_final: v.is_some_and(|v| v.state == RequestState::Open && !v.can_be_cancelled()),
        unknown: v.is_none(),
        vouched: v.is_some_and(|v| v.vouch.is_some()),
        fingerprint: wavvon_sdk::pairing::device_fingerprint(a.new_controller()),
    }
}

/// The attempt running on this device, as its status page shows it.
#[tauri::command]
pub(crate) async fn recovery_current(
    state: State<'_, AppState>,
) -> Result<Option<AttemptView>, String> {
    let Some(a) = load_attempt() else {
        return Ok(None);
    };
    // Asked once: the page waits for this answer to show that a recovery is
    // running at all, and it asks again by itself.
    let mut opts = call_opts(&state);
    opts.retry.max_attempts = 1;
    let v = bounded(a.status(&opts)).await.and_then(Result::ok);
    Ok(Some(attempt_view(&a, v.as_ref())))
}

/// The identities whose policy holds this phrase, asked at `hub_url`.
#[tauri::command]
pub(crate) async fn recovery_find_by_phrase(
    hub_url: String,
    words: String,
    state: State<'_, AppState>,
) -> Result<Vec<String>, String> {
    let phrase = RecoveryPhrase::from_words(words.trim()).map_err(|e| e.to_string())?;
    let hits = lookup_recovery_phrase(
        &trim(&hub_url),
        &phrase.public_key_hex(),
        &call_opts(&state),
    )
    .await
    .map_err(sdk_err)?;
    Ok(hits.into_iter().map(|h| h.identity_id).collect())
}

/// Whether `hub_url` can find an identity by a passkey (`recovery.passkey.lookup`).
#[tauri::command]
pub(crate) async fn recovery_passkey_lookup_available(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    let info = wavvon_sdk::hub_info(&trim(&hub_url), &call_opts(&state))
        .await
        .map_err(sdk_err)?;
    Ok(info
        .capabilities
        .iter()
        .any(|c| c == "recovery.passkey.lookup"))
}

/// Starts a passkey lookup at `hub_url`: the page to open and the lookup id.
#[tauri::command]
pub(crate) async fn recovery_passkey_lookup_start(
    hub_url: String,
    state: State<'_, AppState>,
) -> Result<wavvon_sdk::recovery::PasskeyLookupStart, String> {
    wavvon_sdk::recovery::start_passkey_lookup(&trim(&hub_url), &call_opts(&state))
        .await
        .map_err(sdk_err)
}

/// What a passkey lookup found: `None` until the page ran with a passkey
/// that names someone.
#[tauri::command]
pub(crate) async fn recovery_passkey_lookup_read(
    hub_url: String,
    lookup_id: String,
    state: State<'_, AppState>,
) -> Result<Option<Vec<String>>, String> {
    let l =
        wavvon_sdk::recovery::get_passkey_lookup(&trim(&hub_url), &lookup_id, &call_opts(&state))
            .await
            .map_err(sdk_err)?;
    Ok(l.identity_ids)
}

#[tauri::command]
pub(crate) async fn recovery_start(
    identity_id: String,
    hubs: Vec<String>,
    device_label: String,
    words: Option<String>,
    state: State<'_, AppState>,
) -> Result<AttemptView, String> {
    let opts = call_opts(&state);
    let hubs: Vec<String> = hubs.iter().map(|h| trim(h)).collect();
    // Under the policy that holds these words, which may have been replaced
    // since; else the first there is.
    let phrase = words
        .as_deref()
        .and_then(|w| RecoveryPhrase::from_words(w.trim()).ok());
    let from = match &phrase {
        Some(p) => {
            let key = p.public_key_hex();
            recovery_policies(&identity_id, &hubs, &opts)
                .await
                .map_err(sdk_err)?
                .into_iter()
                .find(|s| {
                    s.policy
                        .factors
                        .iter()
                        .any(|f| f.public_data.contains(&key))
                })
        }
        None => None,
    };
    let given_up = crate::accounts::recovery_given_up_path()?;
    let replaces = read_attempt(given_up.clone())
        .filter(|a| a.identity_id() == identity_id)
        .map(|a| a.state().clone());
    let a = start_recovery(
        &identity_id,
        &hubs,
        StartRecovery {
            device_label,
            from,
            replaces,
            ..Default::default()
        },
        &opts,
    )
    .await
    .map_err(sdk_err)?;
    save_attempt(Some(&a))?;
    write_attempt(given_up, None)?;
    let mut view = a.status(&opts).await.ok();
    if let Some(phrase) = phrase {
        // The phrase found the identity but may not be its guardian any more:
        // then the rest are proven instead.
        if let Ok(v) = a.prove_phrase(&phrase, &opts).await {
            view = Some(v);
        }
    }
    Ok(attempt_view(&a, view.as_ref()))
}

/// Starts over from another policy of the identity, newest first; none when
/// there is no other.
#[tauri::command]
pub(crate) async fn recovery_other_guardians(
    state: State<'_, AppState>,
) -> Result<Option<AttemptView>, String> {
    let a = current()?;
    let opts = call_opts(&state);
    let now = a.status(&opts).await.map_err(sdk_err)?;
    if now.proven_factor_ids.len() as u32 >= now.threshold {
        return Ok(Some(attempt_view(&a, Some(&now))));
    }
    let was = a.state().clone();
    let hubs = if was.read_from.is_empty() {
        was.home_hub_urls
    } else {
        was.read_from
    };
    let mut all = recovery_policies(&was.identity_id, &hubs, &opts)
        .await
        .map_err(sdk_err)?;
    if all.is_empty() {
        return Ok(None);
    }
    let now = all.iter().position(|s| {
        s.chain.sequence() == was.request.based_on_seq
            && s.policy
                .record_hash()
                .is_ok_and(|h| h == was.request.policy_hash)
    });
    let next = now.map_or(0, |i| (i + 1) % all.len());
    if Some(next) == now {
        return Ok(None);
    }
    let spec = StartRecovery {
        device_label: was.device_label.clone(),
        from: Some(all.swap_remove(next)),
        replaces: Some(a.state().clone()),
        ..Default::default()
    };
    let a = start_recovery(&was.identity_id, &hubs, spec, &opts)
        .await
        .map_err(sdk_err)?;
    save_attempt(Some(&a))?;
    let view = a.status(&opts).await.ok();
    Ok(Some(attempt_view(&a, view.as_ref())))
}

#[tauri::command]
pub(crate) async fn recovery_prove_phrase(
    words: String,
    state: State<'_, AppState>,
) -> Result<AttemptView, String> {
    let a = current()?;
    let phrase = RecoveryPhrase::from_words(words.trim()).map_err(|e| e.to_string())?;
    let v = a
        .prove_phrase(&phrase, &call_opts(&state))
        .await
        .map_err(sdk_err)?;
    Ok(attempt_view(&a, Some(&v)))
}

#[tauri::command]
pub(crate) async fn recovery_prove_totp(
    factor_id: String,
    code: String,
    state: State<'_, AppState>,
) -> Result<AttemptView, String> {
    let a = current()?;
    let v = a
        .prove_totp(&factor_id, &code, &call_opts(&state))
        .await
        .map_err(sdk_err)?;
    Ok(attempt_view(&a, Some(&v)))
}

/// The ceremony page of one home hub for a passkey guardian, opened by the
/// frontend in the system browser.
#[tauri::command]
pub(crate) fn recovery_passkey_page(
    factor_id: String,
    index: usize,
) -> Result<Option<String>, String> {
    let a = current()?;
    Ok(a.passkey_pages(&factor_id)
        .map_err(sdk_err)?
        .into_iter()
        .nth(index))
}

#[tauri::command]
pub(crate) async fn recovery_refresh(state: State<'_, AppState>) -> Result<AttemptView, String> {
    let a = current()?;
    let v = a.status(&call_opts(&state)).await.map_err(sdk_err)?;
    Ok(attempt_view(&a, Some(&v)))
}

#[derive(Serialize)]
pub(crate) struct ApprovalState {
    /// `open`, `answered` or `over`.
    state: &'static str,
    /// What the recovering device shows, to tell two requests apart.
    fingerprint: Option<String>,
}

/// Whether a request this user was asked to approve still runs. A hub that does
/// not answer is an error, never "over".
#[tauri::command]
pub(crate) async fn recovery_approval_state(
    hub_url: String,
    identity_id: String,
    request_id: String,
    factor_id: String,
    state: State<'_, AppState>,
) -> Result<ApprovalState, String> {
    let hub = trim(&hub_url);
    let over = ApprovalState {
        state: "over",
        fingerprint: None,
    };
    match wavvon_sdk::recovery::get_recovery_request(
        &hub,
        &identity_id,
        &request_id,
        &call_opts(&state),
    )
    .await
    {
        Ok(v) if v.state != wavvon_sdk::recovery::RequestState::Open => Ok(over),
        Ok(v) => Ok(ApprovalState {
            state: if v.proven_factor_ids.contains(&factor_id) {
                "answered"
            } else {
                "open"
            },
            fingerprint: Some(wavvon_sdk::pairing::device_fingerprint(
                &v.request.new_controller,
            )),
        }),
        Err(e) if crate::http::refused_status(&e) == Some(404) => Ok(over),
        Err(e) => Err(sdk_err(e)),
    }
}

/// Completes the recovery: this device becomes the master of the identity,
/// as an account of its own, with the post-recovery review pending.
#[tauri::command]
pub(crate) async fn recovery_complete(
    state: State<'_, AppState>,
) -> Result<crate::accounts::AccountSummary, String> {
    let a = current()?;
    let out = a
        .complete(None, &call_opts(&state))
        .await
        .map_err(sdk_err)?;
    let (summary, _) = crate::accounts::save_identity(&out.identity, None, true)?;
    let hubs = a.state().policy.home_hubs.iter();
    let hubs: Vec<_> = hubs
        .map(|h| (h.url.clone(), Some(h.hub_pubkey.clone())))
        .collect();
    crate::hub_session::keep_home_hubs(&summary.id, hubs).await?;
    save_attempt(None)?;
    Ok(summary)
}

#[tauri::command]
pub(crate) fn recovery_abandon(may_be_open: bool) -> Result<(), String> {
    if may_be_open {
        write_attempt(
            crate::accounts::recovery_given_up_path()?,
            Some(&current()?),
        )?;
    }
    save_attempt(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn factor(kind: FactorKind, admin_hub: Option<&str>, data: &[&str]) -> Factor {
        Factor {
            factor_id: format!("{kind:?}"),
            kind,
            admin_hub: admin_hub.map(str::to_string),
            public_data: data.iter().map(|d| d.to_string()).collect(),
        }
    }

    fn hub(key: &str) -> PolicyHub {
        PolicyHub {
            url: format!("https://{key}.example"),
            hub_pubkey: key.to_string(),
        }
    }

    #[test]
    fn a_held_friend_needs_its_acceptance_and_keeps_the_salt_the_policy_names() {
        let me = wavvon_sdk::Identity::create(Default::default())
            .unwrap()
            .identity_id();
        let friend = wavvon_sdk::Identity::create(Default::default()).unwrap();
        let acceptance = accept_guardian_role(&friend, &me, None).unwrap();
        let salt = "5".repeat(32);
        let row = serde_json::json!({
            "friend_id": friend.identity_id(), "salt": salt, "commitment": "", "friend_hubs": [],
            "accepted_at": 1, "acceptance": acceptance,
        });
        let held = held_friend(row.clone(), &me).unwrap();
        assert_eq!(held.guardian.salt, salt);
        let named = friend_factor("f", &held.guardian).unwrap().public_data;
        assert_eq!(named, [held.commitment]);
        assert!(held_friend(row.clone(), &friend.identity_id()).is_none());
        let mut old = row;
        old.as_object_mut().unwrap().remove("acceptance");
        assert!(held_friend(old, &me).is_none());
    }

    #[test]
    fn a_hub_leaving_takes_its_passkey_credential_and_admin_guardian_with_it() {
        let factors = vec![
            factor(FactorKind::Totp, None, &[]),
            factor(
                FactorKind::Passkey,
                None,
                &["a|rp|01|-7|aa", "b|rp|02|-7|bb"],
            ),
            factor(FactorKind::Admin, Some("a"), &[]),
        ];
        let kept = factors_for_hubs(factors.clone(), &[hub("b")]);
        assert_eq!(kept.len(), 2);
        assert_eq!(kept[1].public_data, vec!["b|rp|02|-7|bb".to_string()]);
        // A passkey with no credential left goes too.
        let kept = factors_for_hubs(factors, &[hub("c")]);
        assert_eq!(
            kept.iter().map(|f| f.kind).collect::<Vec<_>>(),
            vec![FactorKind::Totp]
        );
    }
}
