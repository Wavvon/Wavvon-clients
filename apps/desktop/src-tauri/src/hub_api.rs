//! Requests to a hub the user is signed in to.
//!
//! Every one goes through the hub session's SDK `Client`, which attaches the
//! bearer, repeats what may be repeated and logs in again once on a 401. Only
//! what is not a session call (a probe before login, the directory site, the
//! updater) builds its own `reqwest` request.

use reqwest::StatusCode;
use serde::de::DeserializeOwned;
use serde_json::Value;
use wavvon_sdk::{Client, Error};

/// Names the channel a poll, an event or a message is in, for the calls whose
/// path does not: the hub finds an ally's by it.
macro_rules! with_channel {
    ($req:expr, $channel_id:expr) => {
        match $channel_id {
            Some(id) => $req.channel_id(id),
            None => $req,
        }
    };
}
pub(crate) use with_channel;

/// The hub gave no answer, or refused to sign us in again.
#[derive(Debug)]
pub(crate) struct NoAnswer(String);

impl std::fmt::Display for NoAnswer {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl From<NoAnswer> for String {
    fn from(e: NoAnswer) -> Self {
        e.0
    }
}

/// One hub session, as the commands use it.
#[derive(Clone)]
pub(crate) struct HubApi {
    client: Client,
    hub_url: String,
}

impl HubApi {
    pub(crate) fn new(client: Client, hub_url: &str) -> Self {
        Self {
            client,
            hub_url: hub_url.trim_end_matches('/').to_string(),
        }
    }

    pub(crate) fn client(&self) -> &Client {
        &self.client
    }

    /// The hub's address, without a trailing slash.
    pub(crate) fn hub_url(&self) -> &str {
        &self.hub_url
    }

    /// One typed operation of the SDK: whatever the hub said, with its status
    /// (a refused re-login included), and `NoAnswer` only when nothing
    /// answered. `f` builds the operation on the generated client,
    /// e.g. `|api| async move { api.get_hub_settings().send().await }`.
    pub(crate) async fn op<T, E, F, Fut>(&self, f: F) -> Result<HubAnswer, NoAnswer>
    where
        F: Fn(wavvon_sdk::generated::Client) -> Fut,
        Fut: std::future::Future<
            Output = Result<
                wavvon_sdk::generated::ResponseValue<T>,
                wavvon_sdk::generated::Error<E>,
            >,
        >,
        E: std::fmt::Debug,
    {
        let resp = self
            .client
            .call_raw(f)
            .await
            .map_err(|e| NoAnswer(sdk_error_text(&e)))?;
        Ok(HubAnswer {
            status: StatusCode::from_u16(resp.status).map_err(|e| NoAnswer(e.to_string()))?,
            body: resp.body,
        })
    }

    /// `op`, with a non-2xx status as the error: the hub's own words.
    pub(crate) async fn op_ok<T, E, F, Fut>(&self, f: F) -> Result<HubAnswer, String>
    where
        F: Fn(wavvon_sdk::generated::Client) -> Fut,
        Fut: std::future::Future<
            Output = Result<
                wavvon_sdk::generated::ResponseValue<T>,
                wavvon_sdk::generated::Error<E>,
            >,
        >,
        E: std::fmt::Debug,
    {
        let resp = self.op(f).await.map_err(String::from)?;
        if !resp.status().is_success() {
            return Err(resp.refusal());
        }
        Ok(resp)
    }

