// The hub-synced prefs blob. The protocol (key derivation, envelope, AES-GCM
// layout, picking the highest verified version, the version race) is the Rust
// SDK's `wavvon_sdk::prefs_blob`; what stays here is what only the desktop
// knows: which local files feed the blob, the highest version this account has
// seen, and the commands the UI calls.

use serde_json::{Map, Value};
use wavvon_sdk::master::{derive_prefs_blob_key, master_seed_from_entropy};
use wavvon_sdk::prefs_blob::{
    get_prefs_blob, PrefsBlobContents, PrefsBlobSync, PrefsSnapshot, SavedSticker,
};
use wavvon_sdk::HubCallOptions;
use zeroize::Zeroizing;

use crate::http::hub_call_opts;

/// The key the blob is encrypted under, derived from the identity's entropy.
pub fn blob_key_for(entropy: &[u8; 32]) -> Result<[u8; 32], String> {
    let master_seed = Zeroizing::new(master_seed_from_entropy(entropy).map_err(|e| e.to_string())?);
    Ok(derive_prefs_blob_key(&master_seed))
}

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

/// The newest verified blob across every home hub, through the SDK's pull.
///
/// The SDK's pull answers `Ok(None)` for both "no blob anywhere" and "nothing
/// readable on the hubs that answered" (a blob that does not open, a hub down
/// next to one that 404s), and a caller that wrote on the second reading would
/// replace the user's settings with defaults. So `Ok(None)` is returned only
/// when every hub positively answered 404 and this account never saw a blob;
/// anything else without a snapshot is an `Err`.
async fn pull_checked(
    sync: &mut PrefsBlobSync,
    hubs: &[String],
    opts: &HubCallOptions,
) -> Result<Option<PrefsSnapshot>, String> {
    let floor = seen_version();
    if let Some(snapshot) = sync.pull().await.map_err(|e| e.to_string())? {
        refuse_replay(snapshot.version, floor)?;
        note_seen_version(snapshot.version);
        return Ok(Some(snapshot));
    }
    if floor > 0 {
        return Err("no home hub returned the prefs blob this account has already seen".into());
    }
    for hub in hubs {
        if !matches!(
            get_prefs_blob(hub, sync.master_pubkey(), opts).await,
            Ok(None)
        ) {
            return Err("no home hub answered with a current prefs blob".to_string());
        }
    }
    Ok(None)
}

