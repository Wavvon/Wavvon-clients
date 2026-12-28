//! The identity as every screen reads it (identity-control-ux.md §1-§6): the
//! home hubs the user chose, the control chain, the device layer on the home
//! hub connection, and what the status store of the frontend is built from.
//! The web client does the same in `platform/identityStatus.ts` and
//! `platform/commands/identity.ts`; the protocol is the SDK's.
//!
//! Nothing here chooses a home hub. An identity has one only once the user
//! picks it; until then DMs, linking, synced preferences and recovery say
//! "Choose a home hub first" (`NO_HOME_HUB`).

use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};
use wavvon_sdk::recovery::{get_recovery_policy, list_recovery_requests, RequestState};
use wavvon_sdk::{Client, DeviceEvent, Devices, HubCallOptions, Identity};

use crate::state::AppState;

/// The error text for "this identity has no home hub": the frontend shows
/// "Choose a home hub first" for it.
pub(crate) const NO_HOME_HUB: &str = "no_home_hub";
/// The identity has home hubs, but this client is signed in to none of them.
pub(crate) const NOT_ON_HOME_HUB: &str = "not_on_home_hub";

pub(crate) fn trim(u: &str) -> String {
    u.trim().trim_end_matches('/').to_string()
}

pub(crate) fn call_opts(state: &AppState) -> HubCallOptions {
    crate::http::hub_call_opts(&state.http_client)
}

/// How long a hub that did not answer is passed over before it is asked again.
const DOWN_FOR: std::time::Duration = std::time::Duration::from_secs(30);

/// Hubs that did not answer `/info`, and when.
static DOWN: Mutex<Vec<(String, std::time::Instant)>> = Mutex::new(Vec::new());

pub(crate) fn marked_down(hub: &str) -> bool {
    let mut down = DOWN.lock().unwrap_or_else(|e| e.into_inner());
    down.retain(|(_, at)| at.elapsed() < DOWN_FOR);
    down.iter().any(|(h, _)| h == hub)
}

/// `hubs` without those just found down, or all of them when every one
/// was: a hub that did not answer is not asked again for `DOWN_FOR`, so a
/// step across the home hubs costs nothing for it (on Windows a refused
/// connection takes about two seconds, and the steps run one after another).
pub(crate) fn not_down(hubs: &[String]) -> Vec<String> {
    let up: Vec<String> = hubs
        .iter()
        .filter(|h| !marked_down(&trim(h)))
        .cloned()
        .collect();
    if up.is_empty() {
        hubs.to_vec()
    } else {
        up
    }
}

/// How to call `hubs`: one try per hub while one of them was just found
/// down, so a home hub that is off costs a refused connection, not a run of
/// retries, to every step that asks them all. A failure is still a failure,
/// never an empty answer.
pub(crate) fn opts_for(state: &AppState, hubs: &[String]) -> wavvon_sdk::HubCallOptions {
    if hubs.iter().any(|h| marked_down(&trim(h))) {
        wavvon_sdk::HubCallOptions {
            retry: wavvon_sdk::retry::RetryPolicy {
                max_attempts: 1,
                ..Default::default()
            },
            ..call_opts(state)
        }
    } else {
        call_opts(state)
    }
}

/// `hubs` split into those answering `/info` now and the rest, both in the
/// list's order, all asked at once. A hub that did not answer is passed over
/// for half a minute, so a burst of calls does not wait on it each time
/// (having several home hubs is so that one down blocks nothing).
pub(crate) async fn answering(state: &AppState, hubs: &[String]) -> (Vec<String>, Vec<String>) {
    let hubs: Vec<String> = hubs.iter().map(|h| trim(h)).collect();
    let ask: Vec<String> = hubs.iter().filter(|h| !marked_down(h)).cloned().collect();
    // A probe: one try. On Windows a refused connection takes about two
    // seconds, and six tries with backoff kept a person waiting on a hub
    // that was simply down.
    let opts = wavvon_sdk::HubCallOptions {
        retry: wavvon_sdk::retry::RetryPolicy {
            max_attempts: 1,
            ..Default::default()
        },
        ..call_opts(state)
    };
    let opts = &opts;
    let answers = wavvon_sdk::from_every_hub(&ask, |h| async move {
        wavvon_sdk::hub_info(&h, opts).await.map(|_| ())
    })
    .await;
    let up: Vec<String> = answers
        .iter()
        .filter(|(_, r)| r.is_ok())
        .map(|(h, _)| h.clone())
        .collect();
    let mut down = DOWN.lock().unwrap_or_else(|e| e.into_inner());
    for (h, r) in &answers {
        if r.is_err() && !down.iter().any(|(d, _)| d == h) {
            down.push((h.clone(), std::time::Instant::now()));
        }
    }
    let rest = hubs.into_iter().filter(|h| !up.contains(h)).collect();
    (up, rest)
}

/// `hubs` with the ones answering `/info` now first.
pub(crate) async fn answering_first(state: &AppState, hubs: &[String]) -> Vec<String> {
    let (up, rest) = answering(state, hubs).await;
    up.into_iter().chain(rest).collect()
}

/// The SDK's refusals in the words the frontend matches on.
pub(crate) fn sdk_err(e: wavvon_sdk::Error) -> String {
    match e {
        wavvon_sdk::Error::NoHomeHub => NO_HOME_HUB.to_string(),
        other => crate::hub_api::sdk_error_text(&other),
    }
}

