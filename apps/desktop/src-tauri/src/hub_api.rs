//! Requests to a hub the user is signed in to.
//!
//! Every one goes through the hub session's SDK `Client`, which attaches the
//! bearer, repeats what may be repeated and logs in again once on a 401. Only
//! what is not a session call (a probe before login, the directory site, the
//! updater) builds its own `reqwest` request.

use reqwest::{Method, StatusCode};
use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::Value;
use wavvon_sdk::{Client, Error};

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

    /// One typed operation of the SDK, answered as `HubRequest::send` answers:
    /// whatever the hub said, with its status, and `NoAnswer` only when
    /// nothing answered. `f` builds the operation on the generated client,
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

    /// `op`, with a non-2xx status as the error, as `HubRequest::send_ok`.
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
        let resp = self.op(f).await.map_err(|e| format!("Failed: {e}"))?;
        if !resp.status().is_success() {
            return Err(resp.text());
        }
        Ok(resp)
    }

    /// `op_ok`, then the body read as `D`, as `HubRequest::send_json`. Use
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

    pub(crate) fn get(&self, path: impl Into<String>) -> HubRequest {
        self.request(Method::GET, path)
    }

    pub(crate) fn post(&self, path: impl Into<String>) -> HubRequest {
        self.request(Method::POST, path)
    }

    pub(crate) fn patch(&self, path: impl Into<String>) -> HubRequest {
        self.request(Method::PATCH, path)
    }

    pub(crate) fn delete(&self, path: impl Into<String>) -> HubRequest {
        self.request(Method::DELETE, path)
    }

    /// `path` is the route on the hub, starting with `/`.
    pub(crate) fn request(&self, method: Method, path: impl Into<String>) -> HubRequest {
        HubRequest {
            client: self.client.clone(),
            method,
            path: path.into(),
            query: Vec::new(),
            body: Ok(Body::None),
        }
    }
}

enum Body {
    None,
    Json(Value),
    Bytes {
        content_type: String,
        bytes: Vec<u8>,
    },
}

#[must_use]
pub(crate) struct HubRequest {
    client: Client,
    method: Method,
    path: String,
    query: Vec<(String, String)>,
    body: Result<Body, String>,
}

impl HubRequest {
    pub(crate) fn query<K: AsRef<str>, V: ToString>(mut self, pairs: &[(K, V)]) -> Self {
        self.query.extend(
            pairs
                .iter()
                .map(|(k, v)| (k.as_ref().to_string(), v.to_string())),
        );
        self
    }

    pub(crate) fn json<T: Serialize + ?Sized>(mut self, body: &T) -> Self {
        self.body = serde_json::to_value(body)
            .map(Body::Json)
            .map_err(|e| e.to_string());
        self
    }

    pub(crate) fn bytes(mut self, content_type: &str, bytes: Vec<u8>) -> Self {
        self.body = Ok(Body::Bytes {
            content_type: content_type.to_string(),
            bytes,
        });
        self
    }

    pub(crate) fn multipart(self, form: Multipart) -> Self {
        let (content_type, bytes) = form.finish();
        self.bytes(&content_type, bytes)
    }

    /// The hub's answer, whatever its status: a 429 or 5xx that outlasted the
    /// retries comes back too, so a slowmode refusal keeps saying how long to
    /// wait.
    pub(crate) async fn send(self) -> Result<HubAnswer, NoAnswer> {
        if !self.path.starts_with('/') {
            return Err(NoAnswer(format!("not a hub route: {}", self.path)));
        }
        let query: Vec<(&str, String)> = self
            .query
            .iter()
            .map(|(k, v)| (k.as_str(), v.clone()))
            .collect();
        let (client, method, path) = (&self.client, self.method, &self.path);
        let resp = match self.body.map_err(NoAnswer)? {
            Body::None => client.request(method, path, &query, None).await,
            Body::Json(v) => client.request(method, path, &query, Some(&v)).await,
            Body::Bytes {
                content_type,
                bytes,
            } => {
                let first = client
                    .request_raw(method.clone(), path, &query, &content_type, bytes.clone())
                    .await;
                match first {
                    // The SDK has logged in again by now, but leaves sending
                    // the body a second time to the caller.
                    Ok(r) if r.status == StatusCode::UNAUTHORIZED.as_u16() => {
                        client
                            .request_raw(method, path, &query, &content_type, bytes)
                            .await
                    }
                    other => other,
                }
            }
        };
        let resp = match resp {
            Ok(resp) => resp,
            Err(Error::Transient {
                answer: Some(last), ..
            }) => last,
            // The hub refused to sign us in again: its words answer this call.
            Err(Error::Status { status, body }) => {
                return Ok(HubAnswer {
                    status: StatusCode::from_u16(status).map_err(|e| NoAnswer(e.to_string()))?,
                    body: body.into(),
                })
            }
            Err(e) => return Err(NoAnswer(sdk_error_text(&e))),
        };
        Ok(HubAnswer {
            status: StatusCode::from_u16(resp.status).map_err(|e| NoAnswer(e.to_string()))?,
            body: resp.body,
        })
    }

