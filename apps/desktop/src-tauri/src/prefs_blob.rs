// The hub-synced prefs blob. The protocol (envelope, AES-GCM layout, picking
// the highest verified version, the version race) is the Rust SDK's
// `wavvon_sdk::prefs_blob`; the key is the identity's blob key, which the
// master makes and pairing hands to every linked device, so any of them reads
// and writes. The blob lives on the home hubs and nowhere else: with none
// chosen there is no sync (identity-control-ux.md §1). What stays here is what
// only the desktop knows: which local files feed the blob, the highest version
// this account has seen, and the commands the UI calls.

use serde_json::{Map, Value};
use wavvon_sdk::prefs_blob::{
    get_prefs_blob, is_ended_era_prefs_blob, PrefsBlobContents, PrefsBlobSync, PrefsSnapshot,
    SavedSticker,
};
use wavvon_sdk::HubCallOptions;

use crate::identity_layer::{opts_for, read_own_home_hubs, NO_HOME_HUB};
use crate::state::AppState;

// ---- Hub I/O ----

/// The highest blob_version this account has read or written, kept locally so
/// a hub cannot replay an older signed blob: every one it ever stored verifies.
fn seen_version_path() -> Option<std::path::PathBuf> {
    crate::accounts::active_account_dir()
        .ok()
        .map(|d| d.join("prefs_blob_version.json"))
}

fn seen_version() -> u64 {
    seen_version_path()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| s.trim().parse().ok())
        .unwrap_or(0)
}

fn note_seen_version(version: u64) {
    if version > seen_version() {
        if let Some(p) = seen_version_path() {
            let _ = std::fs::write(p, version.to_string());
        }
    }
}

/// A snapshot older than one this account already saw is a replay.
fn refuse_replay(version: u64, floor: u64) -> Result<(), String> {
    if version < floor {
        return Err(format!(
            "the newest prefs blob the home hubs returned (version {version}) is older than one already seen (version {floor})"
        ));
    }
    Ok(())
}

/// The sync over the active identity and its home hubs. `None` when there is
/// nothing to sync with: no home hub chosen, or no blob key on this device.
async fn active_sync(state: &AppState) -> Result<Option<(PrefsBlobSync, Vec<String>)>, String> {
    let identity = crate::accounts::active_identity()?;
    if identity.blob_key().is_none() {
        return Ok(None);
    }
    let hubs = match read_own_home_hubs(state, false).await {
        Ok(h) if !h.is_empty() => h,
        Ok(_) => return Ok(None),
        Err(e) if e == NO_HOME_HUB => return Ok(None),
        Err(e) => return Err(e),
    };
    let hubs = crate::identity_layer::not_down(&hubs);
    let sync = PrefsBlobSync::new(identity, None, hubs.clone(), opts_for(state, &hubs))
        .map_err(|e| e.to_string())?;
    Ok(Some((sync, hubs)))
}

/// The SDK's pull answers `Ok(None)` for both "no blob anywhere" and "nothing
/// readable on the hubs that answered" (a blob that does not open, a hub down
/// next to one that 404s), and a caller that wrote on the second reading would
/// replace the user's settings with defaults. So `Ok(None)` is returned only
/// when every hub positively answered 404, or with a blob of an era a recovery
/// ended (its key is gone, nobody can read it), and this account never saw a
/// newer one; anything else without a snapshot is an `Err`.
async fn pull_checked(
    sync: &mut PrefsBlobSync,
    hubs: &[String],
    opts: &HubCallOptions,
) -> Result<Option<PrefsSnapshot>, String> {
    let floor = seen_version();
    let pulled = sync.pull().await.map_err(|e| e.to_string())?;
    // What follows, and a push after it, reads the active account's own files.
    if crate::accounts::active_identity_id()? != sync.identity_id() {
        return Err("the account was switched".into());
    }
    if let Some(snapshot) = pulled {
        refuse_replay(snapshot.version, floor)?;
        note_seen_version(snapshot.version);
        return Ok(Some(snapshot));
    }
    let id = sync.identity_id();
    let chain = crate::accounts::active_identity()?
        .chain()
        .filter(|c| c.identity_id() == id)
        .ok_or("the account was switched")?;
    let id = &id;
    let answers =
        wavvon_sdk::from_every_hub(
            hubs,
            |hub| async move { get_prefs_blob(&hub, id, opts).await },
        )
        .await;
    let mut ended = 0;
    for (_, answer) in &answers {
        match answer {
            Ok(None) => {}
            Ok(Some(blob)) if is_ended_era_prefs_blob(blob, &chain) => {
                ended = ended.max(blob.blob_version);
            }
            _ => return Err("no home hub answered with a current prefs blob".to_string()),
        }
    }
    if floor > ended {
        return Err("no home hub returned the prefs blob this account has already seen".into());
    }
    Ok(None)
}

