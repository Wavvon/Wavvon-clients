// The `.wavvon-backup` file (settings-ia.md §4a, identity-control-ux.md §9):
// an identity id, its label and its home hubs, never a key. The envelope
// (Argon2id + AES-256-GCM, base64 fields) is the Rust SDK's
// `wavvon_sdk::backup`, which pins the same shared vector as the JS SDK; the
// test below asserts it from here too. What stays in the shell is the file
// dialog and which account goes in.

use crate::accounts;
use serde::Serialize;
use wavvon_sdk::backup::{decrypt_backup, encrypt_backup, BackupAccount};
use wavvon_sdk::BackupError;

/// The codes the shared settings UI translates, for what the SDK refused with.
pub(crate) fn backup_error_code(e: BackupError) -> &'static str {
    match e {
        BackupError::UnsupportedBackupFormat => "unsupported_backup_format",
        BackupError::UnsupportedArchiveFormat => "unsupported_archive_format",
        BackupError::ArchiveTooNew => "archive_too_new",
        BackupError::DecryptFailed => "decrypt_failed",
    }
}

// ---------------------------------------------------------------------------
// Tauri commands
// ---------------------------------------------------------------------------

/// Ask the user where a file carrying a secret goes, in a native dialog the
/// renderer cannot steer. The renderer supplies only the suggested name and
/// the filter's label; if it chose the path, a compromised renderer could
/// write an encrypted copy of the seed anywhere, under a passphrase it picked.
pub(crate) async fn choose_save_path(
    app: &tauri::AppHandle,
    suggested_name: &str,
    filter_name: &str,
    extension: &str,
) -> Result<std::path::PathBuf, String> {
    use tauri_plugin_dialog::DialogExt;
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .add_filter(filter_name, &[extension])
        .set_file_name(suggested_name)
        .save_file(move |p| {
            let _ = tx.send(p);
        });
    rx.await
        .map_err(|_| "export_cancelled".to_string())?
        .ok_or_else(|| "export_cancelled".to_string())?
        .into_path()
        .map_err(|e| format!("save path: {e}"))
}