/// Ok(None) means every hub answered and none holds a blob; Err means that
/// could not be established, which callers must not read as "empty".
async fn read_latest(
    master_pubkey: &str,
    hubs: &[String],
    blob_key: &[u8; 32],
    client: &reqwest::Client,
) -> Result<Option<PrefsSnapshot>, String> {
    let opts = hub_call_opts(client);
    let mut sync = PrefsBlobSync::read_only(
        *blob_key,
        master_pubkey.to_owned(),
        hubs.to_vec(),
        opts.clone(),
    );
    pull_checked(&mut sync, hubs, &opts).await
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

/// Sign and PUT the prefs blob to every home hub in the list. `stickers`
/// replaces the collection when given; None keeps the one on the hub. `setting`
/// sets one key of the settings map. Returns whether at least one hub took it.
pub async fn push_prefs_blob(
    entropy: &[u8; 32],
    home_hubs: &[String],
    client: &reqwest::Client,
    stickers: Option<Vec<SavedSticker>>,
    setting: Option<SettingEdit<'_>>,
) -> Result<bool, String> {
    let opts = hub_call_opts(client);
    let mut sync = PrefsBlobSync::from_entropy(entropy, home_hubs.to_vec(), opts.clone())
        .map_err(|e| e.to_string())?;
    let current = pull_checked(&mut sync, home_hubs, &opts).await?;
    let version = current.map_or(0, |s| s.version) + 1;

    let blocked = crate::local_store::load_blocked_users().ok();
    let voice = serde_json::to_value(crate::local_store::load_voice_settings())
        .map_err(|e| e.to_string())?;
    let accepted = sync
        .push(|c| apply_edit(c, blocked, voice, stickers, setting))
        .await
        .map_err(|e| e.to_string())?;
    if accepted {
        note_seen_version(version);
    }
    Ok(accepted)
}

/// The newest verified blob across the home hubs, decrypted.
pub async fn pull_prefs_blob(
    master_pubkey: &str,
    home_hubs: &[String],
    blob_key: &[u8; 32],
    client: &reqwest::Client,
) -> Result<PrefsBlobContents, String> {
    read_latest(master_pubkey, home_hubs, blob_key, client)
        .await?
        .map(|s| s.contents)
        .ok_or_else(|| "no home hub holds a prefs blob".to_string())
}

// ---- Saved-sticker collection ----

#[derive(serde::Serialize)]
pub(crate) struct StickerCollection {
    /// Only a device holding the master seed can write the blob (v1,
    /// stickers.md section 2). A paired desktop gets an empty, read-only list.
    editable: bool,
    stickers: Vec<serde_json::Value>,
}

/// The entropy of this device's identity, when it holds one: a paired device
/// holds a subkey only and can neither read nor write the blob here.
fn owner_entropy() -> Result<Zeroizing<[u8; 32]>, String> {
    if crate::pairing::load_paired_identity().is_some() {
        return Err("this device is paired".to_string());
    }
    crate::identity::active_seed().map_err(|e| e.to_string())
}

fn own_master_pubkey(entropy: &[u8; 32]) -> Result<String, String> {
    wavvon_sdk::master::master_public_key(entropy).map_err(|e| e.to_string())
}

/// The designated home hubs, and only those: the blob also holds the block
/// list and synced settings, so it is never written to a hub just because it
/// is the active one.
fn collection_hubs() -> Vec<String> {
    crate::home_hub::read_cached_designation()
        .map(|d| d.hubs)
        .unwrap_or_default()
}

/// An unreachable hub is an error, never an empty list: a caller that read
/// "empty" for "could not ask" would save over the real collection.
async fn read_stickers(
    master_pubkey: &str,
    hubs: &[String],
    blob_key: &[u8; 32],
    client: &reqwest::Client,
) -> Result<Vec<serde_json::Value>, String> {
    let stickers = read_latest(master_pubkey, hubs, blob_key, client)
        .await?
        .and_then(|s| s.contents.stickers)
        .unwrap_or_default();
    stickers
        .iter()
        .map(|s| serde_json::to_value(s).map_err(|e| e.to_string()))
        .collect()
}

#[tauri::command]
pub(crate) async fn sticker_collection_get(
    state: tauri::State<'_, crate::state::AppState>,
) -> Result<StickerCollection, String> {
    let hubs = collection_hubs();
    let (Ok(entropy), false) = (owner_entropy(), hubs.is_empty()) else {
        return Ok(StickerCollection {
            editable: false,
            stickers: Vec::new(),
        });
    };
    let key = blob_key_for(&entropy)?;
    let stickers = read_stickers(
        &own_master_pubkey(&entropy)?,
        &hubs,
        &key,
        &state.http_client,
    )
    .await?;
    Ok(StickerCollection {
        editable: true,
        stickers,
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
    state: tauri::State<'_, crate::state::AppState>,
) -> Result<Vec<serde_json::Value>, String> {
    let entropy = owner_entropy()?;
    let hubs = collection_hubs();
    if hubs.is_empty() {
        return Err("no home hub designated".to_string());
    }
    let key = blob_key_for(&entropy)?;
    let current = read_stickers(
        &own_master_pubkey(&entropy)?,
        &hubs,
        &key,
        &state.http_client,
    )
    .await?;
    let next = apply_collection_op(current, add, remove.as_deref());
    let typed = next
        .iter()
        .map(|v| serde_json::from_value::<SavedSticker>(v.clone()))
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| format!("sticker entry: {e}"))?;
    let accepted = push_prefs_blob(&entropy, &hubs, &state.http_client, Some(typed), None).await?;
    if !accepted {
        return Err("no home hub accepted the collection".to_string());
    }
    Ok(next)
}

// ---- Synced settings (the generic map web shares) ----

/// One key of the synced settings map, as the newest blob holds it. None when
/// this device cannot read the blob (paired, or no home hub) or the key is
/// unset; an unreachable hub is an error, so the caller keeps its local value.
#[tauri::command]
pub(crate) async fn synced_setting_get(
    key: String,
    state: tauri::State<'_, crate::state::AppState>,
) -> Result<Option<String>, String> {
    let hubs = collection_hubs();
    let (Ok(entropy), false) = (owner_entropy(), hubs.is_empty()) else {
        return Ok(None);
    };
    let blob_key = blob_key_for(&entropy)?;
    let latest = read_latest(
        &own_master_pubkey(&entropy)?,
        &hubs,
        &blob_key,
        &state.http_client,
    )
    .await?;
    Ok(latest
        .and_then(|s| s.contents.settings)
        .and_then(|map| map.get(&key)?.as_str().map(str::to_owned)))
}

/// Write one key of the synced settings map to the home hubs, last writer
/// wins like every other synced value. A device that cannot write the blob
/// keeps the value locally only.
#[tauri::command]
pub(crate) async fn synced_setting_set(
    key: String,
    value: String,
    state: tauri::State<'_, crate::state::AppState>,
) -> Result<(), String> {
    let hubs = collection_hubs();
    let (Ok(entropy), false) = (owner_entropy(), hubs.is_empty()) else {
        return Ok(());
    };
    let accepted = push_prefs_blob(
        &entropy,
        &hubs,
        &state.http_client,
        None,
        Some((&key, &value)),
    )
    .await?;
    if !accepted {
        return Err("no home hub accepted the setting".to_string());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use aes_gcm::{
        aead::{Aead, AeadCore, KeyInit, OsRng},
        Aes256Gcm,
    };
    use hkdf::Hkdf;
    use sha2::Sha256;
    use wavvon_sdk::prefs_blob::decrypt_prefs_blob;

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

    /// The writer this module replaced: HKDF over the master seed, then
    /// `nonce || AES-256-GCM(json)`. A blob it wrote must still open.
    fn legacy_encrypt(key: &[u8; 32], json: &str) -> String {
        let cipher = Aes256Gcm::new_from_slice(key).unwrap();
        let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
        let mut out = nonce.to_vec();
        out.extend(cipher.encrypt(&nonce, json.as_bytes()).unwrap());
        hex::encode(out)
    }

    #[test]
    fn the_blob_key_is_the_one_the_old_derivation_produced() {
        let entropy = [9u8; 32];
        let master = wavvon_identity::MasterIdentity::derive_from_entropy(&entropy).unwrap();
        let mut old = [0u8; 32];
        Hkdf::<Sha256>::new(None, master.secret_seed().as_ref())
            .expand(b"wavvon/prefs-blob-key/v1", &mut old)
            .unwrap();
        assert_eq!(blob_key_for(&entropy).unwrap(), old);
    }

    #[test]
    fn a_blob_written_by_the_old_desktop_opens_and_keeps_what_the_sdk_does_not_model() {
        let key = blob_key_for(&[9u8; 32]).unwrap();
        let json = r#"{"blocked_users":["aa"],"voice_settings":{"vad_threshold":0.05},
            "settings":{"wavvon.ptt":"x"},"from_a_newer_client":{"n":1}}"#;
        let contents = decrypt_prefs_blob(&legacy_encrypt(&key, json), &key).unwrap();
        assert_eq!(contents.blocked_users, vec!["aa".to_string()]);
        assert_eq!(
            contents.settings.as_ref().unwrap()["wavvon.ptt"],
            serde_json::json!("x")
        );
        assert_eq!(
            contents.extra["from_a_newer_client"],
            serde_json::json!({"n": 1})
        );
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
