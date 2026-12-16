use std::path::PathBuf;

use wavvon_sdk::pow::SecurityProof;
use wavvon_sdk::{
    AuthSession, CertificationProvider, Client, ConnectOptions, DhSigner, Error,
    Identity as SdkIdentity, SessionHook,
};
use zeroize::Zeroizing;

use crate::identity::{Identity, SubkeyCert};

use crate::pairing::PairedIdentity;

fn paired_identity_path() -> Result<PathBuf, String> {
    crate::accounts::active_paired_identity_path()
}

fn read_paired_identity() -> Option<PairedIdentity> {
    let path = paired_identity_path().ok()?;
    if !path.exists() {
        return None;
    }
    let text = std::fs::read_to_string(&path).ok()?;
    serde_json::from_str(&text).ok()
}

/// Who signs in and what it presents. The SDK's `Client` runs the actual
/// login (challenge, bound scheme, farm choice, invite redemption, key
/// rotation check); this holds the key material and the account's cert.
pub struct AuthCredentials {
    pub public_key_hex: String,
    seed: Zeroizing<[u8; 32]>,
    /// The master seed of an entropy-holding identity, which signs the cert
    /// that tells a hub who this device belongs to. A paired device has none.
    master_seed: Option<Zeroizing<[u8; 32]>>,
    master_pubkey: Option<String>,
    /// The master-signed cert a paired device was handed.
    cert: Option<SubkeyCert>,
    dh_scalar: Option<[u8; 32]>,
    security_nonce: u64,
    security_level: u32,
}

/// A paired device's stand-in for the canonical identity's signature on its
/// DH record. It cannot sign (the master's key never left the enrolling
/// device), so a record that is not already published is refused by the hub:
/// the all-zero signature verifies as nothing.
struct PublishedDhRecord {
    pubkey: String,
}

impl DhSigner for PublishedDhRecord {
    fn public_key_hex(&self) -> String {
        self.pubkey.clone()
    }

    fn sign(&self, _message: &[u8]) -> [u8; 64] {
        [0; 64]
    }
}

/// The signer for `client`'s DH record in a voice room, from the account on
/// disk and the identity the client's hub seated it as.
pub fn voice_signer(client: &Client) -> Result<Box<dyn DhSigner>, String> {
    let session = client.session().ok_or("no session on this hub")?;
    Ok(load_active_credentials()?.dh_signer(&session.canonical_pubkey))
}

/// What a caller adds to a login.
#[derive(Default)]
pub struct LoginOptions<'a> {
    pub invite_code: Option<&'a str>,
    pub challenge_token: Option<&'a str>,
    /// Voice in an alliance channel: a grant our own hub signed, which this
    /// hub redeems for a voice-only session.
    pub alliance_voice_grant: Option<&'a serde_json::Value>,
    /// The key this hub is saved under. A hub presenting another one that the
    /// saved one never endorsed is refused with `LoginError::HubIdentityChanged`.
    pub known_hub_key: Option<&'a str>,
}

pub enum LoginError {
    /// A new hub at a familiar address: never signed in to.
    HubIdentityChanged,
    Failed(String),
}

impl From<String> for LoginError {
    fn from(msg: String) -> Self {
        LoginError::Failed(msg)
    }
}

impl From<LoginError> for String {
    fn from(e: LoginError) -> String {
        match e {
            LoginError::HubIdentityChanged => {
                "the hub presents a key its saved one never endorsed".to_string()
            }
            LoginError::Failed(msg) => msg,
        }
    }
}

impl AuthCredentials {
    /// Sign a cert for this very device under the master its own seed derives.
    /// Only an entropy-holding identity can: a paired device's seed is a
    /// subkey and would derive some unrelated master.
    fn self_signed_cert(&self, hub_url: &str) -> Option<SubkeyCert> {
        let master_seed = self.master_seed.as_ref()?;
        let issued_at = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        Some(wavvon_sdk::identity_wire::build_subkey_cert(
            master_seed,
            wavvon_sdk::identity_wire::SubkeyCertSpec {
                subkey_pubkey: self.public_key_hex.clone(),
                // Unnamed is empty, as on web: the device list words it at
                // render time in the reader's language, rather than signing
                // one language in.
                device_label: String::new(),
                issued_at,
                not_after: None,
                fallback_hubs: vec![hub_url.trim_end_matches('/').to_string()],
            },
        ))
    }

