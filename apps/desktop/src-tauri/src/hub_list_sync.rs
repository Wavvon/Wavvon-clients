//! The list of joined hubs, shared by a person's devices through the synced
//! settings under the key web uses (apps/web `syncedSettings.ts`). Without it a
//! linked desktop knows only the home hubs, and a card saved for all hubs
//! leaves the others behind.

use serde_json::{json, Value};
use tauri::{AppHandle, State};

use crate::hub_session::{connect_saved_hub, list_hubs, remove_hub, UnreachableHub};
use crate::local_store::{load_saved_hubs, save_hubs_list};
use crate::state::AppState;
use crate::types::{HubInfo, SavedHub};

const SAVED_HUBS_SETTING: &str = "wavvon:saved_hubs";

#[derive(serde::Serialize)]
pub(crate) struct HubListSync {
    /// Whether this device's list changed.
    changed: bool,
    hubs: Vec<HubInfo>,
    unreachable: Vec<UnreachableHub>,
}

fn id_of(hub: &Value) -> &str {
    hub["hub_id"].as_str().unwrap_or_default()
}

fn has(list: &[Value], id: &str) -> bool {
    list.iter().any(|h| id_of(h) == id)
}

/// The same three-way merge as web's `mergeSavedHubs`. `synced` is what the
/// shared list held when this device last agreed with it: a hub here and not
/// there was joined here since, unless it was in `synced`, in which case
/// another device removed it; and the other way round for a hub missing here.
fn merge(local: &[Value], remote: &[Value], synced: Option<&[String]>) -> Vec<Value> {
    let seen = |id: &str| synced.is_some_and(|s| s.iter().any(|x| x == id));
    let mut merged: Vec<Value> = remote
        .iter()
        .filter(|h| has(local, id_of(h)) || !seen(id_of(h)))
        .cloned()
        .collect();
    merged.extend(
        local
            .iter()
            .filter(|h| !has(remote, id_of(h)) && !seen(id_of(h)))
            .cloned(),
    );
    merged
}

fn as_shared(hub: &SavedHub) -> Value {
    json!({
        "hub_id": hub.hub_id,
        "hub_name": hub.hub_name,
        "hub_url": hub.hub_url,
        "hub_icon": null,
        "remember_token": true,
    })
}

fn read_synced() -> Option<Vec<String>> {
    let path = crate::accounts::active_synced_hubs_path().ok()?;
    serde_json::from_str(&std::fs::read_to_string(path).ok()?).ok()
}

fn write_synced(list: &[Value]) -> Result<(), String> {
    let ids: Vec<&str> = list.iter().map(id_of).collect();
    let text = serde_json::to_string(&ids).map_err(|e| e.to_string())?;
    std::fs::write(crate::accounts::active_synced_hubs_path()?, text).map_err(|e| e.to_string())
}

/// Two at once would each read the list the other is changing.
static SYNCING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// Brings here the hubs joined on another device, forgets those left there,
/// and tells the others what changed here.
#[tauri::command]
pub(crate) async fn sync_saved_hubs(
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<HubListSync, String> {
    let _one = SYNCING.lock().await;
    let account = crate::accounts::active_identity_id()?;
    let same_account = || crate::accounts::active_identity_id().is_ok_and(|now| now == account);

    let shared = crate::prefs_blob::pull_prefs_blob(&state)
        .await?
        .and_then(|c| c.settings)
        .and_then(|s| s.get(SAVED_HUBS_SETTING)?.as_str().map(str::to_owned));
    if !same_account() {
        return Err("the account was switched".to_string());
    }
    let remote: Option<Vec<Value>> = shared
        .map(|raw| serde_json::from_str(&raw))
        .transpose()
        .map_err(|e| format!("shared hub list: {e}"))?;

    let mut saved = load_saved_hubs();
    let local: Vec<Value> = saved.iter().map(as_shared).collect();
    // Nothing shared yet is not an empty list: no hub was left anywhere.
    let merged = match &remote {
        Some(remote) => merge(&local, remote, read_synced().as_deref()),
        None => local.clone(),
    };

    let gone: Vec<String> = saved
        .iter()
        .map(|h| h.hub_id.clone())
        .filter(|id| !has(&merged, id))
        .collect();
    let new: Vec<SavedHub> = merged
        .iter()
        .filter(|h| !has(&local, id_of(h)))
        .filter_map(|h| serde_json::from_value(h.clone()).ok())
        .collect();
    for id in &gone {
        remove_hub(id.clone(), state.clone())?;
    }
    saved.retain(|h| !gone.contains(&h.hub_id));
    saved.extend(new.iter().cloned());
    save_hubs_list(&saved)?;

    let ids = |l: &[Value]| l.iter().map(|h| id_of(h).to_owned()).collect::<Vec<_>>();
    let agreed = match &remote {
        Some(remote) if ids(remote) == ids(&merged) => remote,
        _ => {
            let raw = serde_json::to_string(&merged).map_err(|e| e.to_string())?;
            let told = crate::prefs_blob::push_setting(&state, SAVED_HUBS_SETTING, &raw).await;
            if !same_account() {
                return Err("the account was switched".to_string());
            }
            match (told, &remote) {
                (Ok(()), _) => &merged,
                (Err(e), Some(remote)) => {
                    eprintln!("[prefs] the hub list is still to be sent: {e}");
                    remote
                }
                (Err(e), None) => return Err(e),
            }
        }
    };
    write_synced(agreed)?;

    let mut unreachable = Vec::new();
    for hub in &new {
        if !same_account() {
            break;
        }
        if let Err(error) = connect_saved_hub(hub, &state, &app).await {
            unreachable.push(UnreachableHub::of(hub, error));
        }
    }
    Ok(HubListSync {
        changed: !gone.is_empty() || !new.is_empty(),
        hubs: list_hubs(state),
        unreachable,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hubs(ids: &str) -> Vec<Value> {
        ids.chars()
            .map(|c| json!({ "hub_id": c.to_string() }))
            .collect()
    }

    fn merged(local: &str, remote: &str, synced: Option<&str>) -> String {
        let synced: Option<Vec<String>> =
            synced.map(|s| s.chars().map(|c| c.to_string()).collect());
        merge(&hubs(local), &hubs(remote), synced.as_deref())
            .iter()
            .map(id_of)
            .collect()
    }

    #[test]
    fn a_hub_joined_on_either_device_is_kept() {
        assert_eq!(merged("a", "ab", None), "ab");
        assert_eq!(merged("ac", "ab", Some("a")), "abc");
        assert_eq!(merged("c", "ab", None), "abc");
    }

    #[test]
    fn a_hub_left_on_either_device_is_dropped() {
        assert_eq!(merged("ab", "a", Some("ab")), "a");
        assert_eq!(merged("a", "ab", Some("ab")), "a");
    }

    #[test]
    fn the_other_devices_fields_are_carried() {
        let remote = vec![json!({ "hub_id": "a", "hub_icon": "x", "capabilities": ["dms"] })];
        assert_eq!(merge(&hubs("a"), &remote, None), remote);
    }
}
