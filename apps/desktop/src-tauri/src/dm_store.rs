//! Where the shell keeps what the SDK's `Dms` must not lose: ratchet sessions
//! (`dr/<conv>`), pinned DH keys (`dh-pin/<pubkey>`), each conversation's pinned
//! peer, the sender's own plaintexts (`own/<id>`) and, from the shell, the
//! plaintext of received messages (`plain/<id>`).
//!
//! One file per key under `<account dir>/dm_state/`, written through a temp
//! file and a rename so a crash leaves the old value or the new one, never half
//! of either. The first time an account's store is opened it takes in the files
//! older builds kept (`dr_sessions.json`, `dh_pins.json`,
//! `own_dm_plaintexts.json`) and renames them to `.bak`.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use wavvon_sdk::store::StoreError;
use wavvon_sdk::{import_desktop_state, DesktopDmState, StateStore};

const IMPORTED_MARKER: &str = ".imported";
const LEGACY_FILES: [&str; 3] = ["dr_sessions.json", "dh_pins.json", "own_dm_plaintexts.json"];

#[derive(Debug)]
pub(crate) struct FileStore {
    dir: PathBuf,
}

/// One save at a time: two of the same key would share its temporary file.
static SAVING: std::sync::Mutex<()> = std::sync::Mutex::new(());

impl FileStore {
    fn path_of(&self, key: &str) -> PathBuf {
        // Keys hold `/` and conversation ids: a hex name is always a legal one.
        self.dir.join(hex::encode(key))
    }
}

fn io(e: std::io::Error) -> StoreError {
    StoreError(e.to_string())
}

impl StateStore for FileStore {
    fn get(&self, key: &str) -> Result<Option<Vec<u8>>, StoreError> {
        match std::fs::read(self.path_of(key)) {
            Ok(bytes) => Ok(Some(bytes)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(io(e)),
        }
    }

    fn put(&self, key: &str, value: &[u8]) -> Result<(), StoreError> {
        use std::io::Write;
        let _one = SAVING.lock().unwrap_or_else(|e| e.into_inner());
        std::fs::create_dir_all(&self.dir).map_err(io)?;
        let path = self.path_of(key);
        let tmp = path.with_extension("tmp");
        let mut file = std::fs::File::create(&tmp).map_err(io)?;
        file.write_all(value).map_err(io)?;
        file.sync_all().map_err(io)?;
        drop(file);
        std::fs::rename(&tmp, &path).map_err(io)
    }

    fn delete(&self, key: &str) -> Result<(), StoreError> {
        match std::fs::remove_file(self.path_of(key)) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(io(e)),
        }
    }
}

fn read_legacy(account_dir: &Path, name: &str) -> Result<Option<String>, String> {
    match std::fs::read_to_string(account_dir.join(name)) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("read {name}: {e}")),
    }
}

/// Opens the store of the account at `account_dir`, importing the old files on
/// the first call. A refused import leaves them where they are and fails the
/// open: starting fresh ratchets beside sessions that could not be read would
/// strand those conversations.
pub(crate) fn open_in(account_dir: &Path) -> Result<FileStore, String> {
    let dir = account_dir.join("dm_state");
    let store = FileStore { dir };
    let marker = store.dir.join(IMPORTED_MARKER);
    if marker.exists() {
        return Ok(store);
    }
    let sessions = read_legacy(account_dir, LEGACY_FILES[0])?;
    let pins = read_legacy(account_dir, LEGACY_FILES[1])?;
    let own = read_legacy(account_dir, LEGACY_FILES[2])?;
    if sessions.is_some() || pins.is_some() || own.is_some() {
        import_desktop_state(
            &store,
            &DesktopDmState {
                dr_sessions: sessions.as_deref(),
                dh_pins: pins.as_deref(),
                own_plaintexts: own.as_deref(),
            },
        )
        .map_err(|e| format!("importing the old DM state: {e}"))?;
    }
    std::fs::create_dir_all(&store.dir).map_err(|e| e.to_string())?;
    std::fs::write(&marker, b"").map_err(|e| e.to_string())?;
    for name in LEGACY_FILES {
        let from = account_dir.join(name);
        let to = account_dir.join(format!("{name}.bak"));
        // An older backup is never overwritten; the original then stays, and
        // the marker keeps it from being read again.
        if from.exists() && !to.exists() {
            let _ = std::fs::rename(&from, &to);
        }
    }
    Ok(store)
}

static OPEN: Mutex<Option<(PathBuf, Arc<FileStore>)>> = Mutex::new(None);

