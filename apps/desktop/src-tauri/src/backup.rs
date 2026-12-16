// Unified cross-platform identity backup file (settings-ia.md §4a). The
// envelope itself (Argon2id + AES-256-GCM, base64 fields) is the Rust SDK's
// `wavvon_sdk::backup`, which pins the same shared vector as
// packages/core/src/identity/backup.test.ts; the `shared_test_vector` test
// below asserts it from here too, so a file this desktop wrote before the move
// is shown to still open. What stays in the shell is the file dialog and
// which account goes in.

use crate::accounts;
use crate::identity::Identity;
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

#[tauri::command]
pub(crate) async fn export_account_backup(
    app: tauri::AppHandle,
    id: String,
    passphrase: String,
    suggested_name: String,
    filter_name: String,
) -> Result<(), String> {
    let path = choose_save_path(&app, &suggested_name, &filter_name, "wavvon-backup").await?;
    let identity_path = accounts::account_identity_path_for(&id)?;
    let identity = Identity::load(&identity_path)
        .map_err(|_| "No identity on this device for that account".to_string())?;
    let label = accounts::account_label_for(&id)?.unwrap_or_else(|| id.clone());
    let account = BackupAccount {
        label,
        secret_key_hex: identity.secret_key_hex().to_string(),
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

#[derive(Serialize)]
pub(crate) struct ImportedAccount {
    #[serde(flatten)]
    pub summary: accounts::AccountSummary,
    pub is_new: bool,
}

#[tauri::command]
pub(crate) fn import_account_backup(
    path: String,
    passphrase: String,
) -> Result<ImportedAccount, String> {
    let raw =
        std::fs::read_to_string(&path).map_err(|e| format!("Cannot read backup file: {e}"))?;
    let account =
        decrypt_backup(&raw, &passphrase).map_err(|e| backup_error_code(e).to_string())?;
    let (summary, is_new) =
        accounts::create_account_from_secret_key_hex(&account.secret_key_hex, Some(account.label))?;
    Ok(ImportedAccount { summary, is_new })
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use wavvon_sdk::backup::{encrypt_backup_with, KdfParams};

    // Fixed salt/nonce/passphrase/account shared with
    // packages/core/src/identity/backup.test.ts (settings-ia.md §4a): the
    // envelope must come out byte-for-byte the same.
    const VECTOR_SALT: [u8; 16] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
    const VECTOR_NONCE: [u8; 12] = [16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27];
    const VECTOR_PASSPHRASE: &str = "correct horse battery staple";
    const VECTOR_CIPHERTEXT_B64: &str = "Z09hWEMqmbrPQD9lNMlEFy9pan5hNuegXFeJ2AmOE+YR2F/ghRqpwup+yNHFfVh55NxxC3ebPnQ2udg+wbHqgkRmRr6FmmMZgpUCPpSHuiKQrKd5/zyTgWWpW95UD0UnvH1etfgvvKBnKdO/ADl+5gsyBEb8Upi1FTwHnw==";

    fn vector_account() -> BackupAccount {
        BackupAccount {
            label: "test-account".to_string(),
            secret_key_hex: "a1".repeat(32),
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

    /// The text the desktop wrote before the SDK took the envelope over:
    /// pretty JSON of exactly these fields. It must still import.
    #[test]
    fn a_file_the_old_desktop_wrote_still_opens() {
        let old_file = format!(
            "{{\n  \"version\": 1,\n  \"kdf\": \"argon2id\",\n  \"kdf_params\": {{\n    \"m\": 65536,\n    \"t\": 3,\n    \"p\": 1\n  }},\n  \"salt\": \"AAECAwQFBgcICQoLDA0ODw==\",\n  \"nonce\": \"EBESExQVFhcYGRob\",\n  \"ciphertext\": \"{VECTOR_CIPHERTEXT_B64}\"\n}}"
        );
        let account = decrypt_backup(&old_file, VECTOR_PASSPHRASE).unwrap();
        assert_eq!(account, vector_account());
        let envelope = encrypt_backup_with(
            &vector_account(),
            VECTOR_PASSPHRASE,
            VECTOR_SALT,
            VECTOR_NONCE,
        )
        .unwrap();
        assert_eq!(envelope.to_file_text(), old_file);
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
