// The full personal-data archive (docs wiki data-export.md), in the web's
// format: the `wavvon-archive` envelope is the Rust SDK's
// `wavvon_sdk::archive` and must match the JS SDK's byte-for-byte (see the `shared_test_vector_matches_typescript` test), and
// the document inside is packages/ui's `ArchiveDocument`.
//
// The archive names its identity but carries no key (identity-control-ux.md
// §9): export adds the identity id, the home hub list, the devices and the
// hub-synced prefs + the Rust-held stores to what the renderer gathered (DMs,
// drafts); restore decrypts, finds the identity among this device's accounts
// and hands the renderer the document to plan the merge with the shared
// planRestore. An identity not on this device is refused: it is recovered or
// linked first.

use std::collections::HashMap;
use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::State;
use wavvon_sdk::archive::{decrypt_archive, encrypt_archive};
use wavvon_sdk::ListOptions;

use crate::accounts::{self, SAVED_HUBS_FILE, VOICE_GAINS_FILE};
use crate::backup::backup_error_code;
use crate::state::AppState;
use crate::types::SavedHub;

const ARCHIVE_KIND: &str = "full-archive";
const ARCHIVE_DOCUMENT_VERSION: u64 = 1;

/// Mirrors packages/ui's parseArchiveDocument, error codes included.
fn validate_document(doc: &Value) -> Result<(), String> {
    let malformed = || "malformed_archive".to_string();
    if !doc.is_object() {
        return Err(malformed());
    }
    if doc["kind"] != ARCHIVE_KIND {
        return Err("unsupported_archive_format".to_string());
    }
    match doc["version"].as_f64() {
        Some(v) if v <= ARCHIVE_DOCUMENT_VERSION as f64 => {}
        _ => return Err("archive_too_new".to_string()),
    }
    let identity_ok = doc["identity"]["identity_id"]
        .as_str()
        .is_some_and(|s| !s.is_empty());
    if !identity_ok
        || !doc["dms"].is_array()
        || !doc["themes"].is_array()
        || !doc["drafts"].is_object()
        || !doc["prefs"]["hub_list"].is_array()
    {
        return Err(malformed());
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Per-account stores, read and written by directory so a restore can target
// an account that is not the active one.
// ---------------------------------------------------------------------------

#[derive(Serialize, Deserialize)]
pub(crate) struct ArchiveStores {
    hub_list: Vec<SavedHub>,
    /// Percent, as the archive and web store it; desktop's file holds a
    /// 0.0–2.0 multiplier.
    voice_gains: HashMap<String, f64>,
}

fn read_json<T: serde::de::DeserializeOwned + Default>(path: &Path) -> T {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn write_json<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    let text = serde_json::to_string_pretty(value).map_err(|e| e.to_string())?;
    std::fs::write(path, text).map_err(|e| format!("write {}: {e}", path.display()))
}

fn read_stores(dir: &Path) -> ArchiveStores {
    let gains: HashMap<String, f32> = read_json(&dir.join(VOICE_GAINS_FILE));
    ArchiveStores {
        hub_list: read_json(&dir.join(SAVED_HUBS_FILE)),
        voice_gains: gains
            .into_iter()
            .map(|(k, g)| (k, (f64::from(g) * 100.0).round()))
            .collect(),
    }
}

fn write_stores(dir: &Path, stores: &ArchiveStores) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("mkdir: {e}"))?;
    write_json(&dir.join(SAVED_HUBS_FILE), &stores.hub_list)?;
    let gains: HashMap<&String, f32> = stores
        .voice_gains
        .iter()
        .map(|(k, pct)| (k, (pct / 100.0).clamp(0.0, 2.0) as f32))
        .filter(|(_, g)| (g - 1.0).abs() >= 0.001)
        .collect();
    write_json(&dir.join(VOICE_GAINS_FILE), &gains)?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

/// What only the renderer holds: DM plaintext comes through the existing
/// get_dm_messages command; drafts, the mention-ping switch, the theme mode
/// and the installed theme and language packages live in its localStorage /
/// IndexedDB.
#[derive(Deserialize)]
pub(crate) struct RendererSections {
    dms: Value,
    drafts: Value,
    mention_ping_enabled: bool,
    theme: String,
    themes: Value,
    languages: Value,
}

#[tauri::command]
pub(crate) async fn export_full_archive(
    app: tauri::AppHandle,
    passphrase: String,
    sections: RendererSections,
    suggested_name: String,
    filter_name: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let path = crate::backup::choose_save_path(&app, &suggested_name, &filter_name, "enc").await?;
    let account_dir = accounts::active_account_dir()?;
    let identity = accounts::active_identity()?;
    let identity_id = identity.identity_id();
    let mut identity_doc = json!({
        "identity_id": identity_id,
        "device_label": identity.device_label(),
    });
    if let Some(label) = accounts::account_label_for(&identity_id)? {
        identity_doc["account_label"] = json!(label);
    }

    // With no home hub there is no list, no device list and no synced prefs
    // to export; one that cannot be reached is an error, never "none".
    let (designation, subkey_certs, hub_synced) =
        match crate::identity_layer::home_hub_client(&state).await {
            Err(e) if e == crate::identity_layer::NO_HOME_HUB => (None, Vec::new(), Value::Null),
            Err(e) => return Err(e),
            Ok(client) => {
                let hubs = crate::identity_layer::read_own_home_hubs(&state, false).await?;
                let chain = identity.chain().ok_or("no identity")?;
                // The signed list itself, as the home hubs serve it.
                let designation = wavvon_sdk::read_home_hubs(
                    &hubs,
                    &chain,
                    &crate::identity_layer::call_opts(&state),
                )
                .await
                .map_err(crate::identity_layer::sdk_err)?
                .map(|l| serde_json::to_value(l).map_err(|e| e.to_string()))
                .transpose()?;
                let certs: Vec<Value> = client
                    .devices()
                    .list(&identity_id, &ListOptions::fresh())
                    .await
                    .map_err(crate::identity_layer::sdk_err)?
                    .devices
                    .into_iter()
                    .filter_map(|d| serde_json::to_value(d.record.signer_cert).ok())
                    .collect();
                let prefs = crate::prefs_blob::pull_prefs_blob(&state)
                    .await?
                    .map(|c| serde_json::to_value(c).map_err(|e| e.to_string()))
                    .transpose()?
                    .unwrap_or(Value::Null);
                (designation, certs, prefs)
            }
        };
    let revocations: Vec<Value> = Vec::new();

    let stores = read_stores(&account_dir);
    // Desktop keeps no icon or token flag per hub; web reads both as optional
    // state it refreshes from /info.
    let hub_list: Vec<Value> = stores
        .hub_list
        .iter()
        .map(|h| {
            json!({
                "hub_id": h.hub_id,
                "hub_name": h.hub_name,
                "hub_url": h.hub_url,
                "hub_icon": null,
                "remember_token": false,
            })
        })
        .collect();
    let exported_at = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let document = json!({
        "version": ARCHIVE_DOCUMENT_VERSION,
        "kind": ARCHIVE_KIND,
        "exported_at": exported_at,
        "identity": identity_doc,
        "home_hubs": { "designations": designation.into_iter().collect::<Vec<_>>() },
        "devices": { "subkey_certs": subkey_certs, "revocations": revocations },
        "prefs": {
            "hub_list": hub_list,
            "theme": sections.theme,
            "voice_gains": stores.voice_gains,
            "mention_ping_enabled": sections.mention_ping_enabled,
            "hub_synced": hub_synced,
            "gap_note": null,
        },
        "dms": sections.dms,
        "themes": sections.themes,
        "languages": sections.languages,
        "drafts": sections.drafts,
    });
    validate_document(&document)?;

    let json = serde_json::to_string_pretty(&document).map_err(|e| e.to_string())?;
    // Argon2 at 64 MiB: off the async runtime's threads.
    let envelope = tokio::task::spawn_blocking(move || {
        encrypt_archive(&json, &passphrase).map(|envelope| envelope.to_file_text())
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;
    std::fs::write(&path, envelope).map_err(|e| format!("write archive: {e}"))
}

// ---------------------------------------------------------------------------
// Restore
// ---------------------------------------------------------------------------

#[derive(Serialize)]
pub(crate) struct OpenedArchive {
    account_id: String,
    archive: Value,
    existing: ArchiveStores,
}

/// Decrypts the archive and finds its identity among this device's accounts.
/// `archive_identity_missing` when it is not here: it is recovered or linked
/// first, then the archive restores into it.
#[tauri::command]
pub(crate) fn open_full_archive(path: String, passphrase: String) -> Result<OpenedArchive, String> {
    let raw = std::fs::read_to_string(&path).map_err(|e| format!("Cannot read archive: {e}"))?;
    let doc: Value = serde_json::from_str(
        &decrypt_archive(&raw, &passphrase).map_err(|e| backup_error_code(e).to_string())?,
    )
    .map_err(|_| "malformed_archive".to_string())?;
    validate_document(&doc)?;
    let identity_id = doc["identity"]["identity_id"]
        .as_str()
        .unwrap_or_default()
        .to_string();
    if !accounts::list_accounts()?
        .iter()
        .any(|a| a.id == identity_id)
    {
        return Err("archive_identity_missing".to_string());
    }
    let existing = read_stores(&accounts::registered_account_dir(&identity_id)?);
    Ok(OpenedArchive {
        account_id: identity_id,
        archive: doc,
        existing,
    })
}

/// Writes the merged result planRestore produced. Every list is the full new
/// contents (existing first), so this is a plain write.
#[tauri::command]
pub(crate) fn apply_full_archive_restore(
    account_id: String,
    stores: ArchiveStores,
) -> Result<(), String> {
    write_stores(&accounts::registered_account_dir(&account_id)?, &stores)
}

#[cfg(test)]
mod tests {
    use super::*;
    use wavvon_sdk::archive::encrypt_archive_with;

    // Fixed inputs shared with the JS SDK's tests and
    // the docs wiki's data-export.md §0.
    const VECTOR_SALT_HEX: &str = "000102030405060708090a0b0c0d0e0f";
    const VECTOR_NONCE_HEX: &str = "101112131415161718191a1b";
    const VECTOR_PASSPHRASE: &str = "correct horse battery staple";
    const VECTOR_PLAINTEXT: &str =
        r#"{"kind":"full-archive","version":1,"drafts":{"hub/chan":"héllo"}}"#;
    const VECTOR_CIPHERTEXT_B64: &str = "Z09mUE8r16LXBD5sK5AIBC9ibH1qYOmuCEGeyBKECZtAjAqdiQ2whqQvi9rfblE958JzUnfEfX914HqmzOzkkVgqoN0g34v3b+vz7Z/m70IWjA==";

    fn vector_envelope() -> String {
        let salt: [u8; 16] = hex::decode(VECTOR_SALT_HEX).unwrap().try_into().unwrap();
        let nonce: [u8; 12] = hex::decode(VECTOR_NONCE_HEX).unwrap().try_into().unwrap();
        encrypt_archive_with(VECTOR_PLAINTEXT, VECTOR_PASSPHRASE, salt, nonce)
            .unwrap()
            .to_file_text()
    }

    #[test]
    fn shared_test_vector_matches_typescript() {
        let env: Value = serde_json::from_str(&vector_envelope()).unwrap();
        assert_eq!(
            env,
            json!({
                "format": "wavvon-archive",
                "version": 1,
                "kdf": { "alg": "argon2id", "m": 65536, "t": 3, "p": 1, "salt": "AAECAwQFBgcICQoLDA0ODw==" },
                "cipher": { "alg": "aes-256-gcm", "nonce": "EBESExQVFhcYGRob" },
                "ciphertext": VECTOR_CIPHERTEXT_B64,
            })
        );
    }

    #[test]
    fn round_trips_and_refuses_wrong_input() {
        let code = |text: &str, passphrase: &str| {
            backup_error_code(decrypt_archive(text, passphrase).unwrap_err())
        };
        let env = vector_envelope();
        assert_eq!(
            decrypt_archive(&env, VECTOR_PASSPHRASE).unwrap(),
            VECTOR_PLAINTEXT
        );
        assert_eq!(code(&env, "wrong passphrase"), "decrypt_failed");
        let backup = r#"{"version":1,"kdf":"argon2id","salt":"","nonce":"","ciphertext":""}"#;
        assert_eq!(
            code(backup, VECTOR_PASSPHRASE),
            "unsupported_archive_format"
        );
        let mut newer: Value = serde_json::from_str(&env).unwrap();
        newer["version"] = json!(2);
        assert_eq!(
            code(&newer.to_string(), VECTOR_PASSPHRASE),
            "archive_too_new"
        );
    }

    fn minimal_document() -> Value {
        json!({
            "version": 1, "kind": "full-archive", "exported_at": 0,
            "identity": { "identity_id": "a1".repeat(32) },
            "home_hubs": { "designations": [] },
            "devices": { "subkey_certs": [], "revocations": [] },
            "prefs": { "hub_list": [], "theme": "dark", "voice_gains": {},
                       "mention_ping_enabled": true, "hub_synced": null, "gap_note": null },
            "dms": [], "themes": [], "drafts": {},
        })
    }

    #[test]
    fn validates_the_document_like_parse_archive_document() {
        assert!(validate_document(&minimal_document()).is_ok());
        let mut other = minimal_document();
        other["kind"] = json!("identity-backup");
        assert_eq!(
            validate_document(&other).unwrap_err(),
            "unsupported_archive_format"
        );
        let mut newer = minimal_document();
        newer["version"] = json!(2);
        assert_eq!(validate_document(&newer).unwrap_err(), "archive_too_new");
        for key in ["identity", "dms", "prefs", "themes", "drafts"] {
            let mut bad = minimal_document();
            bad.as_object_mut().unwrap().remove(key);
            assert_eq!(validate_document(&bad).unwrap_err(), "malformed_archive");
        }
    }

    #[test]
    fn stores_round_trip_with_gains_in_percent() {
        let dir = std::env::temp_dir().join(format!("wavvon-archive-test-{}", std::process::id()));
        let stores = ArchiveStores {
            hub_list: vec![SavedHub {
                hub_id: "h".into(),
                hub_name: "Hub".into(),
                hub_url: "https://hub.example".into(),
            }],
            voice_gains: HashMap::from([("loud".to_string(), 150.0), ("same".to_string(), 100.0)]),
        };
        write_stores(&dir, &stores).unwrap();
        let back = read_stores(&dir);
        let _ = std::fs::remove_dir_all(&dir);

        assert_eq!(back.hub_list.len(), 1);
        // 100% is desktop's "no override" and is not written at all.
        assert_eq!(
            back.voice_gains,
            HashMap::from([("loud".to_string(), 150.0)])
        );
    }
}