/// The active account's store. The same `Arc` for as long as the account
/// stays the same: the SDK keeps its ratchet lock and plaintext cache per
/// store, so two handles over one directory would not exclude each other.
pub(crate) fn active() -> Result<Arc<dyn StateStore>, String> {
    let dir = crate::accounts::active_account_dir()?;
    let mut open = OPEN.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((held, store)) = open.as_ref() {
        if *held == dir {
            return Ok(store.clone());
        }
    }
    let store = Arc::new(open_in(&dir)?);
    *open = Some((dir, store.clone()));
    Ok(store)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("wavvon-dm-store-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    const SESSIONS: &str = r#"{"conv-1":{"rk":"01","cks":"02","ckr":null,"ns":3,"nr":1,"pn":0,"dhs_priv":"03","dhs_pub":"04","dhr":"05","mkskipped":{}}}"#;

    #[test]
    fn overlapping_saves_of_one_key_all_succeed() {
        let dir = tmp("overlap");
        let store = open_in(&dir).unwrap();
        std::thread::scope(|s| {
            for _ in 0..8 {
                s.spawn(|| {
                    for _ in 0..10 {
                        store.put("dh/a", b"key").unwrap();
                    }
                });
            }
        });
        assert_eq!(store.get("dh/a").unwrap().unwrap(), b"key");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn put_get_delete_survive_a_reopen() {
        let dir = tmp("basic");
        let store = open_in(&dir).unwrap();
        assert!(store.get("dr/a/b").unwrap().is_none());
        store.put("dr/a/b", b"one").unwrap();
        store.put("dr/a/b", b"two").unwrap();
        let again = open_in(&dir).unwrap();
        assert_eq!(again.get("dr/a/b").unwrap().unwrap(), b"two");
        again.delete("dr/a/b").unwrap();
        again.delete("dr/a/b").unwrap();
        assert!(again.get("dr/a/b").unwrap().is_none());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn the_old_files_are_imported_once_and_kept_as_bak() {
        let dir = tmp("import");
        std::fs::write(dir.join("dr_sessions.json"), SESSIONS).unwrap();
        std::fs::write(dir.join("dh_pins.json"), r#"{"alice":"aa"}"#).unwrap();
        std::fs::write(
            dir.join("own_dm_plaintexts.json"),
            r#"{"m1":"old bare string","m2":{"content":"hi"}}"#,
        )
        .unwrap();

        let store = open_in(&dir).unwrap();
        assert_eq!(store.get("dh-pin/alice").unwrap().unwrap(), b"aa");
        let session: serde_json::Value =
            serde_json::from_slice(&store.get("dr/conv-1").unwrap().unwrap()).unwrap();
        assert_eq!(session["ns"], 3);
        let own: serde_json::Value =
            serde_json::from_slice(&store.get("own/m1").unwrap().unwrap()).unwrap();
        assert_eq!(own["content"], "old bare string");
        for name in LEGACY_FILES {
            assert!(!dir.join(name).exists());
            assert!(dir.join(format!("{name}.bak")).exists());
        }

        // State written since is never overwritten by a second open.
        store.put("dh-pin/alice", b"newer").unwrap();
        std::fs::write(dir.join("dh_pins.json"), r#"{"alice":"aa"}"#).unwrap();
        let again = open_in(&dir).unwrap();
        assert_eq!(again.get("dh-pin/alice").unwrap().unwrap(), b"newer");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_refused_import_keeps_the_files_and_fails_the_open() {
        let dir = tmp("refused");
        std::fs::write(dir.join("dr_sessions.json"), SESSIONS).unwrap();
        std::fs::write(dir.join("dh_pins.json"), "not json").unwrap();

        assert!(open_in(&dir).is_err());
        assert!(dir.join("dr_sessions.json").exists());
        assert!(dir.join("dh_pins.json").exists());
        assert!(!dir.join("dm_state").join(IMPORTED_MARKER).exists());
        // Nothing half-imported: the retry after a fix starts clean.
        std::fs::write(dir.join("dh_pins.json"), r#"{"alice":"aa"}"#).unwrap();
        let store = open_in(&dir).unwrap();
        assert!(store.get("dr/conv-1").unwrap().is_some());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn an_account_with_no_old_files_opens_empty() {
        let dir = tmp("fresh");
        let store = open_in(&dir).unwrap();
        assert!(store.get("dr/x").unwrap().is_none());
        assert!(dir.join("dm_state").join(IMPORTED_MARKER).exists());
        let _ = std::fs::remove_dir_all(dir);
    }
}
