// The identity wire types and crypto are the server's `wavvon-identity` crate
// (the same copy the Rust SDK pins); this module re-exports it and adds the few
// things that only exist on the desktop, because they read desktop state.

use anyhow::{anyhow, Context, Result};
use zeroize::Zeroizing;

pub use wavvon_identity::*;

/// Resolves to the *active account's* identity.json (see `accounts.rs`).
/// Kept as one function so every call site transparently re-targets to
/// per-account storage.
pub fn default_path() -> Result<std::path::PathBuf> {
    crate::accounts::active_identity_path().map_err(|e| anyhow!(e))
}

/// The 32-byte seed behind an identity: what `Identity::secret_key_hex()` spells.
/// The SDK takes this where it says "entropy" (the master derives from it).
pub fn identity_seed(identity: &Identity) -> Result<Zeroizing<[u8; 32]>> {
    seed_from_hex(identity.secret_key_hex().as_str())
}

/// The seed of the active account's identity.json.
pub fn active_seed() -> Result<Zeroizing<[u8; 32]>> {
    identity_seed(&Identity::load(&default_path()?)?)
}

fn seed_from_hex(hex_str: &str) -> Result<Zeroizing<[u8; 32]>> {
    let bytes = Zeroizing::new(hex::decode(hex_str).context("Invalid secret key hex")?);
    <[u8; 32]>::try_from(bytes.as_slice())
        .map(Zeroizing::new)
        .map_err(|_| anyhow!("Secret key must be exactly 32 bytes"))
}

/// Reconstruct an identity from the raw secret key hex produced by
/// `Identity::secret_key_hex()` (backup restore path). The crate only builds
/// an identity from a recovery phrase, and the phrase is the BIP39 encoding of
/// these same 32 bytes, so the key goes through that.
pub fn identity_from_secret_key_hex(hex_str: &str) -> Result<Identity> {
    let seed = seed_from_hex(hex_str)?;
    Identity::from_recovery_phrase(&Zeroizing::new(wavvon_sdk::phrase::seed_to_phrase(&seed)))
}

/// The X25519 scalar every E2E operation on this device must use: the
/// canonical one provisioned at pairing time if this is a paired device,
/// otherwise the identity's own seed-derived scalar.
///
/// Peers agree on E2E DM and voice sender keys against the DH key published
/// under our *roster* pubkey (`dm.rs::publish_dh_key`). A paired device's
/// subkey seed derives a different scalar, so calling `dh_keypair()` directly
/// there computes a shared secret nobody else arrives at, silently, as an
/// undecryptable message rather than an error. Every DM and voice-key path
/// routes through here so there is exactly one place that choice is made.
///
/// Re-reads paired_identity.json per call; a sub-KB file, and caching would
/// have to invalidate on account switch.
pub fn e2e_dh_secret(identity: &Identity) -> x25519_dalek::StaticSecret {
    if let Some(scalar) = crate::pairing::canonical_dh_scalar() {
        return x25519_dalek::StaticSecret::from(scalar);
    }
    identity.dh_keypair().0
}

#[cfg(test)]
mod wire_vector_tests {
    use super::*;
    use crate::wire_vectors::{arr, fixture, inp, n, out, s, strings, vector};
    use ed25519_dalek::{Signer, SigningKey};

    fn key(seed_hex: &str) -> SigningKey {
        SigningKey::from_bytes(&arr::<32>(seed_hex))
    }

    fn master_key() -> SigningKey {
        key(&fixture("master_seed"))
    }

    fn subkey_signing_key() -> SigningKey {
        key(&fixture("subkey_seed"))
    }

    fn hex_pubkey(k: &SigningKey) -> String {
        hex::encode(k.verifying_key().as_bytes())
    }

    /// Signs `sb` with the vector's `signer_seed` and asserts the result
    /// against its `field`; returns the signature hex.
    fn assert_signed(name: &str, field: &str, sb: &[u8]) -> String {
        let v = vector(name);
        let sig = key(&s(v, "signer_seed")).sign(sb);
        assert_eq!(hex::encode(sig.to_bytes()), out(v, field), "{name}.{field}");
        out(v, field)
    }

    fn assert_signing_bytes(name: &str, sb: &[u8]) {
        assert_eq!(
            hex::encode(sb),
            out(vector(name), "signing_bytes"),
            "{name}.signing_bytes"
        );
    }