/// Every hub this account has a session on: where its chain and home hub list
/// can be read before any home hub is known.
pub(crate) fn session_hubs(state: &AppState) -> Vec<String> {
    let hubs = state.hubs.lock().unwrap();
    let mut out: Vec<String> = Vec::new();
    for s in hubs.values() {
        let u = trim(&s.hub_url);
        if !out.contains(&u) {
            out.push(u);
        }
    }
    out
}

/// Where this account's chain and home hub list can be read: the hubs it is
/// signed in to, else the saved ones, which answer that read without a session
/// (just after a start, or once they refuse this device).
fn known_hubs(state: &AppState) -> Vec<String> {
    let mut out = session_hubs(state);
    if out.is_empty() {
        for h in crate::local_store::load_saved_hubs() {
            let u = trim(&h.hub_url);
            if !out.contains(&u) {
                out.push(u);
            }
        }
    }
    out
}

/// The client of a session on `hub_url`, when this account has one.
pub(crate) fn client_on(state: &AppState, hub_url: &str) -> Option<Client> {
    let want = trim(hub_url);
    let hubs = state.hubs.lock().unwrap();
    hubs.values()
        .find(|s| trim(&s.hub_url) == want)
        .map(|s| s.client.clone())
}

// ---- home hubs (identity-control-ux.md §1-§3) ----

// The answer is the same for every screen and every DM call, and asking means
// a read per hub: kept until the user changes it or the chain moves.
static OWN_HOME_HUBS: Mutex<Option<(String, Vec<String>)>> = Mutex::new(None);

// Bumped on every save and reset. A read that started before one of them may
// end long after (a home hub that never answers holds it for its timeout and
// retries) and must not put back the list it read then.
static OWN_HOME_HUBS_GEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

pub(crate) fn reset_own_home_hubs() {
    let mut held = OWN_HOME_HUBS.lock().unwrap_or_else(|e| e.into_inner());
    OWN_HOME_HUBS_GEN.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    *held = None;
}

fn set_own_home_hubs(identity_id: &str, hubs: Vec<String>) {
    let mut held = OWN_HOME_HUBS.lock().unwrap_or_else(|e| e.into_inner());
    OWN_HOME_HUBS_GEN.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    *held = Some((identity_id.to_string(), hubs));
}

/// Keeps what a read found, unless the list was saved or reset since the read
/// started: then the newer answer stands and is returned instead.
fn keep_read_home_hubs(identity_id: &str, hubs: Vec<String>, started: u64) -> Vec<String> {
    let mut held = OWN_HOME_HUBS.lock().unwrap_or_else(|e| e.into_inner());
    if OWN_HOME_HUBS_GEN.load(std::sync::atomic::Ordering::SeqCst) != started {
        if let Some((who, newer)) = held.as_ref() {
            if who == identity_id {
                return newer.clone();
            }
        }
        return hubs;
    }
    *held = Some((identity_id.to_string(), hubs.clone()));
    hubs
}

/// The identity's own home hubs, read from every hub this account is on and
/// checked against its chain; empty when none holds a list. Errors when no hub
/// could be asked at all, which is "unknown", never "none".
pub(crate) async fn read_own_home_hubs(
    state: &AppState,
    fresh: bool,
) -> Result<Vec<String>, String> {
    let identity = crate::accounts::active_identity()?;
    let id = identity.identity_id();
    if !fresh {
        if let Some((held, hubs)) = OWN_HOME_HUBS
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .as_ref()
        {
            if *held == id {
                return Ok(hubs.clone());
            }
        }
    }
    let started = OWN_HOME_HUBS_GEN.load(std::sync::atomic::Ordering::SeqCst);
    let hubs = known_hubs(state);
    // A master on no hub at all cannot have chosen one: home hubs are picked
    // among joined hubs. A linked device always arrives with them, so for it
    // no hub to ask stays "unknown".
    if hubs.is_empty() && identity.is_master() {
        return Ok(Vec::new());
    }
    if hubs.is_empty() {
        return Err("no hub to ask".into());
    }
    let chain = identity.chain().ok_or("no identity")?;
    let hubs = not_down(&hubs);
    let list = wavvon_sdk::read_home_hubs(&hubs, &chain, &opts_for(state, &hubs))
        .await
        .map_err(sdk_err)?;
    let out: Vec<String> = list
        .map(|l| l.hubs.iter().map(|h| trim(h)).collect())
        .unwrap_or_default();
    Ok(keep_read_home_hubs(&id, out, started))
}

/// The SDK client of the home hub the device layer runs on, else of the
/// first connected home hub: devices, DMs and recovery run on it.
pub(crate) async fn home_hub_client(state: &AppState) -> Result<Client, String> {
    home_hub_client_and_url(state).await.map(|(c, _)| c)
}

/// `home_hub_client`, with the home hub's url.
pub(crate) async fn home_hub_client_and_url(state: &AppState) -> Result<(Client, String), String> {
    let running = LAYER
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
        .map(|l| l.hub_url.clone());
    let mut on = home_hubs_on(state).await?;
    if let Some(r) = running {
        if !marked_down(&r) {
            if let Some(i) = on.iter().position(|(_, u)| *u == r) {
                return Ok(on.swap_remove(i));
            }
        } else if on.first().is_some_and(|(_, u)| !marked_down(u)) {
            // The hub the layer runs on stopped answering and another home
            // hub answers: the layer moves there.
            move_layer();
        }
    }
    Ok(on.swap_remove(0))
}