/// Writes one account as a `.wavvon-backup`: the identity id, its label and
/// its home hubs (identity-control-ux.md §9). It holds no key: importing it
/// fills in the recovery screen.
#[tauri::command]
pub(crate) async fn export_account_backup(
    app: tauri::AppHandle,
    state: tauri::State<'_, crate::state::AppState>,
    id: String,
    passphrase: String,
    suggested_name: String,
    filter_name: String,
) -> Result<(), String> {
    let label = accounts::account_label_for(&id)?.unwrap_or_else(|| id.clone());
    let home_hubs = if accounts::active_identity_id().ok().as_deref() == Some(id.as_str()) {
        crate::identity_layer::read_own_home_hubs(&state, false)
            .await
            .unwrap_or_default()
    } else {
        Vec::new()
    };
    let path = choose_save_path(&app, &suggested_name, &filter_name, "wavvon-backup").await?;
    let account = BackupAccount {
        label,
        identity_id: id,
        home_hubs,
    };
    // Argon2 at 64 MiB: off the async runtime's threads.
    let text = tokio::task::spawn_blocking(move || {
        encrypt_backup(&account, &passphrase).map(|envelope| envelope.to_file_text())
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;
    std::fs::write(&path, text).map_err(|e| format!("write backup: {e}"))
}

/// What a backup tells the recovery screen: which identity, and where to ask.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BackupHint {
    pub identity_id: String,
    pub label: String,
    pub home_hubs: Vec<String>,
}

/// Opens a `.wavvon-backup` the user picked in a native dialog. `None` when
/// the dialog was closed.
#[tauri::command]
pub(crate) async fn open_account_backup(
    app: tauri::AppHandle,
    passphrase: String,
    filter_name: String,
) -> Result<Option<BackupHint>, String> {
    use tauri_plugin_dialog::DialogExt;
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .add_filter(&filter_name, &["wavvon-backup"])
        .pick_file(move |p| {
            let _ = tx.send(p);
        });
    let Some(picked) = rx.await.map_err(|e| e.to_string())? else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    let raw =
        std::fs::read_to_string(&path).map_err(|e| format!("Cannot read backup file: {e}"))?;
    let account = tokio::task::spawn_blocking(move || decrypt_backup(&raw, &passphrase))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| backup_error_code(e).to_string())?;
    Ok(Some(BackupHint {
        identity_id: account.identity_id,
        label: account.label,
        home_hubs: account
            .home_hubs
            .iter()
            .map(|h| crate::identity_layer::trim(h))
            .collect(),
    }))
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use wavvon_sdk::backup::{encrypt_backup_with, KdfParams};

    // Fixed salt/nonce/passphrase/account shared with
    // the JS SDK's tests (settings-ia.md §4a): the
    // envelope must come out byte-for-byte the same.
    const VECTOR_SALT: [u8; 16] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
    const VECTOR_NONCE: [u8; 12] = [16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27];
    const VECTOR_PASSPHRASE: &str = "correct horse battery staple";
    const VECTOR_CIPHERTEXT_B64: &str = "Z09hWEMqmbrPQD9lNMlEFy9pan5hNuegXE2I3hWfDs0D4k/bz0XzgeE9mIGVLQgptIwhWyfLbiRm6YhukeG60hQ2Fu7VyjNJ0sVSbsTX6nLA/Pcpr2zD0TX5C44EXxV37C0O5ah/7LMqOpmtbLusfPBPFiRNHqV6kFbJW/hUjo1K30kslipvTT3VwIBFmh33de6A1ZuSgcy+9mtoOQ==";

    fn vector_account() -> BackupAccount {
        BackupAccount {
            label: "test-account".to_string(),
            identity_id: "a1".repeat(32),
            home_hubs: vec!["https://hub.example".to_string()],
        }
    }

    #[test]
    fn shared_test_vector_matches_typescript() {
        let envelope = encrypt_backup_with(
            &vector_account(),
            VECTOR_PASSPHRASE,
            VECTOR_SALT,
            VECTOR_NONCE,
        )
        .unwrap();
        assert_eq!(envelope.version, 1);
        assert_eq!(envelope.kdf, "argon2id");
        assert_eq!(
            envelope.kdf_params,
            KdfParams {
                m: 65536,
                t: 3,
                p: 1
            }
        );
        assert_eq!(envelope.salt, "AAECAwQFBgcICQoLDA0ODw==");
        assert_eq!(envelope.nonce, "EBESExQVFhcYGRob");
        assert_eq!(envelope.ciphertext, VECTOR_CIPHERTEXT_B64);
    }

    /// The file text is the pretty JSON the JS SDK and older desktops wrote.
    #[test]
    fn the_file_text_round_trips() {
        let text = encrypt_backup_with(
            &vector_account(),
            VECTOR_PASSPHRASE,
            VECTOR_SALT,
            VECTOR_NONCE,
        )
        .unwrap()
        .to_file_text();
        assert_eq!(
            decrypt_backup(&text, VECTOR_PASSPHRASE).unwrap(),
            vector_account()
        );
    }

    #[test]
    fn rejects_wrong_passphrase_with_the_code_the_ui_translates() {
        let text = encrypt_backup_with(
            &vector_account(),
            VECTOR_PASSPHRASE,
            VECTOR_SALT,
            VECTOR_NONCE,
        )
        .unwrap()
        .to_file_text();
        let err = decrypt_backup(&text, "wrong passphrase").unwrap_err();
        assert_eq!(backup_error_code(err), "decrypt_failed");
    }

    #[test]
    fn rejects_unrecognized_envelope_shape() {
        let legacy = serde_json::json!({
            "format": "wavvon-backup",
            "version": 2,
            "kdf": { "alg": "pbkdf2-sha256", "salt": "abc", "iterations": 100000 },
            "cipher": { "alg": "aes-256-gcm", "nonce": "def", "ciphertext": "ghi" },
        })
        .to_string();
        let err = decrypt_backup(&legacy, VECTOR_PASSPHRASE).unwrap_err();
        assert_eq!(backup_error_code(err), "unsupported_backup_format");
    }
}