    /// The master a phrase leads to (HKDF of the entropy), which signs every
    /// device cert: the one derivation the shell does itself that no other
    /// vector here reached.
    #[test]
    fn master_from_entropy_vector() {
        let v = vector("master_from_entropy");
        assert_eq!(s(v, "hkdf_info"), "wavvon/master/v1");
        let master = MasterIdentity::derive_from_entropy(&arr(&s(v, "entropy"))).unwrap();
        assert_eq!(master.public_key_hex(), out(v, "public_key"));
    }

    #[test]
    fn master_pubkey_vector() {
        let v = vector("master_pubkey");
        assert_eq!(hex_pubkey(&key(&s(v, "seed"))), out(v, "public_key"));
    }

    #[test]
    fn subkey_pubkey_vector() {
        let v = vector("subkey_pubkey");
        assert_eq!(hex_pubkey(&key(&s(v, "seed"))), out(v, "public_key"));
    }

    fn home_hub_list_sb() -> Vec<u8> {
        let v = vector("home_hub_list");
        HomeHubList::signing_bytes(
            &s(v, "master_pubkey"),
            &strings(v, "hubs"),
            n(v, "issued_at"),
            n(v, "sequence"),
        )
    }

    #[test]
    fn home_hub_list_signing_bytes_vector() {
        assert_signing_bytes("home_hub_list", &home_hub_list_sb());
    }

    #[test]
    fn home_hub_list_signature_and_verify_vector() {
        let v = vector("home_hub_list");
        let signature = assert_signed("home_hub_list", "signature", &home_hub_list_sb());
        let entry = HomeHubList {
            master_pubkey: s(v, "master_pubkey"),
            hubs: strings(v, "hubs"),
            issued_at: n(v, "issued_at"),
            sequence: n(v, "sequence"),
            signature,
        };
        assert!(entry.verify().is_ok());
    }

    fn subkey_cert_sb() -> Vec<u8> {
        let v = vector("subkey_cert");
        assert!(inp(v, "not_after").is_null());
        assert!(strings(v, "fallback_hubs").is_empty());
        SubkeyCert::signing_bytes(
            &s(v, "master_pubkey"),
            &s(v, "subkey_pubkey"),
            &s(v, "device_label"),
            n(v, "issued_at"),
            None,
            &[],
        )
    }

    #[test]
    fn subkey_cert_signing_bytes_vector() {
        assert_signing_bytes("subkey_cert", &subkey_cert_sb());
    }

    #[test]
    fn subkey_cert_signature_and_verify_vector() {
        let v = vector("subkey_cert");
        let signature = assert_signed("subkey_cert", "signature", &subkey_cert_sb());
        let cert = SubkeyCert {
            master_pubkey: s(v, "master_pubkey"),
            subkey_pubkey: s(v, "subkey_pubkey"),
            device_label: s(v, "device_label"),
            issued_at: n(v, "issued_at"),
            not_after: None,
            fallback_hubs: vec![],
            signature,
        };
        assert!(cert.verify().is_ok());
    }

    fn revocation_sb() -> Vec<u8> {
        let v = vector("revocation");
        RevocationEntry::signing_bytes(
            &s(v, "master_pubkey"),
            &s(v, "subkey_pubkey"),
            n(v, "revoked_at"),
        )
    }

    #[test]
    fn revocation_signing_bytes_vector() {
        assert_signing_bytes("revocation", &revocation_sb());
    }

    #[test]
    fn revocation_signature_and_verify_vector() {
        let v = vector("revocation");
        let signature = assert_signed("revocation", "signature", &revocation_sb());
        let entry = RevocationEntry {
            master_pubkey: s(v, "master_pubkey"),
            subkey_pubkey: s(v, "subkey_pubkey"),
            revoked_at: n(v, "revoked_at"),
            signature,
        };
        assert!(entry.verify().is_ok());
    }

    fn prefs_blob_sb() -> Vec<u8> {
        let v = vector("prefs_blob");
        SignedPrefsBlob::signing_bytes(
            &s(v, "master_pubkey"),
            n(v, "blob_version"),
            &hex::decode(s(v, "ciphertext")).unwrap(),
        )
    }

    #[test]
    fn prefs_blob_signing_bytes_vector() {
        assert_signing_bytes("prefs_blob", &prefs_blob_sb());
    }

    #[test]
    fn prefs_blob_signature_and_verify_vector() {
        let v = vector("prefs_blob");
        let signature = assert_signed("prefs_blob", "signature", &prefs_blob_sb());
        let blob = SignedPrefsBlob {
            master_pubkey: s(v, "master_pubkey"),
            blob_version: n(v, "blob_version"),
            ciphertext_hex: s(v, "ciphertext"),
            signature,
        };
        assert!(blob.verify().is_ok());
    }