/// The master signs the home hub list the user chose and writes it to every
/// hub in it (identity-control-ux.md §3 step 1). Each hub must have met the
/// identity, so only hubs this account is on can be chosen.
pub(crate) async fn choose_home_hubs(state: &AppState, urls: &[String]) -> Result<(), String> {
    let identity = crate::accounts::active_identity()?;
    let id = identity.identity_id();
    let mut previous = OWN_HOME_HUBS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
        .filter(|(held, _)| *held == id)
        .map(|(_, h)| h.clone())
        .unwrap_or_default();
    let joined = session_hubs(state);
    previous.extend(joined.iter().cloned());
    let urls: Vec<String> = urls.iter().map(|u| trim(u)).collect();
    // A hub must have met the identity to hold its list: one added by address
    // is joined first, and the list is not signed with a hub this client is not on.
    let unjoined: Vec<&str> = urls
        .iter()
        .filter(|u| !joined.contains(u))
        .map(String::as_str)
        .collect();
    if !unjoined.is_empty() {
        return Err(format!("join_first:{}", unjoined.join(", ")));
    }
    // The user waits on this: a hub that does not answer gets one retry, not
    // the six a background call gets, each cut short, and the others take
    // the list anyway. A list and a chain are small: a hub that is up answers
    // well inside the limit.
    let quick = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(3))
        .timeout(std::time::Duration::from_secs(3))
        .build()
        .unwrap_or_else(|_| state.http_client.clone());
    let opts = wavvon_sdk::HubCallOptions {
        http: Some(quick),
        retry: wavvon_sdk::retry::RetryPolicy {
            max_attempts: 2,
            ..Default::default()
        },
    };
    let out = wavvon_sdk::publish_home_hubs(&identity, &urls, &previous, &opts)
        .await
        .map_err(sdk_err)?;
    if out.fan_out.accepted.is_empty() {
        return Err(out
            .fan_out
            .failed
            .into_iter()
            .next()
            .map_or_else(|| "no hub took the list".to_string(), |(_, e)| sdk_err(e)));
    }
    set_own_home_hubs(&id, out.list.hubs.iter().map(|h| trim(h)).collect());
    Ok(())
}

static SHARING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static SHARE_WAITING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// `share_home_hubs` off the caller's path. Calls while one waits its turn
/// are covered by it.
pub(crate) fn spawn_share_home_hubs(app: &AppHandle) {
    use std::sync::atomic::Ordering;
    if SHARE_WAITING.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        use tauri::Manager;
        let _turn = SHARING.lock().await;
        SHARE_WAITING.store(false, Ordering::SeqCst);
        if let Err(e) = share_home_hubs(&app.state::<AppState>()).await {
            eprintln!("identity: the home hubs were not shared: {e}");
        }
    });
}

/// Tells every hub this account is on how to reach it: the newest signed home
/// hub list goes to each hub that holds an older one or none (home-hub.md,
/// "Designation propagation"). Posted as signed, so a linked device does it
/// too. With no home hub chosen there is nothing to send.
async fn share_home_hubs(state: &AppState) -> Result<(), String> {
    let identity = crate::accounts::active_identity()?;
    let chain = identity.chain().ok_or("no identity")?;
    let id = identity.identity_id();
    let members = session_hubs(state);
    if members.is_empty() {
        return Ok(());
    }
    let mut hubs = members.clone();
    if let Some((held, home)) = OWN_HOME_HUBS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
    {
        if *held == id {
            hubs.extend(home.iter().filter(|h| !members.contains(h)).cloned());
        }
    }
    let opts = opts_for(state, &hubs);
    let (id, chain, opts) = (&id, &chain, &opts);
    let answers = wavvon_sdk::from_every_hub(&hubs, |hub| async move {
        wavvon_sdk::home_hub::get_home_hub_designation(&hub, id, Some(chain), opts).await
    })
    .await;
    let Some(newest) = answers
        .iter()
        .filter_map(|(_, a)| a.as_ref().ok()?.as_ref())
        .max_by_key(|l| l.sequence)
        .cloned()
    else {
        return Ok(());
    };
    let behind: Vec<String> = answers
        .iter()
        .filter(|(hub, a)| members.contains(&trim(hub)) && is_behind(a, newest.sequence))
        .map(|(hub, _)| hub.clone())
        .collect();
    if behind.is_empty() {
        return Ok(());
    }
    let (records, list) = (&identity.control_chain(), &newest);
    wavvon_sdk::to_every_hub(&behind, |hub| async move {
        wavvon_sdk::post_control_chain(&hub, id, records, opts).await?;
        wavvon_sdk::home_hub::put_home_hub_designation(&hub, list, opts).await
    })
    .await;
    Ok(())
}

/// Whether a hub needs the list numbered `newest`. One that did not answer
/// gets it when it connects again; one that answered with a list not live
/// under the chain (an older era) is behind too.
fn is_behind(
    answer: &Result<Option<wavvon_identity::HomeHubList>, wavvon_sdk::Error>,
    newest: u64,
) -> bool {
    match answer {
        Ok(list) => list.as_ref().map_or(0, |l| l.sequence) < newest,
        Err(e) => matches!(e, wavvon_sdk::Error::Status { .. }),
    }
}

// ---- the chain (identity-control.md §6) ----

