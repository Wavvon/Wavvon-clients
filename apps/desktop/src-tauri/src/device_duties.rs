//! The steps multi-device-dms-plan.md §2 gives to the user's own devices. The
//! SDK only reports (it signs, revokes and deletes nothing by itself); the
//! client decides and calls it. Web: `apps/web/src/platform/deviceDuties.ts`.

use std::sync::Arc;

use wavvon_sdk::{Devices, ListOptions, StateStore};

/// What a linked device carries when the link dialog chose nothing.
const DEFAULT_IDLE_DAYS: u32 = 90;

fn pending_key(subkey: &str) -> String {
    format!("client/idle-pending/{subkey}")
}

fn revoked_key(subkey: &str) -> String {
    format!("client/revoked/{subkey}")
}

/// The idle limit chosen in the link dialog, signed once the new device
/// publishes its record (there is nothing to sign for before).
pub(crate) fn remember_link_idle_days(
    store: &Arc<dyn StateStore>,
    subkey_pubkey: &str,
    days: u32,
) -> Result<(), String> {
    store
        .put(&pending_key(subkey_pubkey), days.to_string().as_bytes())
        .map_err(|e| e.to_string())
}

/// On the master: signs the idle limit of every linked device that has none
/// (the link dialog's choice, else 90 days) and revokes the subkey of every
/// device its home hubs detached, so every other hub refuses it too. Returns
/// the labels of the devices it unlinked, for the notice. A step that fails is
/// tried again on the next run.
pub(crate) async fn run(
    devices: &Devices,
    store: &Arc<dyn StateStore>,
    identity_id: &str,
) -> Vec<String> {
    let mut unlinked = Vec::new();
    if !devices.is_master() {
        return unlinked;
    }
    let Ok(list) = devices.list(identity_id, &ListOptions::fresh()).await else {
        return unlinked;
    };
    let Ok(own) = devices.own_cert().map(|c| c.subkey_pubkey) else {
        return unlinked;
    };
    for d in &list.devices {
        let subkey = &d.record.signer_pubkey;
        if d.is_master || d.idle_policy.is_some() || *subkey == own {
            continue;
        }
        let days = store
            .get(&pending_key(subkey))
            .ok()
            .flatten()
            .and_then(|b| String::from_utf8_lossy(&b).parse::<u32>().ok())
            .unwrap_or(DEFAULT_IDLE_DAYS);
        match devices.set_idle_days(&d.record.device_id, days).await {
            Ok(_) => {
                let _ = store.delete(&pending_key(subkey));
            }
            Err(e) => eprintln!("[identity] idle limit not signed yet: {e}"),
        }
    }
    for d in &list.detached {
        let subkey = &d.record.signer_pubkey;
        if *subkey == own || store.get(&revoked_key(subkey)).ok().flatten().is_some() {
            continue;
        }
        match devices.unlink(subkey).await {
            Ok(_) => {
                let _ = store.put(&revoked_key(subkey), b"1");
                unlinked.push(d.record.label.clone());
            }
            Err(e) => eprintln!("[identity] detached device not unlinked yet: {e}"),
        }
    }
    unlinked
}

#[cfg(test)]
mod tests {
    use super::*;
    use wavvon_sdk::MemoryStore;

    #[test]
    fn the_link_choice_is_kept_by_subkey() {
        let store: Arc<dyn StateStore> = Arc::new(MemoryStore::default());
        remember_link_idle_days(&store, "ab", 30).unwrap();
        assert_eq!(
            store.get("client/idle-pending/ab").unwrap().as_deref(),
            Some(&b"30"[..])
        );
    }
}
