// Per-account storage: the desktop analogue of web's IndexedDB identity rows
// + `wavvon:acct:<id>:*` localStorage namespaces (decisions.md "Multi-account
// is device-local storage namespacing" + settings-ia.md §3).
//
// Layout under `~/.wavvon/`:
//   accounts.json        — registry: [{id, label, order, created_at, recovery_review}] + active_id
//   dropped_identities.json — labels of the accounts the identity-control
//                            upgrade dropped, read once by the first-run screen
//   accounts/<id>/        — one directory per account, <id> is the identity id
//                            (identity-control.md §3): stable across every
//                            transfer and recovery, the same id on web
//     identity_keys.json   — this device's keys as the SDK persists them
//                            (`IdentityKeyFile`): its subkey and cert, the
//                            control chain as last seen and, on the master
//                            device, the controller key. Secrets.
//     sdk_state/           — the SDK's key store: this install's device DM key,
//                            the pins of every identity and device seen,
//                            ratchet sessions, kept plaintexts (key_store.rs)
//     hubs.json             — saved/joined hub list
//     active_hub             — pointer to the last-selected hub
//     voice_gains.json      — per-peer voice volume overrides
//     blocked_users.json    — local cache of the synced DM block list
//     pinned_channels.json  — pinned-channel flags, keyed by hub/channel id
//     collapsed_categories.json — collapsed-category flags
//     notification_mutes.json  — per-hub/channel notify mode
//     unread.json           — unread counts, keyed by hub/channel id
//     default_profile.json  — the local default profile card
//     pending_history.json  — DM history the master sent at linking, imported
//                            once this device reaches its home hub
//     recovery_attempt.json — a recovery this device is running (kept at the
//                            base, see `recovery_attempt_path`, since it has no
//                            account yet)
//
// settings-ia.md §7 records which of local_store.rs's files stayed
// device-global on purpose (voice device/profile settings) vs moved here.
//
// Device-local only: this registry is never synced to a hub, never enters the
// prefs blob (same rule as web).

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;
use wavvon_sdk::Identity;

use crate::state::AppState;

const KEY_FILE: &str = "identity_keys.json";
const DROPPED_FILE: &str = "dropped_identities.json";

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub(crate) fn wavvon_dir() -> Result<PathBuf, String> {
    // An e2e harness drives the real app, so without a way to move this root
    // it would read and write the developer's own ~/.wavvon — its accounts,
    // its DM state. Empty means unset, matching how the hub reads
    // WAVVON_WEB_CLIENT.
    if let Ok(dir) = std::env::var("WAVVON_DESKTOP_HOME") {
        if !dir.is_empty() {
            return Ok(PathBuf::from(dir));
        }
    }
    let home = dirs::home_dir().ok_or("No home directory")?;
    Ok(home.join(".wavvon"))
}

#[derive(Serialize, Deserialize, Clone, Default)]
struct Registry {
    #[serde(default)]
    accounts: Vec<AccountEntry>,
    #[serde(default)]
    active_id: Option<String>,
}

#[derive(Serialize, Deserialize, Clone)]
struct AccountEntry {
    id: String,
    #[serde(default)]
    label: Option<String>,
    #[serde(default)]
    order: Option<u64>,
    #[serde(default)]
    created_at: u64,
    /// This device completed a recovery and the user has not yet signed a new
    /// recovery policy: the "regenerate the phrase, check the guardians"
    /// warning stays until they do (identity-control-ux.md §4).
    #[serde(default)]
    recovery_review: bool,
}

/// One account as reported to the frontend switcher.
#[derive(Serialize, Clone, Debug)]
pub struct AccountSummary {
    /// The identity id.
    pub id: String,
    pub label: Option<String>,
    pub order: u64,
    pub is_active: bool,
    /// "master" (this device holds the controller key) or "linked".
    pub kind: String,
    /// This device's name in the identity's device list.
    pub device_label: String,
    pub recovery_review: bool,
}

// ---------------------------------------------------------------------------
// Base-parameterized core logic — testable without touching the real home dir
// ---------------------------------------------------------------------------

fn registry_path_in(base: &Path) -> PathBuf {
    base.join("accounts.json")
}

