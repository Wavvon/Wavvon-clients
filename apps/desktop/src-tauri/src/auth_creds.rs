use wavvon_sdk::{
    AuthSession, CertificationProvider, Client, ConnectOptions, Error, Identity as SdkIdentity,
};

/// How long one attempt of a hub call may take (an upload is not held to it).
const ATTEMPT_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(30);

const MAX_ATTEMPTS: u32 = 3;

/// Who signs in and what it presents: the account's SDK identity. Every
/// device of an identity, the master included, logs in with its own subkey and
/// the cert its era's controller signed; the chain rides along at auth
/// (identity-control.md §5). The SDK's `Client` runs the actual login
/// (challenge, bound scheme, farm choice, invite redemption, key rotation
/// check).
pub struct AuthCredentials {
    identity: SdkIdentity,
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
    /// The hub answered and will not let this person in (403), in its words.
    Refused(String),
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
            LoginError::Refused(msg) | LoginError::Failed(msg) => msg,
        }
    }
}

impl AuthCredentials {
    pub fn new(identity: SdkIdentity) -> Self {
        Self { identity }
    }

    /// This device's subkey: what a hub sees it sign with.
    pub fn subkey_pubkey(&self) -> String {
        self.identity.public_key_hex()
    }

    /// Who this identity's certificates are issued to: the identity id.
    pub fn cert_subject(&self) -> String {
        self.identity.identity_id()
    }

    /// The connect options every `Client` this shell builds starts from: the
    /// injected HTTP client, the certification provider and the hub-key pin.
    fn connect_options(&self, http: &reqwest::Client, opts: LoginOptions<'_>) -> ConnectOptions {
        let provider = CertificationProvider::new(move |ctx| async move {
            crate::certs::presentable_certs(&ctx.auth_url, &ctx.identity_id).await
        });
        ConnectOptions {
            invite_code: opts.invite_code.map(str::to_string),
            challenge_token: opts.challenge_token.map(str::to_string),
            alliance_voice_grant: opts.alliance_voice_grant.cloned(),
            hub_public_key: opts.known_hub_key.map(str::to_string),
            certification_provider: Some(provider),
            http: Some(http.clone()),
            ..Default::default()
        }
    }

    /// Publishes this device's DM key on the first of `home_hubs` that takes it,
    /// which hands it to the others. Until then nobody can write to it.
    pub async fn publish_device_key(
        &self,
        home_hubs: &[String],
        http: &reqwest::Client,
        store: std::sync::Arc<dyn wavvon_sdk::StateStore>,
    ) {
        for hub in home_hubs {
            let mut connect = self.connect_options(http, LoginOptions::default());
            connect.store = Some(store.clone());
            connect.retry.max_attempts = 1;
            let publish = async {
                let client = Client::connect(hub, self.identity.clone(), connect).await?;
                client.devices().ensure_published().await
            };
            match tokio::time::timeout(ATTEMPT_TIMEOUT, publish).await {
                Ok(Ok(_)) => return,
                Ok(Err(e)) => eprintln!("identity: {hub} did not take the new device's key: {e}"),
                Err(_) => eprintln!("identity: {hub} did not answer the new device"),
            }
        }
    }

    /// The `Client` a hub session lives on, adopting the login just made: the
    /// socket and every REST call share it, so it signs in again once for all of
    /// them when the token dies. `store` is the account's key store (device DM
    /// key, pins, ratchets).
    pub async fn adopt_session(
        &self,
        hub_url: &str,
        session: AuthSession,
        known_hub_key: Option<&str>,
        store: std::sync::Arc<dyn wavvon_sdk::StateStore>,
    ) -> Result<Client, String> {
        let http = reqwest::Client::builder()
            .timeout(ATTEMPT_TIMEOUT)
            .build()
            .map_err(|e| e.to_string())?;
        let mut connect = self.connect_options(
            &http,
            LoginOptions {
                known_hub_key,
                ..Default::default()
            },
        );
        connect.session = Some(session);
        connect.store = Some(store);
        // A person is waiting on every call.
        connect.retry.max_attempts = MAX_ATTEMPTS;
        Client::connect(hub_url, self.identity.clone(), connect)
            .await
            .map_err(|e| e.to_string())
    }

    /// A client on an allied hub's session confined to one voice room: the grant our own
    /// hub minted is redeemed there.
    pub async fn visitor_client(
        &self,
        owner_url: &str,
        minted: &serde_json::Value,
        http: &reqwest::Client,
        store: std::sync::Arc<dyn wavvon_sdk::StateStore>,
    ) -> Result<Client, String> {
        let mut connect = self.connect_options(
            http,
            LoginOptions {
                alliance_voice_grant: minted.get("grant"),
                known_hub_key: minted["owner_hub_pubkey"].as_str(),
                ..Default::default()
            },
        );
        connect.store = Some(store);
        Client::connect(owner_url, self.identity.clone(), connect)
            .await
            .map_err(|e| e.to_string())
    }

    /// Sign in to a hub through the SDK. Returns the session the hub seated
    /// this device in: the identity id, whichever device signs.
    pub async fn authenticate(
        &self,
        hub_url: &str,
        http: &reqwest::Client,
        opts: LoginOptions<'_>,
    ) -> Result<AuthSession, LoginError> {
        let failed = |e: String| LoginError::Failed(e);
        let connect = self.connect_options(http, opts);
        let client = Client::connect(hub_url, self.identity.clone(), connect)
            .await
            .map_err(|e| match e {
                Error::HubIdentityChanged { .. } => LoginError::HubIdentityChanged,
                Error::Status {
                    status: 403, body, ..
                } => LoginError::Refused(body),
                // The hub's own words, without the status in front.
                Error::Status { body, .. } if !body.trim().is_empty() => failed(body),
                other => failed(other.to_string()),
            })?;
        client
            .session()
            .ok_or_else(|| failed("signed in but no session".to_string()))
    }
}

/// The active account's credentials.
pub fn load_active_credentials() -> Result<AuthCredentials, String> {
    Ok(AuthCredentials::new(crate::accounts::active_identity()?))
}