    /// The key that signs this identity's DH record in a voice room: whichever
    /// one the hub seated it as (`canonical`). The room wraps keys with the
    /// client identity's own DH key, so the record under that name is the one
    /// peers find. An entropy-holding identity seated as its master signs with
    /// the master; one seated as itself, with its own key. A paired device
    /// holds no key that can sign: the enrolling device already published the
    /// record, the room only reads it back, and one that is missing is refused
    /// by the hub rather than forged here.
    pub fn dh_signer(&self, canonical: &str) -> Box<dyn DhSigner> {
        let Some(master_seed) = &self.master_seed else {
            return Box::new(PublishedDhRecord {
                pubkey: canonical.to_string(),
            });
        };
        let master = SdkIdentity::from_seed(**master_seed);
        if master.public_key_hex() == canonical && canonical != self.public_key_hex {
            Box::new(master)
        } else {
            Box::new(SdkIdentity::from_seed(*self.seed))
        }
    }

    /// Who this identity's certificates are issued to: the master its cert
    /// names (or the one it self-certifies under), else this key alone.
    pub fn cert_subject(&self) -> String {
        if let Some(cert) = &self.cert {
            return cert.master_pubkey.clone();
        }
        self.master_pubkey
            .clone()
            .unwrap_or_else(|| self.public_key_hex.clone())
    }

    /// The SDK identity (with its cert) and the connect options every
    /// `Client` this shell builds starts from: the injected HTTP client, the
    /// certification provider, the PoW proof and the hub-key pin.
    fn sdk_parts(
        &self,
        hub_url: &str,
        http: &reqwest::Client,
        opts: LoginOptions<'_>,
    ) -> Result<(SdkIdentity, ConnectOptions), String> {
        let cert = self.cert.clone().or_else(|| self.self_signed_cert(hub_url));
        let identity = match cert {
            Some(cert) => SdkIdentity::device(*self.seed, cert, self.dh_scalar),
            None => Ok(SdkIdentity::from_seed(*self.seed)),
        }
        .map_err(|e| e.to_string())?;

        let cert_http = http.clone();
        let provider = CertificationProvider::new(move |ctx| {
            let http = cert_http.clone();
            async move {
                crate::certs::presentable_certs(&http, &ctx.auth_url, &ctx.master_public_key).await
            }
        });
        let connect = ConnectOptions {
            invite_code: opts.invite_code.map(str::to_string),
            challenge_token: opts.challenge_token.map(str::to_string),
            alliance_voice_grant: opts.alliance_voice_grant.cloned(),
            hub_public_key: opts.known_hub_key.map(str::to_string),
            certification_provider: Some(provider),
            security: (self.security_level > 0).then_some(SecurityProof {
                nonce: self.security_nonce,
                level: self.security_level,
            }),
            http: Some(http.clone()),
            ..Default::default()
        };
        Ok((identity, connect))
    }

    /// A `Client` that adopts a session this shell already holds, for the
    /// hub socket: no login now, but the SDK can log in again by itself when
    /// the socket is refused with a dead token, and `on_session` hands the
    /// renewed token back so the REST calls pick it up too. `store` is where
    /// the client keeps DH pins and ratchet state.
    pub async fn adopt_session(
        &self,
        hub_url: &str,
        http: &reqwest::Client,
        session: AuthSession,
        known_hub_key: Option<&str>,
        store: Option<std::sync::Arc<dyn wavvon_sdk::StateStore>>,
        on_session: impl Fn(&AuthSession) + Send + Sync + 'static,
    ) -> Result<Client, String> {
        let (identity, mut connect) = self.sdk_parts(
            hub_url,
            http,
            LoginOptions {
                known_hub_key,
                ..Default::default()
            },
        )?;
        connect.session = Some(session);
        connect.store = store;
        connect.on_session = Some(SessionHook::new(on_session));
        Client::connect(hub_url, identity, connect)
            .await
            .map_err(|e| e.to_string())
    }