fn account_dir_in(base: &Path, id: &str) -> PathBuf {
    base.join("accounts").join(id)
}

fn read_registry_in(base: &Path) -> Registry {
    std::fs::read_to_string(registry_path_in(base))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

/// The registry, with every account made before identity control dropped:
/// one with no SDK key file cannot be carried over (an identity is now a
/// stable id whose genesis key is gone), so it goes with its local data and
/// its label is kept for the notice on the first-run screen
/// (identity-control-rollout.md §1).
fn load_registry_in(base: &Path) -> Registry {
    let mut reg = read_registry_in(base);
    let (keep, drop): (Vec<_>, Vec<_>) = reg
        .accounts
        .into_iter()
        .partition(|a| account_dir_in(base, &a.id).join(KEY_FILE).exists());
    reg.accounts = keep;
    if drop.is_empty() {
        return reg;
    }
    let mut dropped = read_dropped_in(base).unwrap_or_default();
    for entry in &drop {
        dropped.push(entry.label.clone().unwrap_or_default());
        let _ = std::fs::remove_dir_all(account_dir_in(base, &entry.id));
    }
    if let Ok(json) = serde_json::to_string(&dropped) {
        let _ = std::fs::write(base.join(DROPPED_FILE), json);
    }
    if reg
        .active_id
        .as_ref()
        .is_some_and(|id| !reg.accounts.iter().any(|a| &a.id == id))
    {
        reg.active_id = None;
    }
    let _ = save_registry_in(base, &reg);
    reg
}

fn read_dropped_in(base: &Path) -> Option<Vec<String>> {
    let text = std::fs::read_to_string(base.join(DROPPED_FILE)).ok()?;
    serde_json::from_str(&text).ok()
}

fn take_dropped_in(base: &Path) -> Option<Vec<String>> {
    load_registry_in(base);
    let out = read_dropped_in(base)?;
    let _ = std::fs::remove_file(base.join(DROPPED_FILE));
    Some(out)
}

fn save_registry_in(base: &Path, reg: &Registry) -> Result<(), String> {
    std::fs::create_dir_all(base).map_err(|e| format!("mkdir: {e}"))?;
    let json = serde_json::to_string_pretty(reg).map_err(|e| e.to_string())?;
    std::fs::write(registry_path_in(base), json).map_err(|e| format!("write: {e}"))
}

fn next_order_in(reg: &Registry) -> u64 {
    reg.accounts
        .iter()
        .filter_map(|a| a.order)
        .max()
        .unwrap_or(0)
        + 1
}

/// Explicit order wins; unordered accounts (shouldn't happen post-creation,
/// but mirrors web's accountOrder.ts fallback) sort last by label/id.
fn sort_key(a: &AccountEntry) -> (u64, String) {
    match a.order {
        Some(o) => (o, String::new()),
        None => (
            u64::MAX,
            a.label
                .clone()
                .unwrap_or_else(|| a.id.clone())
                .to_lowercase(),
        ),
    }
}

fn sorted(mut entries: Vec<AccountEntry>) -> Vec<AccountEntry> {
    entries.sort_by(|a, b| sort_key(a).cmp(&sort_key(b)).then_with(|| a.id.cmp(&b.id)));
    entries
}

fn key_file_in(base: &Path, id: &str) -> Option<wavvon_sdk::IdentityKeyFile> {
    let text = std::fs::read_to_string(account_dir_in(base, id).join(KEY_FILE)).ok()?;
    serde_json::from_str(&text).ok()
}

fn to_summary(base: &Path, reg: &Registry, entry: &AccountEntry) -> AccountSummary {
    let file = key_file_in(base, &entry.id);
    AccountSummary {
        id: entry.id.clone(),
        label: entry.label.clone(),
        order: entry.order.unwrap_or(0),
        is_active: reg.active_id.as_deref() == Some(entry.id.as_str()),
        kind: if file
            .as_ref()
            .is_some_and(|f| f.controller_seed_hex.is_some())
        {
            "master"
        } else {
            "linked"
        }
        .to_string(),
        device_label: file.map(|f| f.device_label).unwrap_or_default(),
        recovery_review: entry.recovery_review,
    }
}

fn list_accounts_in(base: &Path) -> Vec<AccountSummary> {
    let reg = load_registry_in(base);
    sorted(reg.accounts.clone())
        .iter()
        .map(|a| to_summary(base, &reg, a))
        .collect()
}

/// An account directory holds DM state and this device's secret keys, so on
/// Unix only its owner may enter it. Applied on every lookup, which also
/// closes up a directory an older build created open.
fn create_private_dir(dir: &Path) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("mkdir: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700))
            .map_err(|e| format!("chmod: {e}"))?;
    }
    Ok(())
}

