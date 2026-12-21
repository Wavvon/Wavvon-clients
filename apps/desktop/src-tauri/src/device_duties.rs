//! The steps multi-device-dms-plan.md §2 gives to the user's own devices. The
//! SDK only reports (it signs, revokes and deletes nothing by itself); the
//! client decides and calls it. Web: `apps/web/src/platform/deviceDuties.ts`.

use std::sync::Arc;

use serde::{Deserialize, Serialize};
use wavvon_sdk::{Devices, HubCallOptions, ListOptions, StateStore};

fn pending_key(subkey: &str) -> String {
    format!("client/idle-pending/{subkey}")
}

fn revoked_key(subkey: &str) -> String {
    format!("client/revoked/{subkey}")
}

fn known_key(device_id: &str) -> String {
    format!("client/known-device/{device_id}")
}

#[derive(Serialize, Deserialize, Clone, PartialEq)]
struct KnownDevice {
    subkey: String,
    label: String,
}

/// The hub's words for a session refused to a detached device, or to one the
/// master already unlinked (Wavvon-server auth/handlers.rs).
pub(crate) fn is_detached_refusal(body: &str) -> bool {
    let body = body.to_ascii_lowercase();
    body.contains("detached after being unused") || body.contains("key has been revoked")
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

/// On the master: signs the idle limit the user chose in the link dialog for a
/// device that has none (a device linked elsewhere, with no choice made here,
/// gets nothing: no limit is signed that nobody picked), and revokes the
/// subkey of every device that is gone, so every other hub refuses it too.
/// Gone means detached by its home hubs, or retired: a detached device that
/// was online retires itself at once, often before the master runs, and is
/// then only in the retired list, which carries no key; its subkey comes from
/// this device's own memory of the list. Returns the labels of the devices it
/// unlinked, for the notice. A step that fails is tried again on the next run.
pub(crate) async fn run(
    devices: &Devices,
    store: &Arc<dyn StateStore>,
    identity_id: &str,
    hub_url: &str,
    opts: &HubCallOptions,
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
        if d.is_master || *subkey == own {
            continue;
        }
        let known = KnownDevice {
            subkey: subkey.clone(),
            label: d.record.label.clone(),
        };
        if let Ok(bytes) = serde_json::to_vec(&known) {
            let _ = store.put(&known_key(&d.record.device_id), &bytes);
        }
        if d.idle_policy.is_some() {
            continue;
        }
        let Some(days) = store
            .get(&pending_key(subkey))
            .ok()
            .flatten()
            .and_then(|b| String::from_utf8_lossy(&b).parse::<u32>().ok())
        else {
            continue;
        };
        match devices.set_idle_days(&d.record.device_id, days).await {
            Ok(_) => {
                let _ = store.delete(&pending_key(subkey));
            }
            Err(e) => eprintln!("[identity] idle limit not signed yet: {e}"),
        }
    }
    let mut gone: Vec<KnownDevice> = list
        .detached
        .iter()
        .map(|d| KnownDevice {
            subkey: d.record.signer_pubkey.clone(),
            label: d.record.label.clone(),
        })
        .collect();
    for id in &list.retired {
        if let Some(k) = store
            .get(&known_key(id))
            .ok()
            .flatten()
            .and_then(|b| serde_json::from_slice::<KnownDevice>(&b).ok())
        {
            gone.push(k);
        }
    }
    let mut candidates: Vec<KnownDevice> = Vec::new();
    for g in gone {
        if g.subkey == own
            || store.get(&revoked_key(&g.subkey)).ok().flatten().is_some()
            || candidates.iter().any(|c| c.subkey == g.subkey)
        {
            continue;
        }
        candidates.push(g);
    }
    if candidates.is_empty() {
        return unlinked;
    }
    // Unlinked by hand already (or by a run that lost its marker): nothing to sign.
    let Ok(revoked) =
        wavvon_sdk::devices::list_device_revocations(hub_url, identity_id, opts).await
    else {
        return unlinked;
    };
    for c in candidates {
        if revoked.iter().any(|r| r.subkey_pubkey == c.subkey) {
            let _ = store.put(&revoked_key(&c.subkey), b"1");
            continue;
        }
        match devices.unlink(&c.subkey).await {
            Ok(_) => {
                let _ = store.put(&revoked_key(&c.subkey), b"1");
                unlinked.push(c.label);
            }
            Err(e) => eprintln!("[identity] gone device not unlinked yet: {e}"),
        }
    }
    unlinked
}

#[cfg(test)]
mod tests {
    use super::*;
    use wavvon_sdk::MemoryStore;

    #[test]
    fn the_detached_refusal_is_recognised_and_nothing_else() {
        assert!(is_detached_refusal(
            "Device was detached after being unused"
        ));
        assert!(is_detached_refusal("Key has been revoked"));
        assert!(!is_detached_refusal("Invalid cert: expired"));
    }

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