    fn pairing_offer_sb() -> Vec<u8> {
        let v = vector("pairing_offer");
        PairingOffer::signing_bytes(
            &s(v, "master_pubkey"),
            &strings(v, "home_hubs"),
            &s(v, "pairing_token"),
            n(v, "issued_at"),
            n(v, "expires_at"),
        )
    }

    #[test]
    fn pairing_offer_signing_bytes_vector() {
        assert_signing_bytes("pairing_offer", &pairing_offer_sb());
    }

    #[test]
    fn pairing_offer_signature_and_verify_vector() {
        let v = vector("pairing_offer");
        let signature = assert_signed("pairing_offer", "signature", &pairing_offer_sb());
        let offer = PairingOffer {
            master_pubkey: s(v, "master_pubkey"),
            home_hubs: strings(v, "home_hubs"),
            pairing_token: s(v, "pairing_token"),
            issued_at: n(v, "issued_at"),
            expires_at: n(v, "expires_at"),
            signature,
        };
        assert!(offer.verify().is_ok());
    }

    fn pairing_claim_sb() -> Vec<u8> {
        let v = vector("pairing_claim");
        PairingClaim::signing_bytes(
            &s(v, "pairing_token"),
            &s(v, "subkey_pubkey"),
            &s(v, "device_label"),
        )
    }

    #[test]
    fn pairing_claim_signing_bytes_vector() {
        assert_signing_bytes("pairing_claim", &pairing_claim_sb());
    }

    #[test]
    fn pairing_claim_proof_and_verify_vector() {
        let v = vector("pairing_claim");
        let proof = assert_signed("pairing_claim", "proof", &pairing_claim_sb());
        let claim = PairingClaim {
            pairing_token: s(v, "pairing_token"),
            subkey_pubkey: s(v, "subkey_pubkey"),
            device_label: s(v, "device_label"),
            proof,
        };
        assert!(claim.verify().is_ok());
    }

    // -----------------------------------------------------------------------
    // DhKeyRecord + DM-envelope vectors
    // -----------------------------------------------------------------------

    /// Standard ed25519→x25519 derivation: SHA-512(seed)[0..32] → clamp.
    /// Mirrors `Identity::dh_keypair()`; replicated here so the derivation
    /// itself is pinned by the master_dh_pubkey vector.
    fn dh_pub_hex(seed: &[u8; 32]) -> String {
        use sha2::{Digest, Sha512};
        let hash = Sha512::digest(seed);
        let mut scalar = [0u8; 32];
        scalar.copy_from_slice(&hash[..32]);
        scalar[0] &= 248;
        scalar[31] &= 127;
        scalar[31] |= 64;
        let secret = x25519_dalek::StaticSecret::from(scalar);
        hex::encode(x25519_dalek::PublicKey::from(&secret).as_bytes())
    }

    #[test]
    fn master_dh_pubkey_vector() {
        let v = vector("master_dh_pubkey");
        assert_eq!(dh_pub_hex(&arr(&s(v, "seed"))), out(v, "dh_pubkey"));
    }

    fn dh_key_record_sb() -> Vec<u8> {
        let v = vector("dh_key_record");
        DhKeyRecord::signing_bytes(&s(v, "pubkey"), &s(v, "dh_pubkey"))
    }

    #[test]
    fn dh_key_record_signing_bytes_vector() {
        assert_signing_bytes("dh_key_record", &dh_key_record_sb());
    }

    // The `verify()` half of this is gone with the method: the shell publishes
    // its own DH key and never checks anybody else's, so nothing but this
    // assertion ever called it. What is left is the part that pins a byte
    // layout the shell does use.
    #[test]
    fn dh_key_record_signature_vector() {
        assert_signed("dh_key_record", "signature", &dh_key_record_sb());
    }

    #[test]
    fn dr_envelope_vector() {
        let v = vector("dr_envelope");
        let sb = dr_envelope_signing_bytes(
            &s(v, "conversation_id"),
            n(v, "message_index") as u32,
            n(v, "prev_count") as u32,
            &s(v, "ciphertext"),
            &s(v, "dh_pubkey"),
        );
        assert_signing_bytes("dr_envelope", &sb);
        assert_signed("dr_envelope", "signature", &sb);
    }

    #[test]
    fn ecies_wrap_vector() {
        let v = vector("ecies_wrap");
        let wrapped = wrap_blob_key_with(
            &arr(&s(v, "blob_key")),
            &s(v, "recipient_pubkey"),
            arr(&s(v, "eph_secret")),
            arr(&s(v, "nonce")),
        )
        .unwrap();
        assert_eq!(wrapped, out(v, "wrapped"));
        let unwrapped = unwrap_blob_key(&wrapped, &arr(&fixture("subkey_seed"))).unwrap();
        assert_eq!(hex::encode(unwrapped), s(v, "blob_key"));
    }