/// One key of the generic settings map, set to a raw stored string.
pub type SettingEdit<'a> = (&'a str, &'a str);

/// What a push changes in the contents read from the hub; every field it does
/// not name (including ones this client has never heard of) is carried forward
/// by the SDK. `blocked` is None when the local list could not be read, so the
/// hub's copy is kept rather than replaced by an empty one.
fn apply_edit(
    contents: &mut PrefsBlobContents,
    blocked: Option<Vec<String>>,
    voice_settings: Value,
    stickers: Option<Vec<SavedSticker>>,
    setting: Option<SettingEdit>,
) {
    if let Some(blocked) = blocked {
        contents.blocked_users = blocked;
    }
    contents.voice_settings = voice_settings;
    if let Some(stickers) = stickers {
        contents.stickers = Some(stickers);
    }
    if let Some((key, value)) = setting {
        contents
            .settings
            .get_or_insert_with(Map::new)
            .insert(key.to_owned(), Value::String(value.to_owned()));
    }
}

/// Signs and PUTs the next blob to every home hub. `stickers` replaces the
/// collection when given; None keeps the one on the hub. `setting` sets one key
/// of the settings map. Returns whether at least one hub took it.
async fn push(
    sync: &mut PrefsBlobSync,
    hubs: &[String],
    opts: &HubCallOptions,
    stickers: Option<Vec<SavedSticker>>,
    setting: Option<SettingEdit<'_>>,
) -> Result<bool, String> {
    pull_checked(sync, hubs, opts).await?;
    let blocked = crate::local_store::load_blocked_users().ok();
    let voice = serde_json::to_value(crate::local_store::load_voice_settings())
        .map_err(|e| e.to_string())?;
    let accepted = sync
        .push(|c| apply_edit(c, blocked, voice, stickers, setting))
        .await
        .map_err(|e| e.to_string())?;
    if accepted && crate::accounts::active_identity_id()? == sync.identity_id() {
        note_seen_version(sync.version());
    }
    Ok(accepted)
}

/// The newest verified blob across the home hubs, decrypted, when there is
/// anything to sync with.
pub(crate) async fn pull_prefs_blob(state: &AppState) -> Result<Option<PrefsBlobContents>, String> {
    let Some((mut sync, hubs)) = active_sync(state).await? else {
        return Ok(None);
    };
    let opts = opts_for(state, &hubs);
    Ok(pull_checked(&mut sync, &hubs, &opts)
        .await?
        .map(|s| s.contents))
}

// ---- Saved-sticker collection ----

#[derive(serde::Serialize)]
pub(crate) struct StickerCollection {
    /// False while there is nothing to sync with (no home hub chosen yet).
    editable: bool,
    stickers: Vec<serde_json::Value>,
}

fn sticker_values(contents: Option<&PrefsBlobContents>) -> Result<Vec<serde_json::Value>, String> {
    contents
        .and_then(|c| c.stickers.as_ref())
        .map(|list| {
            list.iter()
                .map(|s| serde_json::to_value(s).map_err(|e| e.to_string()))
                .collect()
        })
        .unwrap_or_else(|| Ok(Vec::new()))
}

/// An unreachable hub is an error, never an empty list: a caller that read
/// "empty" for "could not ask" would save over the real collection.
#[tauri::command]
pub(crate) async fn sticker_collection_get(
    state: tauri::State<'_, AppState>,
) -> Result<StickerCollection, String> {
    let Some((mut sync, hubs)) = active_sync(&state).await? else {
        return Ok(StickerCollection {
            editable: false,
            stickers: Vec::new(),
        });
    };
    let snapshot = pull_checked(&mut sync, &hubs, &opts_for(&state, &hubs)).await?;
    Ok(StickerCollection {
        editable: true,
        stickers: sticker_values(snapshot.as_ref().map(|s| &s.contents))?,
    })
}