/// Directory for the active account. If nothing is active but exactly one
/// account is registered, that one is adopted (mirrors web's loadIdentity
/// fallback). With no account at all this deliberately does *not* create one:
/// the frontend's AccountRoot gates on `list_accounts()` being empty and drives
/// creation explicitly.
fn active_account_dir_in(base: &Path) -> Result<PathBuf, String> {
    let mut reg = load_registry_in(base);

    if let Some(id) = reg.active_id.clone() {
        if reg.accounts.iter().any(|a| a.id == id) {
            let dir = account_dir_in(base, &id);
            create_private_dir(&dir)?;
            return Ok(dir);
        }
    }

    if reg.accounts.len() == 1 {
        let id = reg.accounts[0].id.clone();
        reg.active_id = Some(id.clone());
        save_registry_in(base, &reg)?;
        let dir = account_dir_in(base, &id);
        create_private_dir(&dir)?;
        return Ok(dir);
    }

    Err("No active account selected".to_string())
}

fn active_id_in(base: &Path) -> Result<String, String> {
    let dir = active_account_dir_in(base)?;
    dir.file_name()
        .and_then(|n| n.to_str())
        .map(str::to_string)
        .ok_or_else(|| "No active account selected".to_string())
}

fn write_key_file(dir: &Path, identity: &Identity) -> Result<(), String> {
    let json = identity
        .to_json()
        .ok_or("a bare key is not an identity this app can keep")?;
    create_private_dir(dir)?;
    let path = dir.join(KEY_FILE);
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, json).map_err(|e| format!("write: {e}"))?;
    std::fs::rename(&tmp, &path).map_err(|e| format!("write: {e}"))
}

/// Every "bring an identity onto this device" path (create, link, recover)
/// ends here with the SDK's keys. An identity already on this device keeps
/// its entry (label, order) and takes the new keys: an install linked again
/// after a recovery has a new subkey for the same id. Returns whether the
/// account is new here.
fn save_identity_in(
    base: &Path,
    identity: &Identity,
    label: Option<String>,
    recovery_review: bool,
) -> Result<(AccountSummary, bool), String> {
    let id = identity.identity_id();
    if id.is_empty() {
        return Err("a bare key is not an identity this app can keep".into());
    }
    let mut reg = load_registry_in(base);
    write_key_file(&account_dir_in(base, &id), identity)?;
    let is_new = !reg.accounts.iter().any(|a| a.id == id);
    if is_new {
        let order = next_order_in(&reg);
        reg.accounts.push(AccountEntry {
            id: id.clone(),
            label: label.filter(|l| !l.trim().is_empty()),
            order: Some(order),
            created_at: now_secs(),
            recovery_review,
        });
    } else if recovery_review {
        if let Some(entry) = reg.accounts.iter_mut().find(|a| a.id == id) {
            entry.recovery_review = true;
        }
    }
    if reg.active_id.is_none() {
        reg.active_id = Some(id.clone());
    }
    save_registry_in(base, &reg)?;
    let entry = reg.accounts.iter().find(|a| a.id == id).unwrap().clone();
    Ok((to_summary(base, &reg, &entry), is_new))
}

fn set_recovery_review_in(base: &Path, id: &str, on: bool) -> Result<(), String> {
    let mut reg = load_registry_in(base);
    let entry = reg
        .accounts
        .iter_mut()
        .find(|a| a.id == id)
        .ok_or("Unknown account")?;
    entry.recovery_review = on;
    save_registry_in(base, &reg)
}

