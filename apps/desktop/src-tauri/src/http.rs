//! The request shape most hub commands share: send, refuse a non-2xx with the
//! hub's own body as the error, then read the answer.
//!
//! Sending goes through the SDK's retry rules (`wavvon_sdk::retry`), so the
//! shell and every other client agree on what may be repeated: a read is sent
//! again after a 429, 408, 5xx or a dropped connection; a POST or PATCH only
//! after a 429, because after anything else the hub may already have acted.

use std::future::Future;
use std::time::Duration;

use wavvon_sdk::retry::{classify, may_repeat, RetryPolicy, Verdict};

/// How long one attempt may take. A request that carries its own timeout
/// keeps it.
const ATTEMPT_TIMEOUT: Duration = Duration::from_secs(30);

const MAX_ATTEMPTS: u32 = 3;

/// `send`, with the SDK's retry rules.
///
/// An answer the rules call final comes back as it is, whatever its status;
/// a read that kept meeting a 5xx comes back as the last such response, so
/// the hub's own body still reaches the user. A body that cannot be cloned (a
/// multipart upload) is sent once, with no timeout: a large file must not be
/// cut by the one meant for small calls.
pub(crate) async fn send_retrying(
    req: reqwest::RequestBuilder,
) -> reqwest::Result<reqwest::Response> {
    let (client, built) = req.build_split();
    let built = built?;
    if built.try_clone().is_none() {
        return client.execute(built).await;
    }
    let method = built.method().clone();
    let path = built.url().path().to_string();
    let policy = RetryPolicy {
        max_attempts: MAX_ATTEMPTS,
        ..RetryPolicy::default()
    };
    let mut attempt = 0;
    loop {
        let Some(mut this) = built.try_clone() else {
            return client.execute(built).await;
        };
        if this.timeout().is_none() {
            *this.timeout_mut() = Some(ATTEMPT_TIMEOUT);
        }
        attempt += 1;
        let spent = attempt >= policy.max_attempts;
        match client.execute(this).await {
            Ok(resp) => {
                let status = resp.status().as_u16();
                if spent
                    || classify(status) != Verdict::Retry
                    || !may_repeat(&method, &path, Some(status))
                {
                    return Ok(resp);
                }
            }
            Err(e) => {
                if spent || e.is_builder() || !may_repeat(&method, &path, None) {
                    return Err(e);
                }
            }
        }
        tokio::time::sleep(policy.delay(attempt - 1)).await;
    }
}

/// `.send_retrying()` on a request builder, where `.send()` would go.
pub(crate) trait SendRetrying {
    fn send_retrying(self) -> impl Future<Output = reqwest::Result<reqwest::Response>> + Send;
}

impl SendRetrying for reqwest::RequestBuilder {
    fn send_retrying(self) -> impl Future<Output = reqwest::Result<reqwest::Response>> + Send {
        send_retrying(self)
    }
}

/// Sends `req`; a transport failure or a non-2xx status becomes the error,
/// the latter carrying the response body the hub explained itself in.
pub(crate) async fn send_ok(req: reqwest::RequestBuilder) -> Result<reqwest::Response, String> {
    let resp = send_retrying(req)
        .await
        .map_err(|e| format!("Failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(resp.text().await.unwrap_or_default());
    }
    Ok(resp)
}

/// `send_ok`, then the body deserialized as `T`.
pub(crate) async fn send_json<T: serde::de::DeserializeOwned>(
    req: reqwest::RequestBuilder,
) -> Result<T, String> {
    send_ok(req)
        .await?
        .json()
        .await
        .map_err(|e| format!("Invalid: {e}"))
}

/// Options for an SDK hub call that reuses the shell's `reqwest` client, so
/// its timeout and TLS roots apply.
pub(crate) fn hub_call_opts(client: &reqwest::Client) -> wavvon_sdk::HubCallOptions {
    wavvon_sdk::HubCallOptions {
        http: Some(client.clone()),
        ..Default::default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    /// A one-thread HTTP server that answers each connection with the next
    /// status in `statuses` (the last repeats), counting the requests.
    async fn server(statuses: Vec<u16>) -> (String, Arc<AtomicUsize>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let hits = Arc::new(AtomicUsize::new(0));
        let seen = hits.clone();
        tokio::spawn(async move {
            loop {
                let Ok((mut sock, _)) = listener.accept().await else {
                    return;
                };
                let n = seen.fetch_add(1, Ordering::SeqCst);
                let status = statuses[n.min(statuses.len() - 1)];
                let mut buf = [0u8; 4096];
                let _ = sock.read(&mut buf).await;
                let body = format!("status {status}");
                let reply = format!(
                    "HTTP/1.1 {status} X\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = sock.write_all(reply.as_bytes()).await;
            }
        });
        (format!("http://{addr}"), hits)
    }

    #[tokio::test]
    async fn a_read_is_repeated_after_a_5xx() {
        let (url, hits) = server(vec![503, 200]).await;
        let resp = send_retrying(reqwest::Client::new().get(format!("{url}/x")))
            .await
            .unwrap();
        assert_eq!(resp.status(), 200);
        assert_eq!(hits.load(Ordering::SeqCst), 2);
    }

    #[tokio::test]
    async fn a_write_is_not_repeated_after_a_5xx() {
        let (url, hits) = server(vec![503, 200]).await;
        let err = send_ok(reqwest::Client::new().post(format!("{url}/x")))
            .await
            .unwrap_err();
        assert_eq!(err, "status 503");
        assert_eq!(hits.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn a_write_is_repeated_after_a_429() {
        let (url, hits) = server(vec![429, 200]).await;
        let resp = send_retrying(reqwest::Client::new().patch(format!("{url}/x")))
            .await
            .unwrap();
        assert_eq!(resp.status(), 200);
        assert_eq!(hits.load(Ordering::SeqCst), 2);
    }

    #[tokio::test]
    async fn a_read_that_keeps_failing_returns_the_hubs_last_answer() {
        let (url, hits) = server(vec![502]).await;
        let err = send_ok(reqwest::Client::new().get(format!("{url}/x")))
            .await
            .unwrap_err();
        assert_eq!(err, "status 502");
        assert_eq!(hits.load(Ordering::SeqCst), MAX_ATTEMPTS as usize);
    }

    #[tokio::test]
    async fn an_answer_is_final_for_a_client_error() {
        let (url, hits) = server(vec![404, 200]).await;
        let err = send_ok(reqwest::Client::new().get(format!("{url}/x")))
            .await
            .unwrap_err();
        assert_eq!(err, "status 404");
        assert_eq!(hits.load(Ordering::SeqCst), 1);
    }
}
