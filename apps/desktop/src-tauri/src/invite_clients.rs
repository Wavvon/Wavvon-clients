//! "Open with...": the clients an invite offers, kept by a `hub.settings`
//! holder on a hub advertising `invite.clients`. Each command is one typed
//! operation of the SDK; a refusal answers the hub's own words.

use serde_json::Value;
use tauri::State;
use wavvon_sdk::generated::types::{
    CreateInviteClientBody, ReorderInviteClientsBody, UpdateInviteClientBody,
};

use crate::hub_api::typed_body;
use crate::state::{active_api, AppState};

#[tauri::command]
pub(crate) async fn invite_clients_list(state: State<'_, AppState>) -> Result<Value, String> {
    let hub = active_api(&state)?;
    hub.op_json(|api| async move { api.list_invite_clients_admin().send().await })
        .await
}

#[tauri::command]
pub(crate) async fn invite_client_create(
    input: Value,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body: CreateInviteClientBody = typed_body(input)?;
    hub.op_json(|api| {
        let body = body.clone();
        async move { api.create_invite_client().body(body).send().await }
    })
    .await
}

#[tauri::command]
pub(crate) async fn invite_client_update(
    id: String,
    input: Value,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body: UpdateInviteClientBody = typed_body(input)?;
    hub.op_json(|api| {
        let id = id.clone();
        let body = body.clone();
        async move { api.update_invite_client().id(id).body(body).send().await }
    })
    .await
}

#[tauri::command]
pub(crate) async fn invite_client_delete(
    id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = active_api(&state)?;
    hub.op_ok(|api| {
        let id = id.clone();
        async move { api.delete_invite_client().id(id).send().await }
    })
    .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn invite_clients_reorder(
    ids: Vec<String>,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let hub = active_api(&state)?;
    let body = ReorderInviteClientsBody { ids };
    hub.op_json(|api| {
        let body = body.clone();
        async move { api.reorder_invite_clients().body(body).send().await }
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_app_entry_body_reads_without_an_address() {
        let body: CreateInviteClientBody = typed_body(serde_json::json!({
            "name": "Wavvon desktop",
            "kind": "app",
            "address": "",
            "recommended": true,
        }))
        .unwrap();
        let sent = serde_json::to_value(&body).unwrap();
        assert_eq!(sent["kind"], "app");
        assert_eq!(sent["recommended"], true);
    }

    #[test]
    fn an_unknown_kind_is_refused_before_it_reaches_the_hub() {
        let body: Result<UpdateInviteClientBody, String> =
            typed_body(serde_json::json!({ "kind": "ftp" }));
        assert!(body.is_err());
    }
}
