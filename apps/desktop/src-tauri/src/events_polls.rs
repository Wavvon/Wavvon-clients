use crate::hub_api::{plain_json, typed_body, with_channel};
use crate::state::{active_api, AppState};
use serde::Deserialize;
use serde_json::Value;
use tauri::State;
use wavvon_sdk::generated::types::{
    CreateChannelPollBody, CreateEventBody, CreateEventSquadRoomBody, RsvpEventBody, VotePollBody,
};

// =============================================================================
// Events
// =============================================================================

/// A role-slot sign-up bucket on event creation (events.md §2), matching the
/// hub's `CreateSlotRequest` / web's `CreateEventSlotInput`.
#[derive(Deserialize)]
pub(crate) struct EventSlotInput {
    name: String,
    #[serde(default)]
    capacity: Option<i64>,
}

#[tauri::command]
pub(crate) async fn delete_event(
    hub_url: String,
    event_id: String,
    channel_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    hub.op_ok(|api| {
        let (event_id, channel_id) = (event_id.clone(), channel_id.clone());
        async move {
            let req = api.delete_event().event_id(event_id);
            with_channel!(req, channel_id).send().await
        }
    })
    .await?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn get_hub_events(
    hub_url: String,
    channel_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    hub.op_ok(|api| {
        let channel_id = channel_id.clone();
        async move {
            let mut req = api.list_events().upcoming(true).limit(50);
            // A hub that predates the filter ignores it and answers the
            // hub-wide list.
            if let Some(id) = channel_id {
                req = req.channel_id(id);
            }
            req.send().await
        }
    })
    .await?
    .json()
}

#[tauri::command]
pub(crate) async fn rsvp_event_hub(
    hub_url: String,
    event_id: String,
    status: String,
    slot_id: Option<String>,
    channel_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let body: RsvpEventBody =
        typed_body(serde_json::json!({ "status": status, "slot_id": slot_id }))?;
    hub.op_ok(|api| {
        let (event_id, channel_id, body) = (event_id.clone(), channel_id.clone(), body.clone());
        async move {
            let req = api.rsvp_event().event_id(event_id).body(body);
            with_channel!(req, channel_id).send().await
        }
    })
    .await?;
    Ok(())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) async fn create_event_hub(
    id: uuid::Uuid,
    hub_url: String,
    title: String,
    description: String,
    starts_at: i64,
    ends_at: Option<i64>,
    channel_id: Option<String>,
    location: Option<String>,
    reminder_minutes: Option<i64>,
    slots: Option<Vec<EventSlotInput>>,
    hub_wide: Option<bool>,
    propagate_to_children: Option<bool>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let mut body = serde_json::json!({
        "id": id,
        "title": title,
        "description": description,
        "starts_at": starts_at,
    });
    if let Some(ts) = ends_at {
        body["ends_at"] = serde_json::Value::Number(ts.into());
    }
    if let Some(ch) = channel_id {
        body["channel_id"] = serde_json::Value::String(ch);
    }
    if let Some(loc) = location {
        body["location"] = serde_json::Value::String(loc);
    }
    if let Some(rm) = reminder_minutes {
        body["reminder_minutes"] = serde_json::Value::Number(rm.into());
    }
    if let Some(slots) = slots {
        body["slots"] = serde_json::Value::Array(
            slots
                .into_iter()
                .map(|s| serde_json::json!({ "name": s.name, "capacity": s.capacity }))
                .collect(),
        );
    }
    if let Some(hw) = hub_wide {
        body["hub_wide"] = serde_json::Value::Bool(hw);
    }
    if let Some(p) = propagate_to_children {
        body["propagate_to_children"] = serde_json::Value::Bool(p);
    }
    let body: CreateEventBody = typed_body(body)?;
    hub.op_ok(|api| {
        let body = body.clone();
        async move { api.create_event().body(body).send().await }
    })
    .await?
    .json()
}

#[tauri::command]
pub(crate) async fn get_event(
    hub_url: String,
    event_id: String,
    channel_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    hub.op_ok(|api| {
        let (event_id, channel_id) = (event_id.clone(), channel_id.clone());
        async move {
            let req = api.get_event().event_id(event_id);
            with_channel!(req, channel_id).send().await
        }
    })
    .await?
    .json()
}

/// GET /events/:id/assignments — staging-panel data surface (events.md
/// §7.5). Organizer/mover only; the hub 404s/403s as appropriate.
#[tauri::command]
pub(crate) async fn get_event_assignments(
    hub_url: String,
    event_id: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    hub.op_ok(|api| {
        let event_id = event_id.clone();
        async move { api.list_event_assignments().event_id(event_id).send().await }
    })
    .await?
    .json()
}

/// GET /events/:id/rsvps — full RSVP list (events.md §7.5 "Unassigned"
/// group), not just counts.
#[tauri::command]
pub(crate) async fn get_event_rsvps(
    hub_url: String,
    event_id: String,
    channel_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    hub.op_ok(|api| {
        let (event_id, channel_id) = (event_id.clone(), channel_id.clone());
        async move {
            let req = api.list_event_rsvps().event_id(event_id);
            with_channel!(req, channel_id).send().await
        }
    })
    .await?
    .json()
}

/// POST /events/:id/squad-rooms — auto-spawned squad channels (events.md
/// §7.5 Phase 3), organizer-only.
#[tauri::command]
pub(crate) async fn create_event_squad_rooms(
    hub_url: String,
    event_id: String,
    count: i64,
    name_prefix: Option<String>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    let mut body = serde_json::json!({ "count": count });
    if let Some(prefix) = name_prefix {
        body["name_prefix"] = Value::String(prefix);
    }
    let body: CreateEventSquadRoomBody = typed_body(body)?;
    plain_json(
        hub.op(|api| {
            let (event_id, body) = (event_id.clone(), body.clone());
            async move {
                api.create_event_squad_room()
                    .event_id(event_id)
                    .body(body)
                    .send()
                    .await
            }
        })
        .await,
    )
}

// =============================================================================
// Polls
// =============================================================================

#[tauri::command]
pub(crate) async fn vote_poll(
    poll_id: String,
    option_ids: Vec<String>,
    channel_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = active_api(&state)?;
    let body = VotePollBody { option_ids };
    hub.op_ok(|api| {
        let (poll_id, channel_id, body) = (poll_id.clone(), channel_id.clone(), body.clone());
        async move {
            let req = api.vote_poll().poll_id(poll_id).body(body);
            with_channel!(req, channel_id).send().await
        }
    })
    .await?;

    // The vote endpoint returns 204 with no body, but MessageRowActions'
    // `votePoll` needs the updated `Poll` back for optimistic UI (same
    // contract as web's `votePoll` in platform/commands/polls.ts). Re-fetch
    // via GET /polls/:poll_id (PollWithTotals: the poll fields flattened into
    // the body, `options` a list, or a JSON-encoded string from a hub before
    // 0.13, plus separate
    // `totals`/`your_vote`) and reshape
    // into the flat `Poll` client type.
    let raw: serde_json::Value = hub
        .op_ok(|api| {
            let (poll_id, channel_id) = (poll_id.clone(), channel_id.clone());
            async move {
                let req = api.get_poll().poll_id(poll_id);
                with_channel!(req, channel_id).send().await
            }
        })
        .await?
        .json()?;

    let poll = raw.clone();
    let raw_options: Vec<serde_json::Value> = match poll.get("options") {
        Some(serde_json::Value::String(s)) => serde_json::from_str(s).unwrap_or_default(),
        Some(serde_json::Value::Array(a)) => a.clone(),
        _ => Vec::new(),
    };
    let totals = raw
        .get("totals")
        .and_then(|v| v.as_object())
        .cloned()
        .unwrap_or_default();
    let your_vote: Vec<String> = raw
        .get("your_vote")
        .and_then(|v| v.as_array())
        .map(|a| {
            a.iter()
                .filter_map(|v| v.as_str().map(str::to_string))
                .collect()
        })
        .unwrap_or_default();
    let total_votes: i64 = totals.values().filter_map(|v| v.as_i64()).sum();

    let options: Vec<serde_json::Value> = raw_options
        .into_iter()
        .map(|o| {
            let id = o
                .get("id")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let vote_count = totals.get(&id).and_then(|v| v.as_i64()).unwrap_or(0);
            serde_json::json!({
                "id": id,
                "text": o.get("text").and_then(|v| v.as_str()).unwrap_or(""),
                "vote_count": vote_count,
                "voted": your_vote.contains(&id),
            })
        })
        .collect();

    Ok(serde_json::json!({
        "id": poll.get("id").cloned().unwrap_or(serde_json::Value::Null),
        "channel_id": poll.get("channel_id").cloned().unwrap_or(serde_json::Value::Null),
        "question": poll.get("question").cloned().unwrap_or(serde_json::Value::Null),
        "options": options,
        "total_votes": total_votes,
        "created_by": poll.get("creator_pubkey").cloned().unwrap_or(serde_json::Value::Null),
        "created_at": poll.get("created_at").cloned().unwrap_or(serde_json::Value::Null),
        "ends_at": poll.get("ends_at").cloned().unwrap_or(serde_json::Value::Null),
        "is_deleted": false,
    }))
}

#[tauri::command]
pub(crate) async fn create_poll(
    id: uuid::Uuid,
    hub_url: String,
    channel_id: String,
    question: String,
    options: Vec<String>,
    closes_at: Option<i64>,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    // Route is channel-scoped (hub/src/routes/polls.rs: POST
    // /channels/{channel_id}/polls — there is no bare /polls create route),
    // and the hub's CreatePollRequest wants `{id, text}` option objects plus
    // `ends_at`, not a bare string array / `closes_at`.
    let option_objects: Vec<serde_json::Value> = options
        .iter()
        .enumerate()
        .map(|(i, text)| serde_json::json!({ "id": i.to_string(), "text": text }))
        .collect();
    let mut body = serde_json::json!({
        "id": id,
        "question": question,
        "options": option_objects,
    });
    if let Some(ts) = closes_at {
        body["ends_at"] = serde_json::Value::Number(ts.into());
    }
    let body: CreateChannelPollBody = typed_body(body)?;
    hub.op_ok(|api| {
        let (channel_id, body) = (channel_id.clone(), body.clone());
        async move {
            api.create_channel_poll()
                .channel_id(channel_id)
                .body(body)
                .send()
                .await
        }
    })
    .await?
    .json()
}

#[tauri::command]
pub(crate) async fn get_channel_polls(
    hub_url: String,
    channel_id: String,
    state: State<'_, AppState>,
) -> Result<serde_json::Value, String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    // Route is channel-scoped (hub/src/routes/polls.rs: GET
    // /channels/{channel_id}/polls) — there is no bare /polls?channel_id=
    // listing route. The response shape (PollListItem) already matches the
    // client's flat `Poll`/`PollOption` types field-for-field.
    let rows = crate::paging::walk_pages_with(
        move |cursor, limit| {
            let (hub, channel_id) = (hub.clone(), channel_id.clone());
            async move {
                hub.op_json::<Vec<Value>, _, _, _, _>(|api| {
                    let (channel_id, cursor) = (channel_id.clone(), cursor.clone());
                    async move {
                        let mut req = api.list_channel_polls().channel_id(channel_id).limit(limit);
                        if let Some(c) = cursor {
                            req = req.cursor(c);
                        }
                        req.send().await
                    }
                })
                .await
            }
        },
        crate::paging::field("id"),
        "list_polls",
    )
    .await?;
    Ok(serde_json::Value::Array(rows))
}

#[tauri::command]
pub(crate) async fn delete_poll(
    hub_url: String,
    poll_id: String,
    channel_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let hub = crate::state::api_for(&state, &hub_url)?;
    hub.op_ok(|api| {
        let (poll_id, channel_id) = (poll_id.clone(), channel_id.clone());
        async move {
            let req = api.delete_poll().poll_id(poll_id);
            with_channel!(req, channel_id).send().await
        }
    })
    .await?;
    Ok(())
}
