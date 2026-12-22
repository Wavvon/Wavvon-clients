//! Requests made before there is a hub session (an admission challenge, a
//! hub's public pages), through the SDK's session-less client. A signed-in
//! call goes through `HubApi` instead.

use std::time::Duration;

use wavvon_sdk::retry::RetryPolicy;
use wavvon_sdk::{Error, PublicClient};

/// How long one attempt may take unless the caller asks for less.
pub(crate) const ATTEMPT_TIMEOUT: Duration = Duration::from_secs(30);

/// Attempts for a read someone is waiting on.
pub(crate) const MAX_ATTEMPTS: u32 = 3;

/// The SDK's session-less client for `hub_url`: `attempts` tries of at most
/// `timeout` each, under the SDK's retry rules.
pub(crate) fn public(
    hub_url: &str,
    attempts: u32,
    timeout: Duration,
) -> Result<PublicClient, Error> {
    let http = reqwest::Client::builder()
        .timeout(timeout)
        .build()
        .map_err(|e| Error::Request(e.to_string()))?;
    PublicClient::new(
        hub_url,
        &wavvon_sdk::HubCallOptions {
            http: Some(http),
            retry: RetryPolicy {
                max_attempts: attempts,
                ..RetryPolicy::default()
            },
        },
    )
}

/// `GET /info`, read afresh, as the hub sent it: a hub older or newer than
/// the spec is still read.
pub(crate) async fn info(
    hub_url: &str,
    attempts: u32,
    timeout: Duration,
) -> Result<serde_json::Value, Error> {
    public(hub_url, attempts, timeout)?
        .call_json(|api| async move { api.get_info().send().await })
        .await
}

/// The address a call to `path` went to, as reqwest named it in its errors.
pub(crate) fn url_of(hub_url: &str, path: &str) -> String {
    format!("{}{path}", hub_url.trim().trim_end_matches('/'))
}

/// What reqwest said of a body at `url` that was not the JSON expected; the
/// texts built on it predate the SDK.
pub(crate) fn undecodable(url: &str) -> String {
    format!("error decoding response body for url ({url})")
}

/// The status of a hub that answered and refused, including the last answer
/// of one that kept failing.
pub(crate) fn refused_status(e: &Error) -> Option<u16> {
    match e {
        Error::Status { status, .. } => Some(*status),
        Error::Transient {
            answer: Some(answer),
            ..
        } => Some(answer.status),
        _ => None,
    }
}

/// `404 Not Found`, as reqwest prints a status.
pub(crate) fn status_line(status: u16) -> String {
    reqwest::StatusCode::from_u16(status).map_or_else(|_| status.to_string(), |s| s.to_string())
}

/// What to show for a failed call: the hub's own words when it answered,
/// the last of them when it kept refusing, the SDK's otherwise.
pub(crate) fn refusal_text(e: Error, url: &str) -> String {
    match e {
        Error::Status { body, .. } => body,
        Error::Transient {
            answer: Some(answer),
            ..
        } => String::from_utf8_lossy(&answer.body).into_owned(),
        Error::Decode(_) => format!("Invalid response: {}", undecodable(url)),
        other => format!("Request failed: {}", failure_text(&other, url)),
    }
}

/// A failure that is not the hub's refusal, worded as reqwest worded it:
/// nothing answered, or what came back was not the JSON expected.
pub(crate) fn failure_text(e: &Error, url: &str) -> String {
    match e {
        Error::Decode(_) => undecodable(url),
        Error::Url(_) => "builder error".to_string(),
        Error::Transient {
            answer: None, last, ..
        } => last.clone(),
        other => other.to_string(),
    }
}

/// Why nothing answered, in words for the person who typed the address.
pub(crate) fn unreachable_text(e: &Error) -> String {
    match e {
        Error::Url(_) | Error::Request(_) => "This is not a hub address".to_string(),
        other => {
            eprintln!("[hub] no answer: {other}");
            "Cannot reach this hub: check the address and your connection".to_string()
        }
    }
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
    use wavvon_sdk::HubResponse;

    #[test]
    fn a_refusal_reads_as_the_hubs_words() {
        let text = refusal_text(
            Error::Status {
                status: 403,
                body: "Wrong answer".into(),
                code: None,
                args: Vec::new(),
            },
            "http://h/x",
        );
        assert_eq!(text, "Wrong answer");
    }

    #[test]
    fn a_body_that_is_not_json_reads_as_reqwest_worded_it() {
        let url = url_of("http://h/hub/x/", "/info");
        assert_eq!(
            refusal_text(Error::Decode("expected value".into()), &url),
            "Invalid response: error decoding response body for url (http://h/hub/x/info)"
        );
    }

    #[test]
    fn a_hub_that_kept_failing_reads_as_its_last_answer() {
        let text = refusal_text(
            Error::Transient {
                attempts: 3,
                last: "503".into(),
                answer: Some(HubResponse {
                    status: 503,
                    body: b"busy".to_vec(),
                }),
            },
            "http://h/x",
        );
        assert_eq!(text, "busy");
    }

    #[test]
    fn a_status_reads_as_reqwest_printed_it() {
        assert_eq!(status_line(500), "500 Internal Server Error");
        assert_eq!(status_line(404), "404 Not Found");
        let kept_failing = Error::Transient {
            attempts: 1,
            last: "503".into(),
            answer: Some(HubResponse {
                status: 503,
                body: Vec::new(),
            }),
        };
        assert_eq!(refused_status(&kept_failing), Some(503));
    }

    #[test]
    fn an_address_that_is_not_a_url_is_not_a_hub_address() {
        let e = public("not a hub", 1, ATTEMPT_TIMEOUT).err().unwrap();
        assert_eq!(unreachable_text(&e), "This is not a hub address");
    }

    #[tokio::test]
    async fn nothing_listening_is_cannot_reach() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        drop(listener);
        let e = wavvon_sdk::hub_info(
            &url,
            &wavvon_sdk::HubCallOptions {
                retry: RetryPolicy {
                    max_attempts: 1,
                    ..RetryPolicy::default()
                },
                ..Default::default()
            },
        )
        .await
        .unwrap_err();
        assert!(unreachable_text(&e).starts_with("Cannot reach this hub"));
    }
}