    /// `send`, with a non-2xx status as the error: the body the hub explained
    /// itself in.
    pub(crate) async fn send_ok(self) -> Result<HubAnswer, String> {
        let resp = self.send().await.map_err(|e| format!("Failed: {e}"))?;
        if !resp.status().is_success() {
            return Err(resp.text());
        }
        Ok(resp)
    }

    /// `send_ok`, then the body deserialized as `T`.
    pub(crate) async fn send_json<T: DeserializeOwned>(self) -> Result<T, String> {
        self.send_ok()
            .await?
            .json()
            .map_err(|e| format!("Invalid: {e}"))
    }
}

/// The answer of an `op`, read the way the commands that predate it read their
/// own: "Request failed: ..." when nothing answered, the hub's words on a
/// refusal, "Invalid response: ..." on a body that does not parse.
pub(crate) fn read_answer<T: DeserializeOwned>(
    res: Result<HubAnswer, NoAnswer>,
) -> Result<T, String> {
    let resp = res.map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    resp.json().map_err(|e| format!("Invalid response: {e}"))
}

/// `read_answer` for a call whose answer nobody reads.
pub(crate) fn read_ok(res: Result<HubAnswer, NoAnswer>) -> Result<(), String> {
    let resp = res.map_err(|e| format!("Request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text());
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
        return Err(resp.text());
    }
    resp.json()
}

/// `plain_json` for a call whose answer nobody reads.
pub(crate) fn plain_ok(res: Result<HubAnswer, NoAnswer>) -> Result<(), String> {
    let resp = res.map_err(String::from)?;
    if !resp.status().is_success() {
        return Err(resp.text());
    }
    Ok(())
}

/// The answer of an `op` for the commands that report a refusal only as
/// `HTTP <status>`, and a missing answer as it is.
pub(crate) fn status_answer(res: Result<HubAnswer, NoAnswer>) -> Result<HubAnswer, String> {
    let resp = res.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status()));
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
        Error::Status { body, .. } if !body.trim().is_empty() => body.clone(),
        other => other.to_string(),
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

    pub(crate) fn json<T: DeserializeOwned>(&self) -> Result<T, String> {
        serde_json::from_slice(&self.body).map_err(|e| e.to_string())
    }

    pub(crate) fn into_bytes(self) -> Vec<u8> {
        self.body
    }
}

/// A `multipart/form-data` body held in memory, so it can be sent again after
/// a re-login (`reqwest`'s own form is a stream and goes out once).
pub(crate) struct Multipart {
    boundary: String,
    body: Vec<u8>,
}

/// A quoted header parameter. The hub keeps what it reads, so a quote is escaped
/// with a backslash, which it undoes, and not as `%22`, which it does not.
fn param(value: &str) -> String {
    value
        .replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('\r', "%0D")
        .replace('\n', "%0A")
}

impl Multipart {
    pub(crate) fn new() -> Self {
        Self {
            boundary: format!("wavvon-{:032x}", rand::random::<u128>()),
            body: Vec::new(),
        }
    }

    pub(crate) fn text(mut self, name: &str, value: &str) -> Self {
        self.open(name, "");
        self.body.extend_from_slice(value.as_bytes());
        self.body.extend_from_slice(b"\r\n");
        self
    }