    /// A client on an allied hub's voice-only visitor session: the grant our own
    /// hub minted is redeemed there, and DH pins live in `store`.
    pub async fn visitor_client(
        &self,
        owner_url: &str,
        minted: &serde_json::Value,
        http: &reqwest::Client,
        store: std::sync::Arc<dyn wavvon_sdk::StateStore>,
    ) -> Result<Client, String> {
        let (identity, mut connect) = self.sdk_parts(
            owner_url,
            http,
            LoginOptions {
                alliance_voice_grant: minted.get("grant"),
                known_hub_key: minted["owner_hub_pubkey"].as_str(),
                ..Default::default()
            },
        )?;
        connect.store = Some(store);
        Client::connect(owner_url, identity, connect)
            .await
            .map_err(|e| e.to_string())
    }

    /// Sign in to a hub through the SDK. Returns the session token and the
    /// canonical identity the hub seated it as. The verify request always
    /// carries a master-signed cert — the one a paired identity was handed, or
    /// one an entropy-holding identity signs for itself — so the hub can
    /// resolve this pubkey to the canonical identity and record its master.
    ///
    /// The cert carries the hub URL as its designation-of-last-resort, and
    /// only the caller knows it, so it is built here and never persisted: it
    /// is re-derivable from the seed and the hub upserts by (master, subkey).
    ///
    /// A cert-presenting identity signs in at the hub itself, never at a farm
    /// (the SDK's rule: a farm cannot resolve a subkey).
    pub async fn authenticate(
        &self,
        hub_url: &str,
        http: &reqwest::Client,
        opts: LoginOptions<'_>,
    ) -> Result<AuthOutcome, LoginError> {
        let failed = |e: String| LoginError::Failed(e);
        let (identity, connect) = self.sdk_parts(hub_url, http, opts).map_err(failed)?;
        let client = Client::connect(hub_url, identity, connect)
            .await
            .map_err(|e| match e {
                Error::HubIdentityChanged { .. } => LoginError::HubIdentityChanged,
                other => failed(other.to_string()),
            })?;
        let session = client
            .session()
            .ok_or_else(|| failed("signed in but no session".to_string()))?;
        Ok(AuthOutcome {
            token: session.token,
            canonical_pubkey: session.canonical_pubkey,
        })
    }
}

/// Load whichever identity should be used to authenticate against
/// hubs. If a paired_identity.json file exists, that takes precedence
/// — the device authenticates with its subkey and presents the
/// master-signed cert. Otherwise the legacy single-key identity is
/// used (with no cert).
pub fn load_active_credentials() -> Result<AuthCredentials, String> {
    if let Some(paired) = read_paired_identity() {
        let secret = hex::decode(&paired.subkey_secret_hex)
            .map_err(|e| format!("decode subkey secret: {e}"))?;
        let seed: [u8; 32] = secret
            .try_into()
            .map_err(|_| "subkey secret must be 32 bytes".to_string())?;
        let dh_scalar = paired
            .canonical_dh_scalar_hex
            .as_deref()
            .and_then(|h| hex::decode(h).ok())
            .and_then(|b| <[u8; 32]>::try_from(b).ok());
        // Subkey devices bypass PoW — the pairing relationship is already a
        // trust gate; requiring PoW per-subkey would penalise legitimate users.
        return Ok(AuthCredentials {
            public_key_hex: paired.subkey_pubkey,
            seed: Zeroizing::new(seed),
            master_seed: None,
            master_pubkey: None,
            cert: Some(paired.cert),
            dh_scalar,
            security_nonce: 0,
            security_level: 0,
        });
    }

    let path = crate::identity::default_path().map_err(|e| e.to_string())?;
    let (identity, _) = Identity::load_or_create(&path).map_err(|e| e.to_string())?;
    credentials_of(&identity)
}

fn credentials_of(identity: &Identity) -> Result<AuthCredentials, String> {
    let master = identity.master().map_err(|e| e.to_string())?;
    let seed = hex::decode(identity.secret_key_hex().as_str())
        .map_err(|e| format!("decode secret: {e}"))?;
    let seed: [u8; 32] = seed
        .try_into()
        .map_err(|_| "secret must be 32 bytes".to_string())?;
    Ok(AuthCredentials {
        public_key_hex: identity.public_key_hex(),
        seed: Zeroizing::new(seed),
        master_seed: Some(master.secret_seed()),
        master_pubkey: Some(master.public_key_hex()),
        cert: None,
        dh_scalar: None,
        security_nonce: identity.security_nonce,
        security_level: identity.security_level,
    })
}

