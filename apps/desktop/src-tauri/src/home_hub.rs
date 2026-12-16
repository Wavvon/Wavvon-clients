use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use wavvon_sdk::home_hub::{
    build_home_hub_list, ensure_home_hub_designation, get_home_hub_designation,
    put_home_hub_designation,
};
use wavvon_sdk::master::{master_public_key, master_seed_from_entropy};
use wavvon_sdk::HubCallOptions;

use crate::http::hub_call_opts;
use crate::identity::HomeHubList;

fn home_hub_list_path() -> Result<PathBuf, String> {
    crate::accounts::active_home_hub_list_path()
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub(crate) fn read_cached_designation() -> Option<HomeHubList> {
    let path = home_hub_list_path().ok()?;
    if !path.exists() {
        return None;
    }
    let text = std::fs::read_to_string(&path).ok()?;
    serde_json::from_str(&text).ok()
}

fn write_cached_designation(designation: &HomeHubList) -> Result<(), String> {
    let path = home_hub_list_path()?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("mkdir: {e}"))?;
    }
    let text = serde_json::to_string_pretty(designation).map_err(|e| e.to_string())?;
    std::fs::write(&path, text).map_err(|e| format!("write: {e}"))
}

/// The highest sequence any of these hubs already holds for this identity. A
/// restored or second device has no cache, and a hub refuses a sequence that
/// does not exceed its own (409), so signing blind with 1 never lands. A hub
/// that cannot be asked counts as 0: the worst outcome is a 409, never an
/// overwrite.
async fn highest_published_sequence(
    urls: &[String],
    master_pubkey: &str,
    opts: &HubCallOptions,
) -> u64 {
    let mut highest = 0;
    for url in urls {
        if let Ok(Some(list)) = get_home_hub_designation(url, master_pubkey, opts).await {
            highest = highest.max(list.sequence);
        }
    }
    highest
}

#[derive(serde::Serialize)]
pub struct SetHomeHubListResult {
    pub designation: HomeHubList,
    pub posted_count: usize,
    pub failures: Vec<HomeHubFailure>,
}

#[derive(serde::Serialize)]
pub struct HomeHubFailure {
    pub url: String,
    pub error: String,
}

/// Sign a new HomeHubList for the given URLs and POST it to each. The
/// cached designation is updated only if at least one hub accepted.
#[tauri::command]
pub async fn set_home_hub_list(urls: Vec<String>) -> Result<SetHomeHubListResult, String> {
    if urls.is_empty() {
        return Err("Home hub list must contain at least one URL".to_string());
    }
    if crate::pairing::load_paired_identity().is_some() {
        return Err("A paired device cannot sign a home hub list".to_string());
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("HTTP client: {e}"))?;
    let opts = hub_call_opts(&client);
    let entropy = crate::identity::active_seed().map_err(|e| e.to_string())?;
    let master_seed = master_seed_from_entropy(&entropy).map_err(|e| e.to_string())?;
    let master_pubkey = master_public_key(&entropy).map_err(|e| e.to_string())?;

    // One above the highest of the cached designation and what the hubs hold.
    let known = highest_published_sequence(&urls, &master_pubkey, &opts).await;
    let sequence = read_cached_designation()
        .map(|d| d.sequence)
        .unwrap_or(0)
        .max(known)
        .saturating_add(1);
    let designation = build_home_hub_list(&master_seed, urls, now_secs(), sequence);

    let mut posted_count = 0;
    let mut failures = Vec::new();
    for url in &designation.hubs {
        match put_home_hub_designation(url, &designation, &opts).await {
            Ok(()) => posted_count += 1,
            Err(e) => failures.push(HomeHubFailure {
                url: url.clone(),
                error: e.to_string(),
            }),
        }
    }

    if posted_count == 0 {
        let detail: Vec<String> = failures
            .iter()
            .map(|f| format!("{}: {}", f.url, f.error))
            .collect();
        return Err(format!(
            "No home hub accepted the designation. Failures: {}",
            detail.join("; ")
        ));
    }

    write_cached_designation(&designation)?;

    Ok(SetHomeHubListResult {
        designation,
        posted_count,
        failures,
    })
}

/// Read the locally-cached home hub designation. Returns None if no
/// designation has been written yet on this device.
#[tauri::command]
pub fn get_home_hub_list() -> Option<HomeHubList> {
    read_cached_designation()
}

