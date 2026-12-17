//! Walking the hub's paged list endpoints.
//!
//! The hub's list dialect is an array plus `limit` and a keyset `cursor` on
//! the previous page's last row. Every caller here wants the whole list — an
//! admin table, a DM inbox, a pin panel — so a page is never the answer, and
//! stopping at the page size while saying nothing is the truncation the
//! pagination exists to avoid.
//!
//! The walk itself is the SDK's `pager_with`; this file supplies the page
//! fetch and decides what the shell does when the SDK refuses to go on.
//!
//! Rows come back as `serde_json::Value` so one helper serves the endpoints
//! that hand the frontend raw JSON and the ones that deserialize into a typed
//! struct alike; the typed callers convert the assembled array at the end.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

use futures_util::StreamExt;
use wavvon_sdk::pager::{pager_with, PagerOptions};
use wavvon_sdk::Error;

use crate::hub_api::HubApi;

/// The hub clamps every one of these lists to 500.
pub(crate) const LIST_PAGE_SIZE: usize = 500;

/// Bounded so a server that stops advancing the cursor cannot spin here.
pub(crate) const LIST_MAX_PAGES: usize = 40;

/// A row's cursor when it is one of its own text fields.
pub(crate) fn field(name: &'static str) -> impl Fn(&serde_json::Value) -> Option<String> {
    move |row| row[name].as_str().map(str::to_string)
}

/// GET `path` with `query`, following the cursor until a short page comes back.
///
/// `cursor_of` gives the keyset value a row carries — the last row's value is
/// sent back as the next `cursor`. A row without one ends the walk.
///
/// The SDK stops with an error in two cases, and the callers here (about
/// twenty, several of which swallow errors into an empty panel) are better
/// served by the rows already read plus a log line than by nothing:
///
/// - the page cap: the list is longer than `LIST_MAX_PAGES` pages, and what
///   was read is a real, if partial, list;
/// - a hub that ignores `limit` and `cursor`, which answers with its whole
///   list and then repeats it. The first answer was the whole list, so the
///   repeated page is dropped and nothing is counted twice.
///
/// Every other failure, a transient one included, still fails the call: a
/// list that stopped for a reason nobody named is not passed off as complete.
pub(crate) async fn walk_pages<T>(
    hub: &HubApi,
    path: &str,
    query: &[(&str, String)],
    cursor_of: impl Fn(&T) -> Option<String> + Send + 'static,
    label: &str,
) -> Result<Vec<T>, String>
where
    T: serde::de::DeserializeOwned + Send + 'static,
{
    let hub = hub.clone();
    let path = path.to_string();
    let query: Vec<(String, String)> = query
        .iter()
        .map(|(k, v)| ((*k).to_string(), v.clone()))
        .collect();
    walk_pages_with(
        move |cursor, limit| {
            let mut req = hub
                .get(path.as_str())
                .query(&query)
                .query(&[("limit", limit.to_string())]);
            if let Some(c) = cursor {
                req = req.query(&[("cursor", c)]);
            }
            req.send_json()
        },
        cursor_of,
        label,
    )
    .await
}

/// `walk_pages` with the page fetch supplied by the caller (a typed
/// operation), which gets the cursor and the page size to ask for.
pub(crate) async fn walk_pages_with<T, F, Fut>(
    mut fetch: F,
    cursor_of: impl Fn(&T) -> Option<String> + Send + 'static,
    label: &str,
) -> Result<Vec<T>, String>
where
    T: Send + 'static,
    F: FnMut(Option<String>, u64) -> Fut + Send + 'static,
    Fut: std::future::Future<Output = Result<Vec<T>, String>> + Send + 'static,
{
    let last_page = Arc::new(AtomicUsize::new(0));
    let seen = last_page.clone();

    let mut rows = pager_with(
        LIST_PAGE_SIZE as u64,
        PagerOptions {
            supported: true,
            max_pages: Some(LIST_MAX_PAGES),
        },
        cursor_of,
        move |cursor, limit| {
            let page = fetch(cursor, limit);
            let seen = seen.clone();
            async move {
                let page: Vec<T> = page.await.map_err(Error::Request)?;
                seen.store(page.len(), Ordering::Relaxed);
                Ok(page)
            }
        },
    );

    let mut all: Vec<T> = Vec::new();
    while let Some(row) = rows.next().await {
        match row {
            Ok(row) => all.push(row),
            Err(Error::PageCapReached { max_pages }) => {
                eprintln!(
                    "{label}: stopped at {max_pages} pages ({} rows) — the list is longer",
                    all.len()
                );
                return Ok(all);
            }
            Err(Error::Decode(why)) => {
                eprintln!("{label}: {why} — keeping the first answer");
                all.truncate(all.len().saturating_sub(last_page.load(Ordering::Relaxed)));
                return Ok(all);
            }
            Err(Error::Request(why)) => return Err(why),
            Err(other) => return Err(other.to_string()),
        }
    }
    Ok(all)
}

/// `walk_pages` over raw JSON rows, keyed on the string field `cursor_field`.
pub(crate) async fn fetch_all_pages(
    hub: &HubApi,
    path: &str,
    cursor_field: &str,
    label: &str,
) -> Result<Vec<serde_json::Value>, String> {
    let field = cursor_field.to_string();
    walk_pages(
        hub,
        path,
        &[],
        move |row: &serde_json::Value| row.get(&field)?.as_str().map(str::to_string),
        label,
    )
    .await
}

/// `fetch_all_pages`, deserialized into the caller's row type.
pub(crate) async fn fetch_all_pages_as<T: serde::de::DeserializeOwned>(
    hub: &HubApi,
    path: &str,
    cursor_field: &str,
    label: &str,
) -> Result<Vec<T>, String> {
    let rows = fetch_all_pages(hub, path, cursor_field, label).await?;
    serde_json::from_value(serde_json::Value::Array(rows)).map_err(|e| format!("Invalid: {e}"))
}