    /// A file part. Fails on a `mime` that is not one, before anything is sent.
    pub(crate) fn file(
        mut self,
        name: &str,
        filename: &str,
        mime: Option<&str>,
        bytes: &[u8],
    ) -> Result<Self, String> {
        let mut rest = format!("; filename=\"{}\"", param(filename));
        if let Some(mime) = mime {
            mime.parse::<mime_guess::Mime>()
                .map_err(|e| e.to_string())?;
            rest.push_str("\r\nContent-Type: ");
            rest.push_str(mime);
        }
        self.open(name, &rest);
        self.body.extend_from_slice(bytes);
        self.body.extend_from_slice(b"\r\n");
        Ok(self)
    }

    fn open(&mut self, name: &str, rest: &str) {
        self.body.extend_from_slice(
            format!(
                "--{}\r\nContent-Disposition: form-data; name=\"{}\"{rest}\r\n\r\n",
                self.boundary,
                param(name)
            )
            .as_bytes(),
        );
    }

    fn finish(mut self) -> (String, Vec<u8>) {
        self.body
            .extend_from_slice(format!("--{}--\r\n", self.boundary).as_bytes());
        (
            format!("multipart/form-data; boundary={}", self.boundary),
            self.body,
        )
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
    async fn a_call_carries_the_session_token_and_its_query() {
        let (hub, seen) = hub(vec![(200, "[]")]).await;
        let _: Vec<Value> = hub
            .get("/users")
            .query(&[("q", "a b&c")])
            .send_json()
            .await
            .unwrap();
        let sent = seen.lock().unwrap()[0].to_ascii_lowercase();
        assert!(sent.starts_with("get /users?q=a+b%26c "), "{sent}");
        assert!(sent.contains("authorization: bearer tok"), "{sent}");
    }

    #[tokio::test]
    async fn a_refusal_is_the_hubs_own_words() {
        let (hub, seen) = hub(vec![(403, "not yours")]).await;
        let err = hub.delete("/x").send_ok().await.err().unwrap();
        assert_eq!(err, "not yours");
        assert_eq!(seen.lock().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn a_refused_login_answers_in_the_hubs_own_words() {
        let (hub, _) = hub(vec![(401, ""), (403, "User is banned")]).await;
        let answer = hub.get("/me").send().await.unwrap();
        assert_eq!(answer.status(), 403);
        assert_eq!(answer.text(), "User is banned");
    }

    #[tokio::test]
    async fn a_write_is_not_repeated_after_a_5xx_and_keeps_the_answer() {
        let (hub, seen) = hub(vec![(503, "full"), (200, "")]).await;
        let resp = hub
            .post("/x")
            .json(&serde_json::json!({}))
            .send()
            .await
            .unwrap();
        assert_eq!(
            (resp.status().as_u16(), resp.text().as_str()),
            (503, "full")
        );
        assert_eq!(seen.lock().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn an_upload_is_a_form_with_every_part() {
        let (hub, seen) = hub(vec![(200, "")]).await;
        let form = Multipart::new()
            .text("name", "wave")
            .file("file", "a\"b.png", Some("image/png"), b"PIXELS")
            .unwrap();
        hub.post("/up").multipart(form).send_ok().await.unwrap();
        let sent = seen.lock().unwrap()[0].clone();
        assert!(
            sent.contains("multipart/form-data; boundary=wavvon-"),
            "{sent}"
        );
        assert!(sent.contains("name=\"name\"\r\n\r\nwave\r\n"), "{sent}");
        assert!(
            sent.contains("name=\"file\"; filename=\"a\\\"b.png\"\r\nContent-Type: image/png\r\n\r\nPIXELS\r\n"),
            "{sent}"
        );
        assert!(sent.ends_with("--\r\n"), "{sent}");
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
    async fn a_whole_url_is_refused() {
        let (hub, seen) = hub(vec![(200, "")]).await;
        assert!(hub.get("https://elsewhere.test/x").send().await.is_err());
        assert!(seen.lock().unwrap().is_empty());
    }
}