    /// `op_ok`, then the body read as `D`. Use
    /// `serde_json::Value` to relay an answer as the hub sent it.
    pub(crate) async fn op_json<D: DeserializeOwned, T, E, F, Fut>(&self, f: F) -> Result<D, String>
    where
        F: Fn(wavvon_sdk::generated::Client) -> Fut,
        Fut: std::future::Future<
            Output = Result<
                wavvon_sdk::generated::ResponseValue<T>,
                wavvon_sdk::generated::Error<E>,
            >,
        >,
        E: std::fmt::Debug,
    {
        self.op_ok(f)
            .await?
            .json()
            .map_err(|e| format!("Invalid: {e}"))
    }
}

/// The answer of an `op`: "The hub is not answering" bare, as the frontend
/// words it, the hub's words on a refusal, "Invalid response: ..." on a body
/// that does not parse.
pub(crate) fn read_answer<T: DeserializeOwned>(
    res: Result<HubAnswer, NoAnswer>,
) -> Result<T, String> {
    let resp = res.map_err(String::from)?;
    if !resp.status().is_success() {
        return Err(resp.refusal());
    }
    resp.json().map_err(|e| format!("Invalid response: {e}"))
}

/// `read_answer` for a call whose answer nobody reads.
pub(crate) fn read_ok(res: Result<HubAnswer, NoAnswer>) -> Result<(), String> {
    let resp = res.map_err(String::from)?;
    if !resp.status().is_success() {
        return Err(resp.refusal());
    }
    Ok(())
}

/// `read_answer` for the commands that always reported in the hub's own
/// words: a bare "The hub is not answering", the refusal as the hub wrote it,
/// and the parse failure as it is.
pub(crate) fn plain_json<T: DeserializeOwned>(
    res: Result<HubAnswer, NoAnswer>,
) -> Result<T, String> {
    let resp = res.map_err(String::from)?;
    if !resp.status().is_success() {
        return Err(resp.refusal());
    }
    resp.json()
}

/// `plain_json` for a call whose answer nobody reads.
pub(crate) fn plain_ok(res: Result<HubAnswer, NoAnswer>) -> Result<(), String> {
    let resp = res.map_err(String::from)?;
    if !resp.status().is_success() {
        return Err(resp.refusal());
    }
    Ok(())
}

/// The answer of an `op`, a missing answer as it is. A refusal is the hub's
/// own words, as web shows them (#961).
pub(crate) fn status_answer(res: Result<HubAnswer, NoAnswer>) -> Result<HubAnswer, String> {
    let resp = res.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(resp.refusal());
    }
    Ok(resp)
}

/// A JSON body from the shell, read as the generated request type; one that
/// does not fit is refused with the reason instead of being sent.
pub(crate) fn typed_body<B: DeserializeOwned>(body: Value) -> Result<B, String> {
    serde_json::from_value(body).map_err(|e| format!("Invalid: {e}"))
}

/// What an SDK failure says to the person using the app.
pub(crate) fn sdk_error_text(e: &Error) -> String {
    match e {
        Error::Transient {
            answer: None, last, ..
        } => {
            eprintln!("[hub] no answer: {last}");
            "The hub is not answering".to_string()
        }
        Error::Status { status, body, .. } => refusal_text(*status, body.as_bytes()),
        Error::Transient {
            answer: Some(answer),
            ..
        } => refusal_text(answer.status, &answer.body),
        other => other.to_string(),
    }
}

/// The hub's own words, or its status as the SDK writes one with none: the
/// frontend words that for the person.
fn refusal_text(status: u16, body: &[u8]) -> String {
    let text = String::from_utf8_lossy(body);
    if text.trim().is_empty() {
        format!("hub answered {status}:")
    } else {
        text.into_owned()
    }
}

pub(crate) struct HubAnswer {
    status: StatusCode,
    body: Vec<u8>,
}

impl HubAnswer {
    pub(crate) fn status(&self) -> StatusCode {
        self.status
    }

    pub(crate) fn text(&self) -> String {
        String::from_utf8_lossy(&self.body).into_owned()
    }

    pub(crate) fn refusal(&self) -> String {
        refusal_text(self.status.as_u16(), &self.body)
    }

    pub(crate) fn json<T: DeserializeOwned>(&self) -> Result<T, String> {
        serde_json::from_slice(&self.body).map_err(|e| e.to_string())
    }