#[derive(Serialize, Default)]
pub(crate) struct ChainChangeView {
    changed: bool,
    transfer: bool,
    recovery: bool,
    became_master: bool,
    lost_master: bool,
    unlinked: bool,
}

/// Reads the chain from every home hub and hub this account is on, adopts the
/// longest valid one, and re-publishes it where a hub is behind.
pub(crate) async fn refresh_own_control(state: &AppState) -> Result<ChainChangeView, String> {
    let identity = crate::accounts::active_identity()?;
    let mut hubs = read_own_home_hubs(state, false).await.unwrap_or_default();
    for h in known_hubs(state) {
        if !hubs.contains(&h) {
            hubs.push(h);
        }
    }
    if hubs.is_empty() {
        return Ok(ChainChangeView::default());
    }
    let hubs = not_down(&hubs);
    let out = wavvon_sdk::refresh_control(&identity, &hubs, &opts_for(state, &hubs))
        .await
        .map_err(sdk_err)?;
    let c = out.change;
    let changed = c.verdict != wavvon_sdk::ChainVerdict::Same;
    if changed {
        reset_own_home_hubs();
    }
    Ok(ChainChangeView {
        changed,
        transfer: c.transfer,
        recovery: c.recovery,
        became_master: c.became_master,
        lost_master: c.lost_master,
        unlinked: c.unlinked,
    })
}

// ---- the device layer on the home hub connection ----

struct Layer {
    account_id: String,
    hub_url: String,
    devices: Devices,
    forward: tokio::task::JoinHandle<()>,
}

static LAYER: Mutex<Option<Layer>> = Mutex::new(None);

/// The app, kept at the layer's first start so the layer can move on its own.
static APP: std::sync::OnceLock<AppHandle> = std::sync::OnceLock::new();

/// Stops the layer and starts it again on a home hub that answers.
fn move_layer() {
    static MOVING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    let Some(app) = APP.get().cloned() else {
        return;
    };
    if MOVING.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        use tauri::Manager;
        stop();
        let state = app.state::<AppState>();
        if let Err(e) = start(&state, &app).await {
            eprintln!("identity: the device layer did not move: {e}");
        }
        MOVING.store(false, std::sync::atomic::Ordering::SeqCst);
    });
}

/// The device layer of the running account, while it runs.
pub(crate) fn devices() -> Option<Devices> {
    LAYER
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
        .map(|l| l.devices.clone())
}

pub(crate) fn stop() {
    if let Some(l) = LAYER.lock().unwrap_or_else(|e| e.into_inner()).take() {
        l.devices.stop();
        l.forward.abort();
    }
    reset_own_home_hubs();
}

/// One device notice, as the frontend's `onDeviceEvent` reads it (the shape of
/// the JS SDK's `DeviceEvent`, so both apps handle it the same way).
fn event_json(e: &DeviceEvent) -> serde_json::Value {
    use serde_json::json;
    use wavvon_sdk::device_keys::RemovedReason;
    match e {
        DeviceEvent::DeviceAdded {
            identity_id,
            own,
            record,
        } => {
            json!({ "type": "device_added", "identityId": identity_id, "own": own, "label": record.label })
        }
        DeviceEvent::DeviceRemoved {
            identity_id,
            own,
            label,
            reason,
            idle_days,
            ..
        } => json!({
            "type": "device_removed", "identityId": identity_id, "own": own, "label": label,
            "reason": match reason { RemovedReason::Retired => "retired", RemovedReason::Detached => "detached", RemovedReason::Gone => "gone" },
            "idleDays": idle_days,
        }),
        DeviceEvent::DeviceKeyChanged {
            identity_id,
            own,
            label,
            ..
        } => {
            json!({ "type": "device_key_changed", "identityId": identity_id, "own": own, "label": label })
        }
        DeviceEvent::IdentityChanged {
            identity_id,
            own,
            kind,
            vouched_by,
            ..
        } => json!({
            "type": "identity_changed", "identityId": identity_id, "own": own,
            "kind": match kind { wavvon_sdk::ControlMove::Transfer => "transfer", wavvon_sdk::ControlMove::Recovery => "recovery" },
            "vouchedBy": vouched_by,
        }),
        DeviceEvent::IdentityConflict { identity_id, .. } => {
            json!({ "type": "identity_conflict", "identityId": identity_id })
        }
        DeviceEvent::ControlBehind {
            identity_id,
            hub_url,
            ..
        } => json!({ "type": "control_behind", "identityId": identity_id, "hubUrl": hub_url }),
        DeviceEvent::DeviceDetached {
            idle_days,
            must_relink,
            ..
        } => {
            json!({ "type": "device_detached", "idleDays": idle_days, "mustRelink": must_relink })
        }
        DeviceEvent::DeviceIdleWarning {
            label, detaches_at, ..
        } => json!({ "type": "device_idle_warning", "label": label, "detachesAt": detaches_at }),
        DeviceEvent::DevicesChanged { identity_id } => {
            json!({ "type": "devices_changed", "identityId": identity_id })
        }
    }
}

/// Imports the history the master sent at linking, once this device reaches
/// its home hub, where its DM layer lives.
fn import_pending_history(account_id: &str, client: &Client) {
    let Ok(path) = crate::accounts::pending_history_path(account_id) else {
        return;
    };
    let Ok(text) = std::fs::read_to_string(&path) else {
        return;
    };
    let Ok(history) = serde_json::from_str::<Vec<wavvon_sdk::HistoryMessage>>(&text) else {
        return;
    };
    if crate::dm::dms_on(client).import_history(&history).is_ok() {
        let _ = std::fs::remove_file(path);
    }
}

