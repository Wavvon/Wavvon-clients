import { hubCall } from "../http";
import type { Channel, EventMoveAssignment, EventRsvp, EventSlot, HubEvent, RsvpStatus } from "@shared/types";

export async function getEvents(params?: { upcoming?: boolean; limit?: number; channelId?: string }): Promise<HubEvent[]> {
  // A hub that predates the channel filter ignores it and answers the hub-wide list.
  return (await hubCall((rest) =>
    rest.GET("/events", {
      params: {
        query: { upcoming: params?.upcoming, limit: params?.limit, channel_id: params?.channelId },
      },
    }),
  )) as unknown as HubEvent[];
}

// A single event, fresh from the server — used by the staging panel to
// re-read `slots.claimants` on open/refresh (events.md §7.5), since the
// EventCard's own `event` prop is a point-in-time snapshot that never
// updates when a DIFFERENT client claims a slot.
export async function getEvent(eventId: string): Promise<HubEvent> {
  return (await hubCall((rest) =>
    rest.GET("/events/{event_id}", { params: { path: { event_id: eventId } } }),
  )) as unknown as HubEvent;
}

export interface CreateEventSlotInput {
  name: string;
  capacity?: number | null;
}

export async function createEvent(data: {
  id: string;
  channel_id: string;
  title: string;
  description?: string | null;
  location?: string | null;
  starts_at: number;
  ends_at?: number | null;
  reminder_minutes?: number | null;
  slots?: CreateEventSlotInput[];
  hub_wide?: boolean;
  propagate_to_children?: boolean;
}): Promise<HubEvent> {
  return (await hubCall((rest) => rest.POST("/events", { body: data }))) as unknown as HubEvent;
}

// `slotId` omitted clears any existing slot claim while keeping `status`
// (used both for plain status changes and to explicitly unclaim a slot).
export async function rsvpEvent(eventId: string, status: RsvpStatus, slotId?: string): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/events/{event_id}/rsvp", {
      params: { path: { event_id: eventId } },
      body: { status, ...(slotId !== undefined ? { slot_id: slotId } : {}) },
    }),
  );
}

export async function deleteEvent(eventId: string): Promise<void> {
  await hubCall((rest) => rest.DELETE("/events/{event_id}", { params: { path: { event_id: eventId } } }));
}

// Full RSVP list (pubkey + status), used by the staging panel to find plain
// "going" RSVPs that never claimed a slot (events.md §7.5 "Unassigned" group).
export async function getEventRsvps(eventId: string): Promise<EventRsvp[]> {
  return (await hubCall((rest) =>
    rest.GET("/events/{event_id}/rsvps", { params: { path: { event_id: eventId } } }),
  )) as unknown as EventRsvp[];
}

// Queued voice-move assignments for an event (events.md §7.3/§7.5) —
// organizers only, 403/404 for everyone else.
export async function getEventAssignments(eventId: string): Promise<EventMoveAssignment[]> {
  return (await hubCall((rest) =>
    rest.GET("/events/{event_id}/assignments", { params: { path: { event_id: eventId } } }),
  )) as unknown as EventMoveAssignment[];
}

// Auto-spawned squad channels (events.md §7.5 Phase 3) — organizer-only,
// same gate as getEventAssignments. The created channels arrive at every
// client via the usual channels-updated WS push; the response here is just
// for immediate feedback in the staging panel.
export async function createEventSquadRooms(
  eventId: string,
  count: number,
  namePrefix?: string,
): Promise<Channel[]> {
  return (await hubCall((rest) =>
    rest.POST("/events/{event_id}/squad-rooms", {
      params: { path: { event_id: eventId } },
      body: { count, name_prefix: namePrefix },
    }),
  )) as unknown as Channel[];
}

// Events in an alliance channel (hub capability `alliance.events`): the
// caller's own hub relays them to the hub that owns the channel, which keeps
// the event in that channel alone.

export async function getAllianceEvents(
  allianceId: string,
  channelId: string,
  params: { upcoming?: boolean; limit?: number },
): Promise<HubEvent[]> {
  return (await hubCall((rest) =>
    rest.GET("/alliances/{alliance_id}/channels/{channel_id}/events", {
      params: {
        path: { alliance_id: allianceId, channel_id: channelId },
        query: { upcoming: params.upcoming, limit: params.limit },
      },
    }),
  )) as unknown as HubEvent[];
}

export async function createAllianceEvent(
  allianceId: string,
  channelId: string,
  data: Parameters<typeof createEvent>[0],
): Promise<HubEvent> {
  const { channel_id: _anchor, hub_wide: _wide, propagate_to_children: _fan, ...body } = data;
  return (await hubCall((rest) =>
    rest.POST("/alliances/{alliance_id}/channels/{channel_id}/events", {
      params: { path: { alliance_id: allianceId, channel_id: channelId } },
      body,
    }),
  )) as unknown as HubEvent;
}

export async function rsvpAllianceEvent(
  allianceId: string,
  channelId: string,
  eventId: string,
  status: RsvpStatus,
  slotId?: string,
): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/alliances/{alliance_id}/channels/{channel_id}/events/{event_id}/rsvp", {
      params: { path: { alliance_id: allianceId, channel_id: channelId, event_id: eventId } },
      body: { status, ...(slotId !== undefined ? { slot_id: slotId } : {}) },
    }),
  );
}
