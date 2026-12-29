import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Channel } from "@wavvon/core";
import type { HubEvent, RsvpStatus } from "../../types";
import { EventCalendar } from "./EventCalendar";
import { EventCard, type EventStagingCapability } from "./EventCard";
import { EventComposer, type CreateEventPayload } from "./EventComposer";
import { CloseIcon } from "../Icons";
import { errorText, hubErrorText } from "../../utils/hubErrorText";

type EventsView = "list" | "month";

interface Props {
  channelId: string;
  myPubkey: string | null;
  /** Who may delete an event here. */
  canManage: (event: HubEvent) => boolean;
  channels: Channel[];
  getEvents: (params?: { upcoming?: boolean; limit?: number; channelId?: string }) => Promise<HubEvent[]>;
  deleteEvent: (eventId: string, channelId: string) => Promise<void>;
  rsvpEvent: (eventId: string, status: RsvpStatus, slotId: string | undefined, channelId: string) => Promise<void>;
  createEvent: (payload: CreateEventPayload) => Promise<HubEvent>;
  advancedFieldsSupported?: boolean;
  canCreate: boolean;
  /** Whether an event may be for the whole hub instead of this channel. */
  canHubWide?: boolean;
  staging?: EventStagingCapability;
  /** Set when the panel is hosted in a dialog: adds the close control to the header. */
  onClose?: () => void;
}

export function EventsPanel({
  channelId, myPubkey, canManage, channels, getEvents, deleteEvent, rsvpEvent, createEvent,
  advancedFieldsSupported, canCreate, canHubWide = false, staging, onClose,
}: Props) {
  const { t } = useTranslation();
  const [events, setEvents] = useState<HubEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showComposer, setShowComposer] = useState(false);
  const [view, setView] = useState<EventsView>("list");
  const [viewMonth, setViewMonth] = useState(() => new Date());
  const [selectedDay, setSelectedDay] = useState<Date | null>(null);

  // The parent may hand a new getEvents on every render; reading it through a
  // ref keeps the list from reloading in a loop while the panel is open.
  const getEventsRef = useRef(getEvents);
  getEventsRef.current = getEvents;
  const reload = useCallback(async () => {
    try {
      const list = await getEventsRef.current({ upcoming: true, limit: 100, channelId });
      const now = Math.floor(Date.now() / 1000);
      setEvents(
        list
          .filter((e) => e.starts_at >= now || (e.ends_at !== null && e.ends_at >= now))
          .sort((a, b) => a.starts_at - b.starts_at),
      );
      setError(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }, [channelId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function handleDelete(eventId: string) {
    try {
      await deleteEvent(eventId, channelId);
      setError(null);
      setEvents((prev) => prev.filter((e) => e.id !== eventId));
    } catch (e) {
      setError(errorText(e));
    }
  }

  function handleUpdate(updated: HubEvent) {
    setEvents((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
  }

  function handleCreated() {
    // The create response is a bare event (no rsvp_counts/slots and no
    // slot IDs), so refetch to get the full EventWithRsvps the card needs.
    void reload();
  }

  // Month view is bounded by the already-fetched upcoming window
  // (events.md §9) — no selection shows every event in the viewed month,
  // a selection narrows to that single day.
  const visibleEvents = useMemo(() => {
    if (view !== "month") return events;
    const inViewedMonth = events.filter((e) => {
      const d = new Date(e.starts_at * 1000);
      return d.getFullYear() === viewMonth.getFullYear() && d.getMonth() === viewMonth.getMonth();
    });
    if (!selectedDay) return inViewedMonth;
    return inViewedMonth.filter((e) => {
      const d = new Date(e.starts_at * 1000);
      return (
        d.getFullYear() === selectedDay.getFullYear() &&
        d.getMonth() === selectedDay.getMonth() &&
        d.getDate() === selectedDay.getDate()
      );
    });
  }, [events, view, viewMonth, selectedDay]);

  return (
    <div style={{ padding: 16 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
        <h3 style={{ margin: 0, fontSize: "var(--text-md)", fontWeight: 600 }}>{t("events.panel.title")}</h3>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {canCreate && (
            <button className="btn-secondary" onClick={() => setShowComposer(true)}>
              {t("events.panel.create")}
            </button>
          )}
          {onClose && (
            <button className="btn-ghost" onClick={onClose} aria-label={t("modal.close")}>
              <CloseIcon size={14} />
            </button>
          )}
        </div>
      </div>

      <div style={{ display: "flex", gap: 4, marginBottom: 12 }}>
        <button
          className={view === "list" ? "btn-primary" : "btn-secondary"}
          style={{ fontSize: "var(--text-xs)", padding: "2px 10px" }}
          aria-pressed={view === "list"}
          onClick={() => setView("list")}
        >
          {t("events.view.list")}
        </button>
        <button
          className={view === "month" ? "btn-primary" : "btn-secondary"}
          style={{ fontSize: "var(--text-xs)", padding: "2px 10px" }}
          aria-pressed={view === "month"}
          onClick={() => setView("month")}
        >
          {t("events.view.month")}
        </button>
      </div>

      {view === "month" && (
        <EventCalendar
          events={events}
          month={viewMonth}
          onMonthChange={setViewMonth}
          onSelectDay={setSelectedDay}
          selectedDay={selectedDay}
        />
      )}

      {loading && <p className="muted">{t("events.panel.loading")}</p>}
      {error && <p style={{ color: "var(--danger)" }}>{hubErrorText(error)}</p>}
      {!loading && !error && visibleEvents.length === 0 && (
        <p className="muted">
          {view === "month" ? t("events.calendar.no_events") : canCreate ? t("events.panel.empty_admin") : t("events.panel.empty")}
        </p>
      )}

      {visibleEvents.map((event) => (
        <EventCard
          key={event.id}
          event={event}
          myPubkey={myPubkey}
          canManage={canManage(event)}
          onRsvp={(eventId, status, slotId) => rsvpEvent(eventId, status, slotId, channelId)}
          onUpdate={handleUpdate}
          onDelete={handleDelete}
          staging={staging}
        />
      ))}

      {showComposer && (
        <EventComposer
          channelId={channelId}
          channels={channels}
          canHubWide={canHubWide}
          advancedFieldsSupported={advancedFieldsSupported}
          onSubmit={createEvent}
          onCreated={handleCreated}
          onClose={() => setShowComposer(false)}
        />
      )}
    </div>
  );
}