/// Starts the SDK's device layer on the first connected home hub: publishes
/// this device's DM key, reports it as used, and follows device and chain
/// changes. Safe to call on every connect; with no home hub it does nothing
/// (DMs, linking and synced preferences then show the reason instead).
pub(crate) async fn start(state: &AppState, app: &AppHandle) -> Result<(), String> {
    let _ = APP.set(app.clone());
    let account_id = crate::accounts::active_identity_id()?;
    if LAYER
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
        .is_some_and(|l| l.account_id == account_id)
    {
        return Ok(());
    }
    if LAYER.lock().unwrap_or_else(|e| e.into_inner()).is_some() {
        stop();
    }
    // A linked device that gave itself up stays out until it is linked again
    // (a new link is a new subkey): starting would publish a fresh DM key
    // under the old subkey and seat it again (multi-device-dms-plan.md §2).
    let master = || crate::accounts::active_identity().is_ok_and(|i| i.is_master());
    if !master() && gave_itself_up() {
        return Ok(());
    }
    // A transfer or recovery while this device was closed: adopt the chain first.
    let _ = refresh_own_control(state).await;
    // The status read that follows says so.
    if crate::accounts::active_identity().is_ok_and(|i| is_cut_off(&i)) {
        return Ok(());
    }
    let is_master = master();
    let hubs = match home_hubs_on(state).await {
        Ok(h) => h,
        Err(_) => {
            if !is_master {
                check_detached_while_away(state, app).await;
            }
            return Ok(());
        }
    };
    // The first home hub may be the one that is down: the layer runs on the
    // first that answers, and tries again later if none does.
    let mut last = None;
    for (client, hub_url) in hubs {
        match run_on(app, &account_id, client, hub_url).await {
            Ok(()) => return Ok(()),
            Err(e) => last = Some(e),
        }
    }
    retry_later(app);
    Err(last.unwrap_or_else(|| NOT_ON_HOME_HUB.to_string()))
}

/// The home hubs this client has a session on, those answering first.
pub(crate) async fn home_hubs_on(state: &AppState) -> Result<Vec<(Client, String)>, String> {
    let hubs = read_own_home_hubs(state, false).await?;
    if hubs.is_empty() {
        return Err(NO_HOME_HUB.into());
    }
    let on: Vec<(Client, String)> = answering_first(state, &hubs)
        .await
        .iter()
        .filter_map(|u| client_on(state, u).map(|c| (c, u.clone())))
        .collect();
    if on.is_empty() {
        return Err(NOT_ON_HOME_HUB.into());
    }
    Ok(on)
}

/// Runs `start` again after a while, while the layer is still not running.
fn retry_later(app: &AppHandle) {
    static PENDING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    if PENDING.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(30)).await;
        PENDING.store(false, std::sync::atomic::Ordering::SeqCst);
        if LAYER.lock().unwrap_or_else(|e| e.into_inner()).is_some() {
            return;
        }
        use tauri::Manager;
        let state = app.state::<AppState>();
        if let Err(e) = start(&state, &app).await {
            eprintln!("identity: the device layer did not start: {e}");
        }
    });
}