/// Creating an identity makes its keys and nothing else: no phrase, no home
/// hub, no recovery (identity-control-ux.md §1).
fn create_account_in(
    base: &Path,
    label: Option<String>,
    device_label: &str,
) -> Result<AccountSummary, String> {
    let identity = Identity::create(wavvon_sdk::CreateIdentityOptions {
        device_label: device_label.to_string(),
        ..Default::default()
    })
    .map_err(|e| e.to_string())?;
    save_identity_in(base, &identity, label, false).map(|(s, _)| s)
}

fn switch_account_in(base: &Path, id: &str) -> Result<AccountSummary, String> {
    let mut reg = load_registry_in(base);
    if !reg.accounts.iter().any(|a| a.id == id) {
        return Err("Unknown account".to_string());
    }
    if reg.active_id.as_deref() != Some(id) {
        reg.active_id = Some(id.to_string());
        save_registry_in(base, &reg)?;
    }
    let entry = reg.accounts.iter().find(|a| a.id == id).unwrap().clone();
    Ok(to_summary(base, &reg, &entry))
}

fn remove_account_in(base: &Path, id: &str) -> Result<Option<String>, String> {
    let mut reg = load_registry_in(base);
    if !reg.accounts.iter().any(|a| a.id == id) {
        return Err("Unknown account".to_string());
    }
    let was_active = reg.active_id.as_deref() == Some(id);
    reg.accounts.retain(|a| a.id != id);
    if was_active {
        reg.active_id = sorted(reg.accounts.clone()).first().map(|a| a.id.clone());
    }
    save_registry_in(base, &reg)?;

    // Purge the whole per-account namespace: keys, DM state and every local
    // file must not outlive removal (decisions.md "Removing an account ...
    // purges its namespace").
    let dir = account_dir_in(base, id);
    let _ = std::fs::remove_dir_all(&dir);
    forget_live(id);

    Ok(reg.active_id.clone())
}

fn rename_account_in(base: &Path, id: &str, label: String) -> Result<AccountSummary, String> {
    let mut reg = load_registry_in(base);
    let trimmed = label.trim().to_string();
    {
        let entry = reg
            .accounts
            .iter_mut()
            .find(|a| a.id == id)
            .ok_or("Unknown account")?;
        entry.label = if trimmed.is_empty() {
            None
        } else {
            Some(trimmed)
        };
    }
    save_registry_in(base, &reg)?;
    let entry = reg.accounts.iter().find(|a| a.id == id).unwrap().clone();
    Ok(to_summary(base, &reg, &entry))
}

fn reorder_accounts_in(
    base: &Path,
    ids_in_order: &[String],
) -> Result<Vec<AccountSummary>, String> {
    let mut reg = load_registry_in(base);
    for (idx, id) in ids_in_order.iter().enumerate() {
        if let Some(entry) = reg.accounts.iter_mut().find(|a| &a.id == id) {
            entry.order = Some((idx + 1) as u64);
        }
    }
    save_registry_in(base, &reg)?;
    Ok(list_accounts_in(base))
}

// ---------------------------------------------------------------------------
// The live keys: one SDK `Identity` per account, shared by every hub client of
// the account, and written back to its key file whenever it changes (a chain
// adopted, the master role moving here or away, a blob key).
// ---------------------------------------------------------------------------

static LIVE: Mutex<Option<HashMap<String, Identity>>> = Mutex::new(None);

fn forget_live(id: &str) {
    if let Some(map) = LIVE.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
        map.remove(id);
    }
}

fn adopt_live(base: &Path, id: &str, identity: Identity) -> Identity {
    let dir = account_dir_in(base, id);
    identity.on_save(move |keys| {
        if dir.exists() {
            write_key_file(&dir, keys).map_err(std::io::Error::other)?;
        }
        Ok(())
    });
    LIVE.lock()
        .unwrap_or_else(|e| e.into_inner())
        .get_or_insert_with(HashMap::new)
        .insert(id.to_string(), identity.clone());
    identity
}

fn identity_of_in(base: &Path, id: &str) -> Result<Identity, String> {
    if let Some(found) = LIVE
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
        .and_then(|m| m.get(id).cloned())
    {
        return Ok(found);
    }
    let text = std::fs::read_to_string(account_dir_in(base, id).join(KEY_FILE))
        .map_err(|e| format!("read keys: {e}"))?;
    let identity = Identity::load_json(&text).map_err(|e| e.to_string())?;
    Ok(adopt_live(base, id, identity))
}