fn own_master_pubkey() -> Option<String> {
    match crate::pairing::load_paired_identity() {
        Some(p) => Some(p.master_pubkey),
        None => crate::identity::active_seed()
            .ok()
            .and_then(|seed| master_public_key(&seed).ok()),
    }
}

/// The newest designation for `master_pubkey` that the hubs serve and that
/// verifies, or None when none of them holds a readable one. A hub that errors
/// (unreachable, or a list that does not verify) is skipped, so the caller
/// keeps its cache instead of reading the failure as "no designation".
async fn fetch_published(
    urls: &[String],
    master_pubkey: &str,
    opts: &HubCallOptions,
) -> Option<HomeHubList> {
    let mut best: Option<HomeHubList> = None;
    for url in urls {
        let Ok(Some(list)) = get_home_hub_designation(url, master_pubkey, opts).await else {
            continue;
        };
        if best.as_ref().is_none_or(|b| list.sequence > b.sequence) {
            best = Some(list);
        }
    }
    best
}

#[derive(serde::Serialize)]
pub struct HomeHubListView {
    pub list: Option<HomeHubList>,
    /// A paired device holds a subkey, which cannot sign a list.
    pub read_only: bool,
}

/// The home hub list as the hubs know it. A restored or paired device has no
/// cache, so reading only the cache showed it an empty list it would then
/// overwrite. Asks the joined hubs plus every hub the cache names, keeps the
/// newest verified list, and refreshes the cache with it.
#[tauri::command]
pub async fn fetch_home_hub_list(hub_urls: Vec<String>) -> Result<HomeHubListView, String> {
    let read_only = crate::pairing::load_paired_identity().is_some();
    let cached = read_cached_designation();
    let Some(master_pubkey) = own_master_pubkey() else {
        return Ok(HomeHubListView {
            list: cached,
            read_only,
        });
    };
    let mut urls = hub_urls;
    if let Some(c) = &cached {
        urls.extend(c.hubs.iter().cloned());
    }
    urls.sort();
    urls.dedup();

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("HTTP client: {e}"))?;
    let fetched = fetch_published(&urls, &master_pubkey, &hub_call_opts(&client)).await;

    let list = match (cached, fetched) {
        (Some(c), Some(f)) if f.sequence > c.sequence => {
            write_cached_designation(&f)?;
            Some(f)
        }
        (None, Some(f)) => {
            write_cached_designation(&f)?;
            Some(f)
        }
        (c, f) => c.or(f),
    };
    Ok(HomeHubListView { list, read_only })
}

/// The first hub an identity signs in to becomes its home hub.
///
/// Personal-axis state — the prefs blob, the DM inbox — needs a published list
/// to live in, and a list only ever created by hand in the Home Hubs screen
/// stays empty for almost everyone. Then no hub can resolve where to deliver a
/// DM, and fan-out and mirroring skip the identity in silence.
///
/// Only for an identity that has **no list at all**. A paired device is
/// skipped (a subkey cannot sign a `HomeHubList`), and so is a device that
/// already holds one locally — joining a hub that has not seen your list yet
/// is not a reason to replace it.
///
/// That second guard is load-bearing, not defensive. `set_home_hub_list` signs
/// with `cached sequence + 1`, and consumers take the highest sequence, so
/// publishing a single-hub list from here would *win* against the user's real
/// one everywhere — turning "I joined another hub" into "my home hub list was
/// silently reset to that hub". The SDK's `ensure_home_hub_designation`
/// publishes only on a definite 404, which means only that this hub has not
/// seen the designation; a 200, a transient failure or a list that does not
/// verify all leave it alone.
///
/// Best-effort by design — a hub too old to serve designations, or simply
/// unreachable, must not fail a join.
pub(crate) async fn ensure_designation(hub_url: &str, client: &reqwest::Client) {
    if crate::pairing::load_paired_identity().is_some() {
        return;
    }
    if read_cached_designation().is_some() {
        return;
    }
    let Ok(entropy) = crate::identity::active_seed() else {
        return;
    };
    if let Ok(Some(list)) =
        ensure_home_hub_designation(hub_url, &entropy, now_secs(), &hub_call_opts(client)).await
    {
        let _ = write_cached_designation(&list);
    }
}