    // -----------------------------------------------------------------------
    // Recovery-attestation bundle (docs/recovery-attestation.md §2, §4).
    // -----------------------------------------------------------------------

    fn recovery_request_sb() -> Vec<u8> {
        let v = vector("recovery_request");
        recovery_request_signing_bytes(
            &s(v, "hub_pubkey"),
            &s(v, "old_pubkey"),
            &s(v, "new_pubkey"),
        )
    }

    fn recovery_attestation_sb() -> Vec<u8> {
        let v = vector("recovery_attestation");
        recovery_attestation_signing_bytes(
            &s(v, "hub_pubkey"),
            &s(v, "old_pubkey"),
            &s(v, "new_pubkey"),
            &s(v, "request_nonce"),
        )
    }

    #[test]
    fn recovery_request_signing_bytes_vector() {
        let v = vector("recovery_request");
        // The new key is the one the recovery vectors rotate to.
        assert_eq!(
            hex_pubkey(&key(&s(v, "signer_seed"))),
            out(vector("new_key_pubkey"), "public_key")
        );
        assert_signing_bytes("recovery_request", &recovery_request_sb());
    }

    #[test]
    fn recovery_request_proof_vector() {
        assert_signed("recovery_request", "proof", &recovery_request_sb());
    }

    #[test]
    fn recovery_attestation_signing_bytes_vector() {
        assert_signing_bytes("recovery_attestation", &recovery_attestation_sb());
    }

    #[test]
    fn recovery_attestation_signature_vector() {
        assert_signed(
            "recovery_attestation",
            "signature",
            &recovery_attestation_sb(),
        );
    }

    #[test]
    fn recovery_request_and_attestation_bytes_differ() {
        let v = vector("recovery_attestation");
        let (hub, old, new) = (s(v, "hub_pubkey"), s(v, "old_pubkey"), s(v, "new_pubkey"));
        assert_ne!(
            recovery_request_signing_bytes(&hub, &old, &new),
            recovery_attestation_sb()
        );
    }

    // -----------------------------------------------------------------
    // Pairing Mechanism A (multi-device.md): the canonical DM DH scalar
    // travels to a paired device ECIES-wrapped for its subkey. Mirrors
    // identity/tests/wire_vectors.rs's
    // `wrapped_dh_scalar_round_trips_through_existing_ecies_primitive`
    // and packages/core's wire.test.ts equivalent.
    // -----------------------------------------------------------------

    #[test]
    fn pairing_complete_without_wrapped_dh_seed_parses_as_none() {
        // JSON from an enrolling device that predates the field must still
        // deserialize — pairing against an older peer degrades to "no E2E",
        // it does not fail.
        let v = vector("subkey_cert");
        let json = serde_json::json!({
            "pairing_token": "tok123",
            "cert": {
                "master_pubkey": s(v, "master_pubkey"),
                "subkey_pubkey": s(v, "subkey_pubkey"),
                "device_label": s(v, "device_label"),
                "issued_at": n(v, "issued_at"),
                "not_after": null,
                "fallback_hubs": [],
                "signature": out(v, "signature"),
            },
            "wrapped_blob_key_hex": "deadbeef",
        });
        let complete: PairingComplete = serde_json::from_value(json).unwrap();
        assert_eq!(complete.wrapped_dh_seed_hex, None);
    }

    /// The property that actually matters: what the claiming device unwraps
    /// must be the *X25519 scalar* behind the enrolling device's published
    /// DH key — not its Ed25519 seed. Wrapping the wrong one still
    /// round-trips 32 bytes and still "works", but every shared secret comes
    /// out different and messages simply fail to decrypt.
    #[test]
    fn unwrapped_canonical_scalar_reproduces_the_published_dh_pubkey() {
        let enrolling =
            identity_from_secret_key_hex(&hex::encode(master_key().to_bytes())).unwrap();
        let (canonical_secret, canonical_pub) = enrolling.dh_keypair();

        let subkey = subkey_signing_key();
        let subkey_pubkey_hex = hex_pubkey(&subkey);

        let wrapped = wrap_blob_key(&canonical_secret.to_bytes(), &subkey_pubkey_hex)
            .expect("wrapping the canonical DH scalar");
        let unwrapped = unwrap_blob_key(&wrapped, &subkey.to_bytes()).expect("unwrapping it");

        let recovered = x25519_dalek::StaticSecret::from(unwrapped);
        assert_eq!(
            x25519_dalek::PublicKey::from(&recovered).as_bytes(),
            canonical_pub.as_bytes(),
            "paired device must derive the same DH pubkey peers fetch for the roster identity",
        );
    }