/// One edit applied to the list as the hub holds it right now, so a save from
/// another device in between is merged rather than overwritten.
fn apply_collection_op(
    mut list: Vec<serde_json::Value>,
    add: Option<serde_json::Value>,
    remove: Option<&str>,
) -> Vec<serde_json::Value> {
    let sha = |v: &serde_json::Value| v.get("sha256").and_then(|s| s.as_str()).map(str::to_owned);
    if let Some(sha256) = remove {
        list.retain(|v| sha(v).as_deref() != Some(sha256));
    }
    if let Some(entry) = add {
        if !list.iter().any(|v| sha(v) == sha(&entry)) {
            list.push(entry);
        }
    }
    list
}

#[tauri::command]
pub(crate) async fn sticker_collection_update(
    add: Option<serde_json::Value>,
    remove: Option<String>,
    state: tauri::State<'_, AppState>,
) -> Result<Vec<serde_json::Value>, String> {
    let (mut sync, hubs) = active_sync(&state).await?.ok_or(NO_HOME_HUB)?;
    let opts = opts_for(&state, &hubs);
    let snapshot = pull_checked(&mut sync, &hubs, &opts).await?;
    let current = sticker_values(snapshot.as_ref().map(|s| &s.contents))?;
    let next = apply_collection_op(current, add, remove.as_deref());
    let typed = next
        .iter()
        .map(|v| serde_json::from_value::<SavedSticker>(v.clone()))
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| format!("sticker entry: {e}"))?;
    if !push(&mut sync, &hubs, &opts, Some(typed), None).await? {
        return Err("no home hub accepted the collection".to_string());
    }
    Ok(next)
}

// ---- Synced settings (the generic map web shares) ----

/// One key of the synced settings map, as the newest blob holds it. None when
/// there is nothing to sync with or the key is unset; an unreachable hub is an
/// error, so the caller keeps its local value.
#[tauri::command]
pub(crate) async fn synced_setting_get(
    key: String,
    state: tauri::State<'_, AppState>,
) -> Result<Option<String>, String> {
    setting_get(&state, &key).await
}

pub(crate) async fn setting_get(state: &AppState, key: &str) -> Result<Option<String>, String> {
    let local = local_settings().remove(key);
    // Changed here and never arrived: it goes now, and an older value on the
    // hubs does not undo it.
    if let (Some(value), true) = (&local, unsent_settings().contains(key)) {
        if let Err(e) = push_setting(state, key, value).await {
            eprintln!("[prefs] {key} still to be sent: {e}");
        }
        return Ok(local);
    }
    let pulled = pull_prefs_blob(state).await;
    let synced = match pulled {
        Ok(blob) => blob
            .and_then(|c| c.settings)
            .and_then(|map| map.get(key)?.as_str().map(str::to_owned)),
        // Home hubs that do not answer: this device's copy, if it has one.
        Err(e) if local.is_none() => return Err(e),
        Err(_) => None,
    };
    Ok(synced.or(local))
}

