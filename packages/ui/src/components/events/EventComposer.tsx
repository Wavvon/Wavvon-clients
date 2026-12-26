import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Channel } from "@wavvon/core";
import type { HubEvent } from "../../types";
import {
  announcementChannelCandidates,
  channelHasDescendants,
  defaultAnnouncementChannelId,
  reminderOffsetToMinutes,
  REMINDER_OFFSETS,
  type ReminderOffset,
} from "../../utils/events";
import { nextHalfHourValue } from "../../utils/calendar";
import { EventSlotEditor, type SlotRow } from "./EventSlotEditor";
import { useCloseOnEscape } from "../../hooks/useCloseOnEscape";
import { newId, SendIds } from "@wavvon/core";
import { FocusTrap } from "../FocusTrap";
import { errorText, hubErrorText } from "../../utils/hubErrorText";

type EventScope = "channel" | "hub_wide";

export interface CreateEventPayload {
  id: string;
  channel_id: string;
  title: string;
  description?: string | null;
  location?: string | null;
  starts_at: number;
  ends_at?: number | null;
  reminder_minutes?: number | null;
  slots?: { name: string; capacity?: number }[];
  hub_wide?: boolean;
  propagate_to_children?: boolean;
}

interface Props {
  channelId: string;
  channels: Channel[];
  /** Same check the caller already uses to decide "may create events at all"
   *  (today: hub-wide `isAdmin`) — reused here to gate the hub-wide scope
   *  option, since the client has no channel-scoped permission model of its
   *  own; the hub re-verifies hub-level CREATE_EVENTS regardless. */
  canHubWide: boolean;
  /** Gates the hub-wide scope/announcement-channel/propagate/reminder/slots
   *  fields (events.md §5/§6/§7.5 "Phase 3") — omit on a platform whose
   *  create-event command doesn't forward these fields yet. */
  advancedFieldsSupported?: boolean;
  onSubmit: (payload: CreateEventPayload) => Promise<HubEvent>;
  onCreated: () => void;
  onClose: () => void;
}

function newSlotRow(): SlotRow {
  return { key: newId(), name: "", capacity: "" };
}