/// Starts the device layer on one home hub. On failure nothing is left
/// running, so the next home hub, or a later try, starts clean.
async fn run_on(
    app: &AppHandle,
    account_id: &str,
    client: Client,
    hub_url: String,
) -> Result<(), String> {
    let account_id = account_id.to_string();
    let devices = client.devices();
    let mut rx = devices.subscribe();
    let emitter = app.clone();
    let own_devices = devices.clone();
    let own_id = account_id.clone();
    let own_hub = hub_url.clone();
    let forward = tokio::spawn(async move {
        loop {
            match rx.recv().await {
                Ok(e) => {
                    let _ = emitter.emit("identity-device-event", event_json(&e));
                    match &e {
                        DeviceEvent::DeviceAdded { own: true, .. } => {
                            spawn_duties(&emitter, &own_devices, &own_id, &own_hub)
                        }
                        DeviceEvent::DevicesChanged { identity_id } if *identity_id == own_id => {
                            spawn_duties(&emitter, &own_devices, &own_id, &own_hub)
                        }
                        DeviceEvent::DeviceDetached { must_relink, .. } => {
                            on_detached(&emitter, &own_devices, *must_relink)
                        }
                        _ => {}
                    }
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                Err(_) => return,
            }
        }
    });
    *LAYER.lock().unwrap_or_else(|e| e.into_inner()) = Some(Layer {
        account_id: account_id.clone(),
        hub_url: hub_url.clone(),
        devices: devices.clone(),
        forward,
    });
    import_pending_history(&account_id, &client);
    let started = devices.start().await;
    spawn_duties(app, &devices, &account_id, &hub_url);
    match started {
        Ok(_) | Err(wavvon_sdk::Error::DeviceDetached { .. }) => Ok(()),
        Err(e) => {
            if let Some(l) = LAYER.lock().unwrap_or_else(|e| e.into_inner()).take() {
                l.devices.stop();
                l.forward.abort();
            }
            Err(sdk_err(e))
        }
    }
}

static DUTIES_RUNNING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// The master's steps on its own list (device_duties.rs), one run at a time.
fn spawn_duties(app: &AppHandle, devices: &Devices, identity_id: &str, hub_url: &str) {
    use std::sync::atomic::Ordering;
    use tauri::Manager;
    if DUTIES_RUNNING.swap(true, Ordering::SeqCst) {
        return;
    }
    let (app, devices, identity_id, hub_url) = (
        app.clone(),
        devices.clone(),
        identity_id.to_string(),
        hub_url.to_string(),
    );
    tokio::spawn(async move {
        if let Ok(store) = crate::key_store::active() {
            let opts = call_opts(&app.state::<AppState>());
            let labels =
                crate::device_duties::run(&devices, &store, &identity_id, &hub_url, &opts).await;
            if !labels.is_empty() {
                let _ = app.emit(
                    "identity-device-event",
                    serde_json::json!({ "type": "devices_unlinked", "labels": labels }),
                );
            }
        }
        DUTIES_RUNNING.store(false, Ordering::SeqCst);
    });
}

/// Signed in to no home hub: maybe because they detached this device while it
/// was closed, which ends its sessions, so no socket will ever announce it. A
/// home hub this device had joined says so when asked for a session; the
/// device then retires as it would on the announcement. Never a hub it had not
/// joined: signing in there could seat it as a new member. Once per subkey.
/// The key-store marker of a linked device that gave itself up; per subkey,
/// so a device linked again (a new subkey) starts clean.
fn gave_up_key() -> Option<(std::sync::Arc<dyn wavvon_sdk::StateStore>, String)> {
    let creds = crate::auth_creds::load_active_credentials().ok()?;
    let store = crate::key_store::active().ok()?;
    Some((
        store,
        format!("client/detached-retired/{}", creds.subkey_pubkey()),
    ))
}

fn gave_itself_up() -> bool {
    gave_up_key().is_some_and(|(store, key)| store.get(&key).ok().flatten().is_some())
}

/// The chain no longer admits this device's cert: a recovery on another device
/// (or an unlink) ended it. The hubs close its sessions before any event can
/// reach it, so only the chain tells.
fn is_cut_off(identity: &wavvon_sdk::Identity) -> bool {
    identity
        .chain()
        .zip(identity.subkey_cert())
        .is_some_and(|(chain, cert)| chain.verify_cert(&cert).is_err())
}

fn mark_given_up() {
    if let Some((store, key)) = gave_up_key() {
        let _ = store.put(&key, b"1");
    }
}

/// Signed in to no home hub: maybe because they detached (or unlinked) this
/// device while it was closed, which also ends its sessions. Asked at the
/// home hubs when they are known, else at every hub this device had joined:
/// signing in anywhere else could seat it as a new member.
async fn check_detached_while_away(state: &AppState, app: &AppHandle) {
    let home = read_own_home_hubs(state, false).await.ok();
    let mut candidates: Vec<String> = Vec::new();
    for h in crate::local_store::load_saved_hubs() {
        let url = trim(&h.hub_url);
        let wanted = home
            .as_ref()
            .is_none_or(|hs| hs.iter().any(|x| trim(x) == url));
        if wanted && !candidates.contains(&url) {
            candidates.push(url);
        }
    }
    let (Ok(creds), Ok(store), Ok(id)) = (
        crate::auth_creds::load_active_credentials(),
        crate::key_store::active(),
        crate::accounts::active_identity_id(),
    ) else {
        return;
    };
    if gave_itself_up() {
        return;
    }
    for hub_url in candidates {
        match creds
            .authenticate(&hub_url, &state.http_client, Default::default())
            .await
        {
            Err(
                crate::auth_creds::LoginError::Refused(body)
                | crate::auth_creds::LoginError::Failed(body),
            ) if crate::device_duties::is_detached_refusal(&body) => {}
            _ => continue,
        }
        mark_given_up();
        let session = wavvon_sdk::AuthSession {
            token: String::new(),
            scope: "member".into(),
            canonical_pubkey: id.clone(),
        };
        // An unlinked device may be refused the retirement too; its DM key is
        // then never published again, since the layer no longer starts.
        if let Ok(client) = creds
            .adopt_session(&hub_url, session, None, store.clone())
            .await
        {
            if let Err(e) = client.devices().retire(None).await {
                eprintln!("[identity] could not retire this detached device: {e}");
            }
        }
        let _ = app.emit(
            "identity-device-event",
            serde_json::json!({ "type": "device_detached", "mustRelink": true }),
        );
        return;
    }
}

/// This device was told it is detached: it gives itself up with its own
/// signature, which also deletes its DM key. The master then publishes a fresh
/// device; any other device has to be linked again (the frontend's notice).
fn on_detached(app: &AppHandle, devices: &Devices, must_relink: bool) {
    let (app, devices) = (app.clone(), devices.clone());
    // Marked before the retirement goes out, so no restart in between
    // publishes a fresh key under this subkey.
    if must_relink {
        mark_given_up();
    }
    tokio::spawn(async move {
        if let Err(e) = devices.retire(None).await {
            eprintln!("[identity] could not retire this detached device: {e}");
        }
        stop();
        if !must_relink {
            use tauri::Manager;
            let state = app.state::<AppState>();
            let _ = start(&state, &app).await;
        }
    });
}

/// The socket's identity frames, from every hub session: the device layer
/// follows the ones it models, and the frontend's status store hears all of
/// them (web: `onIdentitySocketEvent`).
pub(crate) fn on_socket_event(app: &AppHandle, hub_id: &str, event: &wavvon_sdk::Event) {
    use wavvon_sdk::Event;
    let frame = match event {
        Event::DmDevicesChanged { master } => {
            serde_json::json!({ "type": "dm_devices_changed", "identity_id": master })
        }
        Event::IdentityControlChanged {
            identity_id,
            sequence,
        } => {
            serde_json::json!({ "type": "identity_control_changed", "identity_id": identity_id, "sequence": sequence })
        }
        Event::IdentityRecoveryRequested { identity_id, .. } => {
            serde_json::json!({ "type": "identity_recovery_requested", "identity_id": identity_id })
        }
        Event::RecoveryApprovalRequested {
            friend_id,
            identity_id,
            request_id,
            request_hash,
            factor_id,
            salt,
            running_hub_url,
            device_label,
            opened_at,
            ..
        } => serde_json::json!({
            "type": "recovery_approval_requested", "friend_id": friend_id, "identity_id": identity_id,
            "request_id": request_id, "request_hash": request_hash, "factor_id": factor_id,
            "salt": salt, "running_hub_url": running_hub_url, "device_label": device_label,
            "opened_at": opened_at,
        }),
        // Per hub: this user decides as that hub's admin guardian.
        Event::RecoveryAdminDecisionNeeded { request_hash, .. } => serde_json::json!({
            "type": "recovery_admin_decision_needed", "hub_id": hub_id,
            "request_hash": request_hash,
        }),
        _ => return,
    };
    if let Some(devices) = devices() {
        let event = event.clone();
        tokio::spawn(async move { devices.handle_event(&event).await });
    }
    let _ = app.emit("identity-socket-event", frame);
}

// ---- what the status store is built from ----

#[derive(Serialize)]
pub(crate) struct IdentityInfo {
    identity_id: String,
    is_master: bool,
    device_label: String,
    recovery_review: bool,
    /// This device holds the prefs-blob key: synced preferences can work.
    has_blob_key: bool,
}

fn info_of(identity: &Identity) -> IdentityInfo {
    IdentityInfo {
        identity_id: identity.identity_id(),
        is_master: identity.is_master(),
        device_label: identity.device_label(),
        recovery_review: crate::accounts::active_recovery_review(),
        has_blob_key: identity.blob_key().is_some(),
    }
}

#[derive(Serialize)]
pub(crate) struct RecoveryRequestOnHub {
    running_hub: String,
    #[serde(flatten)]
    view: wavvon_sdk::recovery::RecoveryRequestView,
    /// The guardians it is proven by, when they are not today's.
    policy: Option<wavvon_identity::RecoveryPolicy>,
}

/// Everything the status store reads from the hubs, in one go: the home hubs
/// (null while unknown), the newest policy (`policy_known` false while no home
/// hub answered), the home hubs that did not answer, the open recoveries, and
/// the master's device name on a linked device.
#[derive(Serialize)]
pub(crate) struct IdentityState {
    info: IdentityInfo,
    home_hubs: Option<Vec<String>>,
    policy_known: bool,
    policy: Option<wavvon_identity::RecoveryPolicy>,
    /// The control chain carries that policy: a recovery can use it.
    policy_carried: bool,
    unreachable: Vec<String>,
    /// Home hubs that answered with an older policy, or none (#1061).
    behind: Vec<String>,
    recoveries: Vec<RecoveryRequestOnHub>,
    master_label: Option<String>,
    /// This device was cut off and has to be linked again.
    cut_off: bool,
}

async fn read_state(state: &AppState) -> Result<IdentityState, String> {
    let _ = refresh_own_control(state).await;
    let identity = crate::accounts::active_identity()?;
    // Said on every read: the window may close before its notice is stored.
    let cut_off = is_cut_off(&identity) || (!identity.is_master() && gave_itself_up());
    if cut_off && !gave_itself_up() {
        mark_given_up();
        stop();
    }
    let id = identity.identity_id();
    let home_hubs = read_own_home_hubs(state, true).await.ok();
    let opts = opts_for(state, home_hubs.as_deref().unwrap_or_default());
    let mut policy: Option<wavvon_identity::RecoveryPolicy> = None;
    let mut policy_known = home_hubs.is_some();
    let mut unreachable = Vec::new();
    let mut seqs: Vec<(String, u64)> = Vec::new();
    let mut recoveries: Vec<RecoveryRequestOnHub> = Vec::new();
    if let Some(hubs) = home_hubs.as_ref().filter(|h| !h.is_empty()) {
        let mut answered = false;
        // One probe, all at once; a hub that does not answer is unreachable
        // for this read and is not asked again.
        let (up, down) = answering(state, hubs).await;
        unreachable.extend(down);
        let (id, opts) = (&id, &opts);
        let policies = wavvon_sdk::from_every_hub(&up, |hub| async move {
            get_recovery_policy(&hub, id, opts).await
        })
        .await;
        for (hub, answer) in policies {
            match answer {
                Ok(p) => {
                    answered = true;
                    seqs.push((trim(&hub), p.as_ref().map_or(0, |p| p.sequence)));
                    if let Some(p) = p {
                        if policy.as_ref().is_none_or(|b| p.sequence > b.sequence) {
                            policy = Some(p);
                        }
                    }
                }
                Err(_) => unreachable.push(hub),
            }
        }
        policy_known = answered;
        // Signed here and taken by no home hub yet: it is the current one, and
        // every hub that answered is behind.
        if answered && identity.is_master() {
            if let Some(kept) = crate::recovery::kept_policy(&identity) {
                if policy.as_ref().is_none_or(|p| kept.sequence > p.sequence) {
                    policy = Some(kept);
                }
            }
        }
        let reachable: Vec<String> = hubs
            .iter()
            .map(|h| trim(h))
            .filter(|h| !unreachable.contains(h))
            .collect();
        let lists = wavvon_sdk::from_every_hub(&reachable, |hub| async move {
            list_recovery_requests(&hub, id, opts).await
        })
        .await;
        for (hub, list) in lists {
            // Another home hub answers for the same requests.
            let Ok(list) = list else {
                continue;
            };
            let open: Vec<_> = list
                .into_iter()
                .filter(|v| {
                    v.state == RequestState::Open
                        && !recoveries
                            .iter()
                            .any(|r| r.view.request_hash == v.request_hash)
                })
                .collect();
            let before = if open.iter().any(|v| v.earlier) {
                wavvon_sdk::recovery::get_earlier_recovery_policies(&hub, id, opts)
                    .await
                    .unwrap_or_default()
            } else {
                Vec::new()
            };
            for v in open {
                let under = before
                    .iter()
                    .map(|e| &e.policy)
                    .find(|p| p.record_hash().is_ok_and(|h| h == v.request.policy_hash))
                    .cloned();
                // The hub that answered may only have a copy.
                let running_hub = under
                    .as_ref()
                    .or(policy.as_ref())
                    .and_then(|p| {
                        p.home_hubs
                            .iter()
                            .find(|h| h.hub_pubkey == v.request.running_hub)
                    })
                    .map_or_else(|| hub.clone(), |h| trim(&h.url));
                recoveries.push(RecoveryRequestOnHub {
                    running_hub,
                    view: v,
                    policy: under,
                });
            }
        }
    }
    let mut master_label = identity.is_master().then(|| identity.device_label());
    if !identity.is_master() && home_hubs.as_ref().is_some_and(|h| !h.is_empty()) {
        if let Ok(client) = home_hub_client(state).await {
            if let Ok(list) = client
                .devices()
                .list(&id, &wavvon_sdk::ListOptions::default())
                .await
            {
                master_label = list
                    .devices
                    .iter()
                    .find(|d| d.is_master)
                    .map(|d| d.record.label.clone());
            }
        }
    }
    let behind = policy
        .as_ref()
        .map(|p| {
            seqs.iter()
                .filter(|(h, seq)| {
                    *seq < p.sequence && p.home_hubs.iter().any(|n| trim(&n.url) == *h)
                })
                .map(|(h, _)| h.clone())
                .collect()
        })
        .unwrap_or_default();
    Ok(IdentityState {
        info: info_of(&identity),
        home_hubs,
        policy_known,
        policy_carried: policy.as_ref().is_some_and(|p| {
            identity
                .chain()
                .zip(p.record_hash().ok())
                .is_some_and(|(c, h)| c.anchors_policy(&h))
        }),
        policy,
        unreachable,
        behind,
        recoveries,
        master_label,
        cut_off,
    })
}

// ---- Tauri commands ----

#[tauri::command]
pub(crate) async fn identity_state(state: State<'_, AppState>) -> Result<IdentityState, String> {
    read_state(&state).await
}

#[tauri::command]
pub(crate) async fn identity_home_hubs(
    fresh: bool,
    state: State<'_, AppState>,
) -> Result<Vec<String>, String> {
    read_own_home_hubs(&state, fresh).await
}

#[tauri::command]
pub(crate) async fn identity_refresh_control(
    state: State<'_, AppState>,
) -> Result<ChainChangeView, String> {
    refresh_own_control(&state).await
}

#[tauri::command]
pub(crate) async fn identity_start_layer(
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<(), String> {
    start(&state, &app).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_hub_with_an_older_list_or_none_is_behind_and_a_silent_one_is_not() {
        let list = |sequence| wavvon_identity::HomeHubList {
            identity_id: "id".into(),
            control_seq: 0,
            hubs: vec!["https://a".into()],
            issued_at: 0,
            sequence,
            signature: String::new(),
        };
        assert!(is_behind(&Ok(None), 2));
        assert!(is_behind(&Ok(Some(list(1))), 2));
        assert!(!is_behind(&Ok(Some(list(2))), 2));
        assert!(!is_behind(
            &Err(wavvon_sdk::Error::Decode("cut short".into())),
            2
        ));
    }

    #[test]
    fn a_read_that_started_before_a_save_does_not_put_back_its_list() {
        let id = "a-read-started-before-a-save";
        let started = OWN_HOME_HUBS_GEN.load(std::sync::atomic::Ordering::SeqCst);
        set_own_home_hubs(id, vec!["https://c".into(), "https://b".into()]);
        let out = keep_read_home_hubs(id, Vec::new(), started);
        assert_eq!(out, vec!["https://c".to_string(), "https://b".to_string()]);
        let held = OWN_HOME_HUBS.lock().unwrap().clone();
        assert_eq!(held.map(|(_, h)| h.len()), Some(2));

        let started = OWN_HOME_HUBS_GEN.load(std::sync::atomic::Ordering::SeqCst);
        let out = keep_read_home_hubs(id, vec!["https://b".into()], started);
        assert_eq!(out, vec!["https://b".to_string()]);
    }
}