    /// A paired device holding the canonical scalar and the enrolling device
    /// must agree on the same static-static shared secret with any third
    /// party — that agreement is the whole point of Mechanism A.
    #[test]
    fn paired_device_agrees_with_enrolling_device_on_the_shared_secret() {
        let enrolling =
            identity_from_secret_key_hex(&hex::encode(master_key().to_bytes())).unwrap();
        let (canonical_secret, _) = enrolling.dh_keypair();
        let subkey = subkey_signing_key();

        let wrapped = wrap_blob_key(&canonical_secret.to_bytes(), &hex_pubkey(&subkey)).unwrap();
        let paired_scalar = x25519_dalek::StaticSecret::from(
            unwrap_blob_key(&wrapped, &subkey.to_bytes()).unwrap(),
        );

        let peer = identity_from_secret_key_hex(&hex::encode([7u8; 32])).unwrap();
        let (peer_secret, peer_pub) = peer.dh_keypair();

        assert_eq!(
            paired_scalar.diffie_hellman(&peer_pub).as_bytes(),
            canonical_secret.diffie_hellman(&peer_pub).as_bytes(),
            "paired device must reach the peer's shared secret",
        );
        // And the peer reaches the same one from its side.
        let (_, canonical_pub) = enrolling.dh_keypair();
        assert_eq!(
            peer_secret.diffie_hellman(&canonical_pub).as_bytes(),
            paired_scalar.diffie_hellman(&peer_pub).as_bytes(),
        );
    }

    #[test]
    fn auth_challenge_matches_the_server_vector() {
        let v = vector("auth_challenge");
        let sb = auth_challenge_signing_bytes(&hex::decode(s(v, "challenge")).unwrap()).unwrap();
        assert_signing_bytes("auth_challenge", &sb);
        assert_signed("auth_challenge", "signature", &sb);
    }

    #[test]
    fn bound_auth_challenge_matches_the_server_vector() {
        let v = vector("bound_auth_challenge");
        let sb = bound_auth_challenge_signing_bytes(
            &s(v, "server_pubkey"),
            &hex::decode(s(v, "challenge")).unwrap(),
        )
        .unwrap();
        assert_signing_bytes("bound_auth_challenge", &sb);
        assert_signed("bound_auth_challenge", "signature", &sb);
    }

    #[test]
    fn federated_plaintext_dm_v2_matches_the_server_vector() {
        let v = vector("federated_plaintext_dm_v2");
        let sb = federated_plaintext_dm_v2_signing_bytes(
            &s(v, "conversation_id"),
            &s(v, "kind"),
            &s(v, "content"),
            &s(v, "message_id"),
            n(v, "created_at"),
            &strings(v, "members"),
        );
        assert_signing_bytes("federated_plaintext_dm_v2", &sb);
        assert_signed("federated_plaintext_dm_v2", "signature", &sb);
    }

    #[test]
    fn federated_plaintext_dm_matches_the_server_vector() {
        let v = vector("federated_plaintext_dm");
        let sb = federated_plaintext_dm_signing_bytes(
            &s(v, "conversation_id"),
            &s(v, "kind"),
            &s(v, "content"),
        );
        assert_signing_bytes("federated_plaintext_dm", &sb);
        assert_signed("federated_plaintext_dm", "signature", &sb);
    }

    /// The failure this replaces: deriving from the paired device's own
    /// subkey seed produces a scalar nobody else agrees with. If this ever
    /// starts passing, `e2e_dh_secret` has stopped mattering.
    #[test]
    fn subkey_derived_scalar_does_not_agree_with_the_canonical_one() {
        let enrolling =
            identity_from_secret_key_hex(&hex::encode(master_key().to_bytes())).unwrap();
        let (canonical_secret, _) = enrolling.dh_keypair();
        let subkey_identity =
            identity_from_secret_key_hex(&hex::encode(subkey_signing_key().to_bytes())).unwrap();
        let (subkey_secret, _) = subkey_identity.dh_keypair();

        let peer = identity_from_secret_key_hex(&hex::encode([9u8; 32])).unwrap();
        let (_, peer_pub) = peer.dh_keypair();

        assert_ne!(
            subkey_secret.diffie_hellman(&peer_pub).as_bytes(),
            canonical_secret.diffie_hellman(&peer_pub).as_bytes(),
        );
    }
}