/// This device's copy of the synced settings, per account: what an account
/// with no home hub reads back.
fn local_settings() -> std::collections::HashMap<String, String> {
    crate::accounts::active_local_settings_path()
        .ok()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn unsent_settings() -> std::collections::BTreeSet<String> {
    crate::accounts::active_unsent_settings_path()
        .ok()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn mark_unsent(key: &str, unsent: bool) -> Result<(), String> {
    let path = crate::accounts::active_unsent_settings_path()?;
    let mut keys = unsent_settings();
    let changed = if unsent {
        keys.insert(key.to_owned())
    } else {
        keys.remove(key)
    };
    if !changed {
        return Ok(());
    }
    let text = serde_json::to_string(&keys).map_err(|e| e.to_string())?;
    std::fs::write(&path, text).map_err(|e| e.to_string())
}

/// Written before the setting goes anywhere, so an app killed right after
/// still reads it back.
fn keep_local_setting(key: &str, value: &str) -> Result<(), String> {
    let path = crate::accounts::active_local_settings_path()?;
    let mut map = local_settings();
    map.insert(key.to_owned(), value.to_owned());
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string(&map).map_err(|e| e.to_string())?;
    std::fs::write(&path, text).map_err(|e| e.to_string())
}

/// Write one key of the synced settings map to the home hubs, last writer
/// wins like every other synced value. This device keeps a copy too, which is
/// all there is for an account with no home hub.
#[tauri::command]
pub(crate) async fn synced_setting_set(
    key: String,
    value: String,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    setting_set(&state, &key, &value).await
}

pub(crate) async fn setting_set(state: &AppState, key: &str, value: &str) -> Result<(), String> {
    keep_local_setting(key, value)?;
    mark_unsent(key, true)?;
    push_setting(state, key, value).await
}

/// Two pushes at once would refuse each other: they share a version counter.
static PUSHING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

pub(crate) async fn push_setting(state: &AppState, key: &str, value: &str) -> Result<(), String> {
    let _one = PUSHING.lock().await;
    let account = crate::accounts::active_identity_id()?;
    let Some((mut sync, hubs)) = active_sync(state).await? else {
        return Ok(());
    };
    if !push(
        &mut sync,
        &hubs,
        &opts_for(state, &hubs),
        None,
        Some((key, value)),
    )
    .await?
    {
        return Err("no home hub accepted the setting".to_string());
    }
    // Changed again, or another account opened, while this one travelled.
    if crate::accounts::active_identity_id()? == account
        && local_settings().get(key).is_some_and(|v| v == value)
    {
        mark_unsent(key, false)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sticker() -> SavedSticker {
        SavedSticker {
            sha256: "ab".repeat(32),
            name: Some("wave".into()),
            origin_hub_url: "https://a.example".into(),
            origin_hub_name: Some("A".into()),
            saved_at: Some(1700000000),
            extra: Default::default(),
        }
    }

    fn apply(
        contents: &mut PrefsBlobContents,
        stickers: Option<Vec<SavedSticker>>,
        s: Option<SettingEdit>,
    ) {
        apply_edit(contents, Some(vec![]), serde_json::json!({}), stickers, s);
    }

    #[test]
    fn a_push_that_does_not_touch_stickers_carries_them_forward() {
        let mut contents = PrefsBlobContents {
            stickers: Some(vec![sticker()]),
            ..Default::default()
        };
        apply(&mut contents, None, None);
        assert_eq!(contents.stickers, Some(vec![sticker()]));
    }

    #[test]
    fn a_setting_edit_keeps_the_other_keys() {
        let mut contents = PrefsBlobContents {
            settings: serde_json::from_value(
                serde_json::json!({ "wavvon.ptt": "x", "wavvon.hubLayout": "old" }),
            )
            .ok(),
            ..Default::default()
        };
        apply(&mut contents, None, Some(("wavvon.hubLayout", "new")));
        assert_eq!(
            serde_json::to_value(&contents.settings).unwrap(),
            serde_json::json!({ "wavvon.ptt": "x", "wavvon.hubLayout": "new" })
        );
        let mut fresh = PrefsBlobContents::default();
        apply(&mut fresh, None, Some(("wavvon.hubLayout", "new")));
        assert_eq!(
            serde_json::to_value(&fresh.settings).unwrap(),
            serde_json::json!({ "wavvon.hubLayout": "new" })
        );
    }

    #[test]
    fn a_push_with_a_new_list_replaces_it() {
        let mut contents = PrefsBlobContents {
            stickers: Some(vec![sticker()]),
            ..Default::default()
        };
        apply(&mut contents, Some(vec![]), None);
        assert_eq!(contents.stickers, Some(vec![]));
    }

    #[test]
    fn an_unreadable_local_block_list_keeps_the_one_on_the_hub() {
        let mut contents = PrefsBlobContents {
            blocked_users: vec!["aa".into()],
            ..Default::default()
        };
        apply_edit(&mut contents, None, serde_json::json!({}), None, None);
        assert_eq!(contents.blocked_users, vec!["aa".to_string()]);
    }

    #[test]
    fn an_edit_applies_to_the_list_as_it_is_now() {
        let a = serde_json::json!({ "sha256": "aa", "name": "a" });
        let b = serde_json::json!({ "sha256": "bb", "name": "b" });
        let list = apply_collection_op(vec![a.clone()], Some(b.clone()), None);
        assert_eq!(list, vec![a.clone(), b.clone()]);
        assert_eq!(
            apply_collection_op(list.clone(), Some(b.clone()), None),
            list
        );
        assert_eq!(apply_collection_op(list, None, Some("aa")), vec![b]);
    }

    #[test]
    fn a_snapshot_older_than_one_already_seen_is_refused() {
        assert!(refuse_replay(5, 5).is_ok());
        assert!(refuse_replay(6, 5).is_ok());
        assert!(refuse_replay(4, 5).is_err());
    }
}