/// The identity a hub attributes this device to, and the key that signs as it.
///
/// These are not always the same key. An entropy-holding identity presents a
/// self-signed cert at auth so the hub learns which master its roster pubkey
/// belongs to (without that link no hub can resolve a home hub list), and a
/// hub seeing that identity for the first time seats the *master* as the user
/// — the hub's resolve_canonical_identity, "brand-new paired device" branch.
/// Everything the hub verifies afterwards is checked against that seated
/// pubkey: a DM envelope's sender and signature, the owner of a published DH
/// key. Signing those with this device's own key is rejected, which is how a
/// desktop DM reached nothing at all until 2026-09-06.
pub enum HubIdentity {
    /// The hub seated this device's own key — a single-key identity on a hub
    /// that already had a row for it, and every hub predating certs.
    Device(Identity),
    /// The hub seated the master our self-signed cert names. We hold the
    /// entropy it derives from, so we sign as it directly and need no cert
    /// chain on the envelope.
    Master(crate::identity::MasterIdentity),
    /// A paired device: it holds a subkey and the master-signed cert for it,
    /// and nothing else, so it cannot sign as the canonical identity itself
    /// (decisions.md, "Paired-device DMs attribute to canonical via
    /// cert-chained envelopes"): the SDK client presents the cert instead.
    Paired { canonical_pubkey: String },
}

impl HubIdentity {
    /// The pubkey to claim as the sender/owner of anything the hub verifies.
    pub fn pubkey(&self) -> String {
        match self {
            HubIdentity::Device(id) => id.public_key_hex(),
            HubIdentity::Master(m) => m.public_key_hex(),
            HubIdentity::Paired {
                canonical_pubkey, ..
            } => canonical_pubkey.clone(),
        }
    }
}

/// Resolve who to be toward a hub, given the canonical pubkey that hub
/// reported at auth (None before any session exists — then this device's own
/// key is the only answer available).
pub fn hub_identity(canonical: Option<&str>) -> Result<HubIdentity, String> {
    if let Some(paired) = read_paired_identity() {
        return Ok(HubIdentity::Paired {
            canonical_pubkey: canonical
                .map(str::to_string)
                .unwrap_or_else(|| paired.cert.master_pubkey.clone()),
        });
    }

    let path = crate::identity::default_path().map_err(|e| e.to_string())?;
    let identity = Identity::load(&path).map_err(|e| e.to_string())?;
    let master = identity.master().map_err(|e| e.to_string())?;
    match choose_signer(
        canonical,
        &identity.public_key_hex(),
        &master.public_key_hex(),
    ) {
        SignerChoice::Device => Ok(HubIdentity::Device(identity)),
        SignerChoice::Master => Ok(HubIdentity::Master(master)),
    }
}

pub enum SignerChoice {
    Device,
    Master,
}

/// Which of the two keys an entropy-holding identity holds can sign as the
/// canonical pubkey a hub reported. Split out from hub_identity so the choice
/// is testable without an account on disk.
///
/// An unknown canonical falls back to the device key: nothing local can
/// produce that signature, so claim what we are and let the hub refuse in its
/// own words rather than invent one here.
fn choose_signer(
    canonical: Option<&str>,
    device_pubkey: &str,
    master_pubkey: &str,
) -> SignerChoice {
    match canonical {
        Some(c) if c == master_pubkey && c != device_pubkey => SignerChoice::Master,
        _ => SignerChoice::Device,
    }
}