/// The active account's keys: what every hub client of it signs in with.
pub(crate) fn active_identity() -> Result<Identity, String> {
    let base = wavvon_dir()?;
    let id = active_id_in(&base)?;
    identity_of_in(&base, &id)
}

/// The active account's identity id.
pub(crate) fn active_identity_id() -> Result<String, String> {
    active_id_in(&wavvon_dir()?)
}

/// Brings `identity` onto this device (create, link, recover) and makes it
/// the live keys of its account.
pub(crate) fn save_identity(
    identity: &Identity,
    label: Option<String>,
    recovery_review: bool,
) -> Result<(AccountSummary, bool), String> {
    let base = wavvon_dir()?;
    let out = save_identity_in(&base, identity, label, recovery_review)?;
    adopt_live(&base, &out.0.id, identity.clone());
    Ok(out)
}

pub(crate) fn set_recovery_review(id: &str, on: bool) -> Result<(), String> {
    set_recovery_review_in(&wavvon_dir()?, id, on)
}

/// Whether the active account completed a recovery and awaits a new policy.
pub(crate) fn active_recovery_review() -> bool {
    let Ok(base) = wavvon_dir() else {
        return false;
    };
    let reg = load_registry_in(&base);
    let Some(id) = active_id_in(&base).ok() else {
        return false;
    };
    reg.accounts
        .iter()
        .find(|a| a.id == id)
        .is_some_and(|a| a.recovery_review)
}

// ---------------------------------------------------------------------------
// Production path helpers — everything below resolves against ~/.wavvon/
// ---------------------------------------------------------------------------

pub(crate) fn active_account_dir() -> Result<PathBuf, String> {
    active_account_dir_in(&wavvon_dir()?)
}

// local_store.rs's per-user files (settings-ia.md §7 fix): everything below
// backs a local_store.rs path helper of the same data. Voice device/profile
// settings deliberately stay out of this list — they stay device-global in
// local_store.rs's own path helpers, matching web's unscoped
// `wavvon.audio_profile`/PTT/device-id keys.

// Named because the archive restore writes them into an account that may
// not be the active one.
pub(crate) const SAVED_HUBS_FILE: &str = "hubs.json";
pub(crate) const VOICE_GAINS_FILE: &str = "voice_gains.json";

pub(crate) fn active_saved_hubs_path() -> Result<PathBuf, String> {
    Ok(active_account_dir()?.join(SAVED_HUBS_FILE))
}

/// The hub ids the shared list held when this device last agreed with it.
pub(crate) fn active_synced_hubs_path() -> Result<PathBuf, String> {
    Ok(active_account_dir()?.join("hubs_synced.json"))
}

pub(crate) fn active_selected_hub_path() -> Result<PathBuf, String> {
    Ok(active_account_dir()?.join("active_hub"))
}

pub(crate) fn active_voice_gains_path() -> Result<PathBuf, String> {
    Ok(active_account_dir()?.join(VOICE_GAINS_FILE))
}

pub(crate) fn active_blocked_users_path() -> Result<PathBuf, String> {
    Ok(blocked_users_path_in(&active_account_dir()?))
}

pub(crate) fn blocked_users_path_in(account_dir: &Path) -> PathBuf {
    account_dir.join("blocked_users.json")
}

pub(crate) fn active_pinned_channels_path() -> Result<PathBuf, String> {
    Ok(active_account_dir()?.join("pinned_channels.json"))
}

pub(crate) fn active_collapsed_categories_path() -> Result<PathBuf, String> {
    Ok(active_account_dir()?.join("collapsed_categories.json"))
}

pub(crate) fn active_notification_mutes_path() -> Result<PathBuf, String> {
    Ok(active_account_dir()?.join("notification_mutes.json"))
}

pub(crate) fn active_unread_state_path() -> Result<PathBuf, String> {
    Ok(active_account_dir()?.join("unread.json"))
}

