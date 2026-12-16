//! The invite directory listing of this identity (invite-directory.md):
//! published, read and removed against the directory, signed with the master
//! key. The frontend sends only what the person wrote; the document is built
//! and signed here, since the master seed never leaves Rust.

use tauri::State;
use wavvon_sdk::directory::{publish_listing, unpublish_listing, Contact, Listing, ListingKind};
use wavvon_sdk::Error;

use crate::identity::{Identity, MasterIdentity};
use crate::state::AppState;

#[derive(serde::Deserialize)]
pub(crate) struct ListingFields {
    name: String,
    tagline: String,
    tags: Vec<String>,
    languages: Vec<String>,
    home_hub: String,
}

impl From<ListingFields> for Listing {
    fn from(f: ListingFields) -> Self {
        Listing {
            tagline: f.tagline,
            kind: ListingKind::Person,
            tags: f.tags,
            languages: f.languages,
            ..Listing::new(f.name, Contact::HomeHub(f.home_hub))
        }
    }
}

fn load_master() -> Result<MasterIdentity, String> {
    let path = crate::identity::default_path().map_err(|e| e.to_string())?;
    let identity = Identity::load(&path).map_err(|e| e.to_string())?;
    identity.master().map_err(|e| e.to_string())
}

fn signer(master: &MasterIdentity) -> wavvon_sdk::Identity {
    wavvon_sdk::Identity::from_seed(*master.secret_seed())
}

/// The reason the directory gave, which is what the person can act on.
fn reason_of(e: Error) -> String {
    match e {
        Error::Directory { status, reason } if reason.is_empty() => format!("HTTP {status}"),
        Error::Directory { reason, .. } => reason,
        other => other.to_string(),
    }
}

/// This identity's listing document, or None when it has none.
#[tauri::command]
pub(crate) async fn directory_identity_get(
    directory_url: String,
    state: State<'_, AppState>,
) -> Result<Option<serde_json::Value>, String> {
    let master_hex = load_master()?.public_key_hex();
    let res = state
        .http_client
        .get(format!(
            "{}/api/identities/{master_hex}",
            directory_url.trim_end_matches('/')
        ))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if res.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    let status = res.status();
    let body: serde_json::Value = res.json().await.unwrap_or_default();
    if !status.is_success() {
        return Err(body["error"]
            .as_str()
            .map_or_else(|| format!("HTTP {status}"), str::to_owned));
    }
    Ok(Some(body["doc"].clone()))
}

#[tauri::command]
pub(crate) async fn directory_identity_publish(
    directory_url: String,
    listing: ListingFields,
) -> Result<(), String> {
    publish_listing(&signer(&load_master()?), &listing.into(), &directory_url)
        .await
        .map(|_| ())
        .map_err(reason_of)
}

#[tauri::command]
pub(crate) async fn directory_identity_unpublish(directory_url: String) -> Result<(), String> {
    unpublish_listing(&signer(&load_master()?), &directory_url)
        .await
        .map(|_| ())
        .map_err(reason_of)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_a_persons_listing_under_the_master_key() {
        let master = MasterIdentity::derive_from_entropy(&[7u8; 32]).unwrap();
        let fields: ListingFields = serde_json::from_value(serde_json::json!({
            "name": " Ada ", "tagline": "hi", "tags": ["chess"], "languages": ["it"],
            "home_hub": "https://hub.example/",
        }))
        .unwrap();
        let doc: serde_json::Value =
            serde_json::from_str(&wavvon_sdk::directory::build_identity_listing(
                &fields.into(),
                &signer(&master).public_key_hex(),
            ))
            .unwrap();
        assert_eq!(
            doc["pubkey"],
            format!("ed25519:{}", master.public_key_hex())
        );
        assert_eq!(doc["kind"], "person");
        assert_eq!(doc["name"], "Ada");
        assert_eq!(
            doc["contact"],
            serde_json::json!({ "home_hub": "https://hub.example" })
        );
    }
}