/// What a successful auth hands back: the session token plus the identity the
/// hub attributes it to. The second half is not cosmetic — a hub that has
/// never seen this identity seats the *master* named in our self-signed cert
/// as the user, so signing a DM envelope or publishing a DH key as this
/// device's own key is rejected. See HubSession::canonical_pubkey.
pub struct AuthOutcome {
    pub token: String,
    pub canonical_pubkey: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn credentials(seed: [u8; 32], master_seed: Option<[u8; 32]>) -> AuthCredentials {
        let public_key_hex = SdkIdentity::from_seed(seed).public_key_hex();
        AuthCredentials {
            public_key_hex,
            seed: Zeroizing::new(seed),
            master_seed: master_seed.map(Zeroizing::new),
            master_pubkey: master_seed.map(|s| SdkIdentity::from_seed(s).public_key_hex()),
            cert: None,
            dh_scalar: None,
            security_nonce: 0,
            security_level: 0,
        }
    }

    // A voice room publishes the DH record under the key the hub seated the
    // session as, and only the key that is that name can sign it.
    #[test]
    fn a_voice_dh_record_is_signed_by_whoever_the_hub_seated() {
        let creds = credentials([1; 32], Some([2; 32]));
        let master = SdkIdentity::from_seed([2; 32]).public_key_hex();
        let device = SdkIdentity::from_seed([1; 32]).public_key_hex();

        assert_eq!(creds.dh_signer(&master).public_key_hex(), master);
        assert_eq!(creds.dh_signer(&device).public_key_hex(), device);
        let message = b"record";
        assert_eq!(
            creds.dh_signer(&master).sign(message),
            SdkIdentity::from_seed([2; 32]).sign(message)
        );
    }

    #[test]
    fn a_paired_device_names_the_canonical_identity_and_cannot_sign_for_it() {
        let creds = credentials([1; 32], None);
        let canonical = "ca".repeat(32);
        let signer = creds.dh_signer(&canonical);
        assert_eq!(signer.public_key_hex(), canonical);
        assert_eq!(signer.sign(b"record"), [0; 64]);
    }

    // The hub seats an identity it meets through a self-signed cert as the
    // *master* named in that cert, and then verifies everything we send
    // against it. Signing as the device key there is what made a desktop DM
    // reach nothing at all: the hub answered "Invalid envelope signature" and
    // the row was never written.
    #[test]
    fn the_signer_follows_whichever_key_the_hub_seated() {
        let device = "de".repeat(32);
        let master = "ma".repeat(32);

        assert!(matches!(
            choose_signer(Some(&master), &device, &master),
            SignerChoice::Master
        ));
        assert!(matches!(
            choose_signer(Some(&device), &device, &master),
            SignerChoice::Device
        ));
        // No session yet — the device key is the only answer available.
        assert!(matches!(
            choose_signer(None, &device, &master),
            SignerChoice::Device
        ));
        // A canonical neither key can sign as: claim what we are, let the hub
        // say no.
        assert!(matches!(
            choose_signer(Some(&"ff".repeat(32)), &device, &master),
            SignerChoice::Device
        ));
    }

    // The hub verifies this cert's signature against the master named inside
    // it, and links that master to the roster pubkey. Get either half wrong
    // and nothing reports it: auth still succeeds, the link is just never
    // made, and the identity stays invisible to every home-hub lookup.
    #[test]
    fn an_entropy_holding_identity_signs_a_cert_the_hub_will_accept() {
        let identity = Identity::generate();
        let creds = credentials_of(&identity).expect("credentials of a generated identity");

        let cert = creds
            .self_signed_cert("https://hub.example/")
            .expect("an identity holding entropy can always sign for itself");

        cert.verify().expect("cert must verify against its master");
        assert_eq!(cert.subkey_pubkey, creds.public_key_hex);
        assert_eq!(
            cert.master_pubkey,
            identity.master().unwrap().public_key_hex(),
            "the cert must name the master this seed derives, or the link points nowhere"
        );
        assert_eq!(creds.cert_subject(), cert.master_pubkey);
        // Trailing slash stripped: the designation and the fallback list are
        // compared as strings, so two spellings of one hub are two hubs.
        assert_eq!(cert.fallback_hubs, vec!["https://hub.example".to_string()]);
    }

    #[test]
    fn a_paired_identity_has_nothing_to_self_sign() {
        let identity = Identity::generate();
        let mut creds = credentials_of(&identity).unwrap();
        creds.master_seed = None;
        assert!(creds.self_signed_cert("https://hub.example").is_none());
    }
}