pub(crate) fn active_whisper_optout_path() -> Result<PathBuf, String> {
    Ok(active_account_dir()?.join("whisper_optout.json"))
}

pub(crate) fn active_local_settings_path() -> Result<PathBuf, String> {
    Ok(active_account_dir()?.join("local_settings.json"))
}

/// The synced settings changed here that no home hub has taken yet.
pub(crate) fn active_unsent_settings_path() -> Result<PathBuf, String> {
    Ok(active_account_dir()?.join("unsent_settings.json"))
}

pub(crate) fn active_default_profile_path() -> Result<PathBuf, String> {
    Ok(active_account_dir()?.join("default_profile.json"))
}

/// The history the master handed over at linking, waiting to be imported.
pub(crate) fn pending_history_path(id: &str) -> Result<PathBuf, String> {
    Ok(account_dir_in(&wavvon_dir()?, id).join("pending_history.json"))
}

/// The recovery this device is running. It has no account until it completes,
/// so it lives beside the registry, one per device (as on web).
pub(crate) fn recovery_attempt_path() -> Result<PathBuf, String> {
    Ok(wavvon_dir()?.join("recovery_attempt.json"))
}

/// An attempt given up while its request may still be open.
pub(crate) fn recovery_given_up_path() -> Result<PathBuf, String> {
    Ok(wavvon_dir()?.join("recovery_attempt_given_up.json"))
}

/// Directory of a registered account, refusing an id the registry does not
/// hold — the id arrives from the renderer and becomes a path.
pub(crate) fn registered_account_dir(id: &str) -> Result<PathBuf, String> {
    let base = wavvon_dir()?;
    if !load_registry_in(&base).accounts.iter().any(|a| a.id == id) {
        return Err("Unknown account".to_string());
    }
    Ok(account_dir_in(&base, id))
}

pub(crate) fn account_label_for(id: &str) -> Result<Option<String>, String> {
    let reg = load_registry_in(&wavvon_dir()?);
    Ok(reg
        .accounts
        .iter()
        .find(|a| a.id == id)
        .and_then(|a| a.label.clone()))
}

/// Tears down live per-account handles the way web's resetHubSessions() does
/// before an account switch/removal: abort every connected hub's WebSocket
/// task and clear the active-hub pointer (both in-memory and on disk).
/// Session tokens live only in AppState.hubs (never written to disk), so
/// this abort is the whole of "purge session tokens" on the Rust side.
fn teardown_live_sessions(state: &State<'_, AppState>) {
    crate::identity_layer::stop();
    let drained: Vec<_> = state
        .hubs
        .lock()
        .unwrap()
        .drain()
        .map(|(_, s)| s.ws_task)
        .collect();
    for task in drained {
        task.abort();
    }
    for (_, visit) in state.visits.lock().unwrap().drain() {
        visit.end();
    }
    *state.active_hub.lock().unwrap() = None;
    crate::local_store::save_active_hub_id(None);

    // A joined voice call belongs to whichever hub session was just torn
    // down above — its stop_tx/ws_tx reference a connection that no longer
    // exists, so it must not linger in AppState across the switch.
    if let Some(session) = state.voice.lock().unwrap().take() {
        crate::voice_cmd::discard(session);
    }
}

// ---------------------------------------------------------------------------
// Tauri commands
// ---------------------------------------------------------------------------

#[tauri::command]
pub(crate) fn list_accounts() -> Result<Vec<AccountSummary>, String> {
    Ok(list_accounts_in(&wavvon_dir()?))
}

/// The labels of the accounts the identity-control upgrade dropped, once.
#[tauri::command]
pub(crate) fn take_dropped_identities() -> Result<Option<Vec<String>>, String> {
    Ok(take_dropped_in(&wavvon_dir()?))
}

#[tauri::command]
pub(crate) fn create_account(
    label: Option<String>,
    device_label: String,
) -> Result<AccountSummary, String> {
    create_account_in(&wavvon_dir()?, label, &device_label)
}

