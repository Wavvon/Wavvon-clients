//! The SDK's key store of each account: this install's device DM key, the
//! pins of every identity and device seen, the ratchet sessions, and the
//! plaintext of every DM this device has read or sent. The SDK's `Dms`,
//! `Devices` and voice room all read and write it, and must not lose it.
//!
//! One file per key under `<account dir>/sdk_state/`, written through a temp
//! file and a rename so a crash leaves the old value or the new one, never half
//! of either.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use wavvon_sdk::store::StoreError;
use wavvon_sdk::StateStore;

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

/// The store of the account at `account_dir`.
pub(crate) fn open_in(account_dir: &Path) -> FileStore {
    FileStore {
        dir: account_dir.join("sdk_state"),
    }
}

static OPEN: Mutex<Option<(PathBuf, Arc<FileStore>)>> = Mutex::new(None);

/// The active account's store. The same `Arc` for as long as the account
/// stays the same: the SDK keeps its ratchet lock, plaintext cache and device
/// state per store, so two handles over one directory would not exclude each
/// other.
pub(crate) fn active() -> Result<Arc<dyn StateStore>, String> {
    Ok(of(crate::accounts::active_account_dir()?))
}

/// The store of the account at `dir`, under the same rule.
pub(crate) fn of(dir: PathBuf) -> Arc<dyn StateStore> {
    let mut open = OPEN.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((held, store)) = open.as_ref() {
        if *held == dir {
            return store.clone();
        }
    }
    let store = Arc::new(open_in(&dir));
    *open = Some((dir, store.clone()));
    store
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("wavvon-key-store-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn overlapping_saves_of_one_key_all_succeed() {
        let dir = tmp("overlap");
        let store = open_in(&dir);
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
        let store = open_in(&dir);
        assert!(store.get("dr/a/b").unwrap().is_none());
        store.put("dr/a/b", b"one").unwrap();
        store.put("dr/a/b", b"two").unwrap();
        let again = open_in(&dir);
        assert_eq!(again.get("dr/a/b").unwrap().unwrap(), b"two");
        again.delete("dr/a/b").unwrap();
        again.delete("dr/a/b").unwrap();
        assert!(again.get("dr/a/b").unwrap().is_none());
        let _ = std::fs::remove_dir_all(dir);
    }
}