export function EventComposer({
  channelId, channels, canHubWide, advancedFieldsSupported, onSubmit, onCreated, onClose,
}: Props) {
  useCloseOnEscape(onClose);
  const { t } = useTranslation();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  // Seeded, not empty: an empty datetime-local makes the native picker
  // highlight a time it has not committed, so a user who only set the date
  // hit "a start time is required" while looking at one. Kept in a memo so
  // the dirty check below can tell "untouched default" from "chosen".
  const initialStartAt = useMemo(() => nextHalfHourValue(), []);
  const [startAt, setStartAt] = useState(initialStartAt);
  const [endAt, setEndAt] = useState("");
  const [slots, setSlots] = useState<SlotRow[]>([]);
  const [reminderOffset, setReminderOffset] = useState<ReminderOffset>("off");
  const [scope, setScope] = useState<EventScope>("channel");
  const [announcementChannelId, setAnnouncementChannelId] = useState(() =>
    defaultAnnouncementChannelId(channels, channelId),
  );
  const [propagateToChildren, setPropagateToChildren] = useState(false);
  const [ids] = useState(() => new SendIds());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // "Is there anything here worth protecting from a stray backdrop click."
  // The seeded start time does not count until the user changes it.
  const isDirty =
    title.trim() !== "" ||
    description.trim() !== "" ||
    location.trim() !== "" ||
    endAt !== "" ||
    slots.length > 0 ||
    startAt !== initialStartAt;

  const announcementCandidates = useMemo(() => announcementChannelCandidates(channels), [channels]);
  const anchorChannelId = advancedFieldsSupported && scope === "hub_wide" ? announcementChannelId : channelId;
  const anchorHasDescendants = channelHasDescendants(channels, anchorChannelId);

  function addSlot() {
    setSlots((prev) => [...prev, newSlotRow()]);
  }

  function removeSlot(key: string) {
    setSlots((prev) => prev.filter((s) => s.key !== key));
  }

  function updateSlot(key: string, patch: Partial<SlotRow>) {
    setSlots((prev) => prev.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !startAt) {
      setError(t("events.composer.error_required"));
      return;
    }
    const startMs = new Date(startAt).getTime();
    if (isNaN(startMs)) {
      setError(t("events.composer.error_invalid_start"));
      return;
    }
    const namedSlots = slots.filter((s) => s.name.trim());
    setSaving(true);
    setError(null);
    try {
      const payload = {
        channel_id: anchorChannelId,
        title: title.trim(),
        description: description.trim() || null,
        location: location.trim() || null,
        starts_at: Math.floor(startMs / 1000),
        ends_at: endAt ? Math.floor(new Date(endAt).getTime() / 1000) : null,
        reminder_minutes: advancedFieldsSupported ? reminderOffsetToMinutes(reminderOffset) : null,
        slots: advancedFieldsSupported
          ? namedSlots.map((s) => ({
              name: s.name.trim(),
              capacity: s.capacity.trim() ? Number(s.capacity) : undefined,
            }))
          : [],
        hub_wide: advancedFieldsSupported && scope === "hub_wide",
        propagate_to_children: advancedFieldsSupported && anchorHasDescendants && propagateToChildren,
      };
      await ids.send(anchorChannelId, payload, (id) => onSubmit({ id, ...payload }));
      onCreated();
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="modal-overlay"
      // A backdrop click used to close and discard everything, which is a lot
      // of typing to lose to a stray click. It still dismisses an untouched
      // composer; once there is anything to lose it does nothing, and Cancel
      // is the deliberate way out.
      onClick={() => {
        if (!isDirty) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={t("events.composer.title")}
    >
      {/* .modal, not the undefined .modal-box (same fix as UserProfileCard) —
          without it the composer has no max-height/overflow, so Phase 3's
          extra fields (scope, announcement channel, propagate checkbox) can
          push the submit button past the viewport with no way to reach it. */}
      <FocusTrap>
        <div
          className="modal modal-form"
          style={{ maxWidth: 440 }}
          onClick={(e) => e.stopPropagation()}
        >
          <h2 style={{ margin: "0 0 16px", fontSize: "var(--text-md)", fontWeight: 600 }}>
            {t("events.composer.title")}
          </h2>

          <form onSubmit={handleSubmit}>
            <div className="form-field">
              <label className="settings-label" htmlFor="event-title">{t("events.composer.title_label")}</label>
              <input
                id="event-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t("events.composer.title_placeholder")}
                style={{ width: "100%" }}
                autoFocus
              />
            </div>

            <div className="form-field">
              <label className="settings-label" htmlFor="event-description">{t("events.composer.description_label")}</label>
              <textarea
                id="event-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t("events.composer.description_placeholder")}
                rows={3}
                style={{ width: "100%", resize: "vertical" }}
              />
            </div>

            <div className="form-field">
              <label className="settings-label" htmlFor="event-location">{t("events.composer.location_label")}</label>
              <input
                id="event-location"
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder={t("events.composer.location_placeholder")}
                style={{ width: "100%" }}
              />
            </div>

            {advancedFieldsSupported && canHubWide && (
              <div className="form-field">
                <label className="settings-label" htmlFor="event-scope">
                  {t("events.composer.scope_label")}
                </label>
                <select
                  id="event-scope"
                  value={scope}
                  onChange={(e) => setScope(e.target.value as EventScope)}
                  style={{ width: "100%" }}
                >
                  <option value="channel">{t("events.composer.scope_channel")}</option>
                  <option value="hub_wide">{t("events.composer.scope_hub_wide")}</option>
                </select>
              </div>
            )}

            {advancedFieldsSupported && scope === "hub_wide" && (
              <div className="form-field">
                <label className="settings-label" htmlFor="event-announcement-channel">
                  {t("events.composer.announcement_channel_label")}
                </label>
                <select
                  id="event-announcement-channel"
                  value={announcementChannelId}
                  onChange={(e) => setAnnouncementChannelId(e.target.value)}
                  style={{ width: "100%" }}
                >
                  {announcementCandidates.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
            )}

            {advancedFieldsSupported && anchorHasDescendants && (
              <div className="form-field">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={propagateToChildren}
                    onChange={(e) => setPropagateToChildren(e.target.checked)}
                  />
                  {t("events.composer.propagate_label")}
                </label>
              </div>
            )}

            {/* minWidth: 0 lets each half shrink below the datetime input's
                large intrinsic width — without it the row overflows the modal
                and renders wider than the single-column fields above. */}
            <div className="form-field" style={{ display: "flex", gap: 12 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <label className="settings-label" htmlFor="event-start">{t("events.composer.start")}</label>
                <input
                  id="event-start"
                  type="datetime-local"
                  value={startAt}
                  onChange={(e) => setStartAt(e.target.value)}
                  style={{ width: "100%", minWidth: 0, boxSizing: "border-box" }}
                />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <label className="settings-label" htmlFor="event-end">{t("events.composer.end")}</label>
                <input
                  id="event-end"
                  type="datetime-local"
                  value={endAt}
                  onChange={(e) => setEndAt(e.target.value)}
                  style={{ width: "100%", minWidth: 0, boxSizing: "border-box" }}
                />
              </div>
            </div>

            {advancedFieldsSupported && (
              <div className="form-field">
                <label className="settings-label" htmlFor="event-reminder">
                  {t("events.reminder.label")}
                </label>
                <select
                  id="event-reminder"
                  value={reminderOffset}
                  onChange={(e) => setReminderOffset(e.target.value as ReminderOffset)}
                  style={{ width: "100%" }}
                >
                  {REMINDER_OFFSETS.map((offset) => (
                    <option key={offset} value={offset}>
                      {t(`events.reminder.${offset}`)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {advancedFieldsSupported && (
              <EventSlotEditor slots={slots} onAdd={addSlot} onRemove={removeSlot} onUpdate={updateSlot} />
            )}

            {error && <p className="modal-form-error" role="alert">{hubErrorText(error)}</p>}

            <div className="modal-form-actions">
              <button type="button" className="btn-secondary" onClick={onClose}>
                {t("events.composer.cancel")}
              </button>
              <button type="submit" className="btn-primary" disabled={saving}>
                {saving ? t("events.composer.creating") : t("events.composer.submit")}
              </button>
            </div>
          </form>
        </div>
      </FocusTrap>
    </div>
  );
}