#[tauri::command]
pub(crate) fn switch_account(
    id: String,
    state: State<'_, AppState>,
) -> Result<AccountSummary, String> {
    let base = wavvon_dir()?;
    let reg = load_registry_in(&base);
    let is_switch = reg.active_id.as_deref() != Some(id.as_str());
    let summary = switch_account_in(&base, &id)?;
    if is_switch {
        // Teardown happens after the registry write succeeds so a failed
        // switch (unknown id) never tears down a working session.
        teardown_live_sessions(&state);
    }
    Ok(summary)
}

#[tauri::command]
pub(crate) fn remove_account(id: String, state: State<'_, AppState>) -> Result<(), String> {
    let base = wavvon_dir()?;
    let reg = load_registry_in(&base);
    let was_active = reg.active_id.as_deref() == Some(id.as_str());
    remove_account_in(&base, &id)?;
    if was_active {
        teardown_live_sessions(&state);
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn rename_account(id: String, label: String) -> Result<AccountSummary, String> {
    rename_account_in(&wavvon_dir()?, &id, label)
}

#[tauri::command]
pub(crate) fn reorder_accounts(ids_in_order: Vec<String>) -> Result<Vec<AccountSummary>, String> {
    reorder_accounts_in(&wavvon_dir()?, &ids_in_order)
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    /// Isolated scratch dir per test — never touches the real ~/.wavvon/.
    /// Cleaned up on drop so repeated test runs don't accumulate junk.
    struct TempBase(PathBuf);

    impl TempBase {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir()
                .join(format!("wavvon-accounts-test-{name}-{}", now_secs_nanos()));
            std::fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
    }

    impl Drop for TempBase {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn now_secs_nanos() -> u128 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    }

    #[cfg(unix)]
    #[test]
    fn an_account_dir_is_closed_to_other_users_even_if_created_open() {
        use std::os::unix::fs::PermissionsExt;
        let base = TempBase::new("private");
        let dir = base.0.join("acct");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o755)).unwrap();
        create_private_dir(&dir).unwrap();
        let mode = std::fs::metadata(&dir).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o700);
    }

    #[test]
    fn a_created_identity_is_its_own_master_and_keyed_by_its_identity_id() {
        let base = TempBase::new("create");
        let a = create_account_in(&base.0, Some("Laptop".into()), "Desktop").unwrap();
        assert_eq!(a.id.len(), 64);
        assert_eq!(a.kind, "master");
        assert_eq!(a.device_label, "Desktop");
        assert!(a.is_active);
        let loaded = identity_of_in(&base.0, &a.id).unwrap();
        assert_eq!(loaded.identity_id(), a.id);
        assert!(loaded.is_master());
    }

    // identity-control-rollout.md §1: an account made before identity control
    // has no SDK key file and cannot be carried over. It goes, with its local
    // data, and its label is said once.
    #[test]
    fn an_old_account_is_dropped_and_its_label_said_once() {
        let base = TempBase::new("upgrade");
        let kept = create_account_in(&base.0, None, "Desktop").unwrap();
        let mut reg = read_registry_in(&base.0);
        reg.accounts.push(AccountEntry {
            id: "ab".repeat(32),
            label: Some("Old one".into()),
            order: Some(9),
            created_at: 0,
            recovery_review: false,
        });
        reg.active_id = Some("ab".repeat(32));
        save_registry_in(&base.0, &reg).unwrap();
        let old_dir = account_dir_in(&base.0, &"ab".repeat(32));
        std::fs::create_dir_all(&old_dir).unwrap();
        std::fs::write(old_dir.join("identity.json"), "{}").unwrap();

        let listed = list_accounts_in(&base.0);
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].id, kept.id);
        assert!(!old_dir.exists());
        assert_eq!(take_dropped_in(&base.0), Some(vec!["Old one".to_string()]));
        assert_eq!(take_dropped_in(&base.0), None);
        // The stale active pointer fell back to the one account left.
        assert!(active_account_dir_in(&base.0).is_ok());
    }

    #[test]
    fn the_same_identity_saved_again_keeps_its_entry_and_takes_the_new_keys() {
        let base = TempBase::new("resave");
        let identity = Identity::create(wavvon_sdk::CreateIdentityOptions {
            device_label: "A".into(),
            ..Default::default()
        })
        .unwrap();
        let (first, new) = save_identity_in(&base.0, &identity, Some("Me".into()), false).unwrap();
        assert!(new);
        let (again, new) =
            save_identity_in(&base.0, &identity, Some("Other".into()), true).unwrap();
        assert!(!new);
        assert_eq!(again.id, first.id);
        assert_eq!(again.label.as_deref(), Some("Me"));
        assert!(again.recovery_review);
        set_recovery_review_in(&base.0, &first.id, false).unwrap();
        assert!(!list_accounts_in(&base.0)[0].recovery_review);
    }

    #[test]
    fn create_switch_remove_purge_roundtrip() {
        let base = TempBase::new("roundtrip");

        assert!(list_accounts_in(&base.0).is_empty());

        let a = create_account_in(&base.0, Some("Laptop".to_string()), "D").expect("create a");
        assert!(a.is_active);
        assert_eq!(a.label.as_deref(), Some("Laptop"));

        let b = create_account_in(&base.0, Some("Phone".to_string()), "D").expect("create b");
        assert!(!b.is_active);

        let switched = switch_account_in(&base.0, &b.id).expect("switch to b");
        assert!(switched.is_active);
        let listed = list_accounts_in(&base.0);
        assert!(!listed.iter().find(|s| s.id == a.id).unwrap().is_active);
        assert!(listed.iter().find(|s| s.id == b.id).unwrap().is_active);

        let b_dir = account_dir_in(&base.0, &b.id);
        assert!(b_dir.join(KEY_FILE).exists());
        std::fs::create_dir_all(b_dir.join("sdk_state")).unwrap();

        let new_active = remove_account_in(&base.0, &b.id).expect("remove b");
        assert_eq!(new_active.as_deref(), Some(a.id.as_str()));
        assert!(!b_dir.exists());

        let listed = list_accounts_in(&base.0);
        assert_eq!(listed.len(), 1);
        assert!(listed[0].is_active);

        remove_account_in(&base.0, &a.id).expect("remove a");
        assert!(list_accounts_in(&base.0).is_empty());
    }

    #[test]
    fn rename_and_reorder_round_trip() {
        let base = TempBase::new("rename-reorder");
        let a = create_account_in(&base.0, None, "D").unwrap();
        let b = create_account_in(&base.0, None, "D").unwrap();

        let renamed = rename_account_in(&base.0, &a.id, "  Main  ".to_string()).unwrap();
        assert_eq!(renamed.label.as_deref(), Some("Main"));

        let cleared = rename_account_in(&base.0, &a.id, "   ".to_string()).unwrap();
        assert_eq!(cleared.label, None);

        let reordered = reorder_accounts_in(&base.0, &[b.id.clone(), a.id.clone()]).unwrap();
        assert_eq!(reordered[0].id, b.id);
        assert_eq!(reordered[1].id, a.id);
    }

    #[test]
    fn local_store_files_are_isolated_per_account_and_purged_on_remove() {
        let base = TempBase::new("local-store-isolation");
        let a = create_account_in(&base.0, Some("A".to_string()), "D").expect("create a");
        let b = create_account_in(&base.0, Some("B".to_string()), "D").expect("create b");

        switch_account_in(&base.0, &a.id).expect("switch to a");
        let dir_a = active_account_dir_in(&base.0).expect("active dir a");
        std::fs::write(dir_a.join("pinned_channels.json"), r#"{"scope":"a"}"#).unwrap();

        switch_account_in(&base.0, &b.id).expect("switch to b");
        let dir_b = active_account_dir_in(&base.0).expect("active dir b");
        std::fs::write(dir_b.join("pinned_channels.json"), r#"{"scope":"b"}"#).unwrap();

        assert_ne!(dir_a, dir_b);
        remove_account_in(&base.0, &b.id).expect("remove b");
        assert!(!dir_b.join("pinned_channels.json").exists());
        assert!(dir_a.join("pinned_channels.json").exists());
    }

    #[test]
    fn active_account_dir_errors_when_no_accounts_exist() {
        let base = TempBase::new("no-accounts");
        assert!(list_accounts_in(&base.0).is_empty());
        assert!(active_account_dir_in(&base.0).is_err());
        assert!(!base.0.join("accounts").exists());
    }
}