    pub(crate) fn into_bytes(self) -> Vec<u8> {
        self.body
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use wavvon_sdk::{AuthSession, ConnectOptions, Identity};

    /// Answers each request with the next `(status, body)` (the last repeats)
    /// and keeps what was sent, headers and body.
    async fn hub(answers: Vec<(u16, &'static str)>) -> (HubApi, Arc<Mutex<Vec<String>>>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = seen.clone();
        tokio::spawn(async move {
            loop {
                let Ok((mut sock, _)) = listener.accept().await else {
                    return;
                };
                let mut raw = Vec::new();
                let mut buf = [0u8; 4096];
                loop {
                    let n = sock.read(&mut buf).await.unwrap_or(0);
                    raw.extend_from_slice(&buf[..n]);
                    let text = String::from_utf8_lossy(&raw).to_ascii_lowercase();
                    let want = text
                        .split("content-length: ")
                        .nth(1)
                        .and_then(|r| r.split("\r\n").next())
                        .and_then(|n| n.parse::<usize>().ok())
                        .unwrap_or(0);
                    let got = text.split_once("\r\n\r\n").map(|(_, b)| b.len());
                    if n == 0 || got.is_some_and(|got| got >= want) {
                        break;
                    }
                }
                // What `Client::connect` reads before anything else.
                let (status, body) = if raw.starts_with(b"GET /info ") {
                    (
                        200,
                        r#"{"name":"t","public_key":"k","version":"0","capabilities":[]}"#,
                    )
                } else {
                    let mut log = log.lock().unwrap();
                    log.push(String::from_utf8_lossy(&raw).into_owned());
                    answers[(log.len() - 1).min(answers.len() - 1)]
                };
                let reply = format!(
                    "HTTP/1.1 {status} X\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = sock.write_all(reply.as_bytes()).await;
            }
        });
        let client = Client::connect(
            &url,
            Identity::from_seed([7; 32]),
            ConnectOptions {
                session: Some(AuthSession {
                    token: "tok".into(),
                    scope: "member".into(),
                    canonical_pubkey: "me".into(),
                }),
                ..Default::default()
            },
        )
        .await
        .unwrap();
        (HubApi::new(client, &format!("{url}/")), seen)
    }

    #[tokio::test]
    async fn an_op_carries_the_session_token_and_its_query() {
        let (hub, seen) = hub(vec![(200, "[]")]).await;
        let _: Vec<Value> = hub
            .op_json(|api| async move { api.list_users().q("a b&c").send().await })
            .await
            .unwrap();
        let sent = seen.lock().unwrap()[0].to_ascii_lowercase();
        assert!(sent.starts_with("get /users?q=a+b%26c "), "{sent}");
        assert!(sent.contains("authorization: bearer tok"), "{sent}");
    }

    /// The frontend words a refusal by its text, so the SDK's sentence about
    /// its attempts must not be around it (Wavvon-clients#1125).
    #[test]
    fn a_hub_that_kept_failing_is_quoted() {
        let kept_failing = |body: &str| Error::Transient {
            attempts: 3,
            last: "HTTP 502".into(),
            answer: Some(wavvon_sdk::HubResponse {
                status: 502,
                body: body.into(),
            }),
        };
        let words = "No home hub of that master could be reached";
        assert_eq!(sdk_error_text(&kept_failing(words)), words);
        assert_eq!(sdk_error_text(&kept_failing("")), "hub answered 502:");
    }

    #[tokio::test]
    async fn a_refusal_is_the_hubs_own_words() {
        let (hub, seen) = hub(vec![(403, "not yours")]).await;
        let err = hub
            .op_ok(|api| async move { api.delete_me().send().await })
            .await
            .err()
            .unwrap();
        assert_eq!(err, "not yours");
        assert_eq!(seen.lock().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn a_refused_login_answers_in_the_hubs_own_words() {
        let (hub, _) = hub(vec![(401, ""), (403, "User is banned")]).await;
        let answer = hub
            .op(|api| async move { api.get_me().send().await })
            .await
            .unwrap();
        assert_eq!(answer.status(), 403);
        assert_eq!(answer.text(), "User is banned");
    }

    #[tokio::test]
    async fn a_write_is_not_repeated_after_a_5xx_and_keeps_the_answer() {
        let (hub, seen) = hub(vec![(503, "full"), (200, "")]).await;
        let resp = hub
            .op(|api| async move {
                api.update_me()
                    .body(wavvon_sdk::generated::types::UpdateMeBody::default())
                    .send()
                    .await
            })
            .await
            .unwrap();
        assert_eq!(
            (resp.status().as_u16(), resp.text().as_str()),
            (503, "full")
        );
        assert_eq!(seen.lock().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn an_op_is_read_as_the_older_commands_read_theirs() {
        let (hub, _) = hub(vec![(403, "not yours"), (200, "{}"), (200, "nope")]).await;
        let status = |hub: &HubApi| {
            let hub = hub.clone();
            async move {
                hub.op(|api| async move { api.get_lobby_status().send().await })
                    .await
            }
        };
        assert_eq!(
            read_answer::<Value>(status(&hub).await).unwrap_err(),
            "not yours"
        );
        assert!(read_ok(status(&hub).await).is_ok());
        let err = read_answer::<Value>(status(&hub).await).unwrap_err();
        assert!(err.starts_with("Invalid response: "), "{err}");
    }

    #[tokio::test]
    async fn an_admin_refusal_is_the_hubs_words_or_its_status() {
        let (hub, _) = hub(vec![(403, "Missing permission: audit.read"), (403, "")]).await;
        let log = |hub: &HubApi| {
            let hub = hub.clone();
            async move {
                hub.op(|api| async move { api.list_admin_audit_log().send().await })
                    .await
            }
        };
        assert_eq!(
            status_answer(log(&hub).await).err().unwrap(),
            "Missing permission: audit.read"
        );
        assert_eq!(
            status_answer(log(&hub).await).err().unwrap(),
            "hub answered 403:"
        );
    }
}
