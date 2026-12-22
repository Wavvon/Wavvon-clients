import { useState } from "react";
import { useTranslation } from "react-i18next";
import { formatPubkey } from "@wavvon/core";
import type { EventSlot, RsvpStatus } from "../../types";
import { canClaimSlot, isClaimedByMe, isSlotFull } from "../../utils/events";
import { errorText, hubErrorText } from "../../utils/hubErrorText";

interface Props {
  eventId: string;
  slots: EventSlot[];
  myPubkey: string | null;
  users?: Array<{ public_key: string; display_name: string | null }>;
  onRsvp: (eventId: string, status: RsvpStatus, slotId?: string) => Promise<void>;
  onSlotsChange: (slots: EventSlot[]) => void;
}


// Applies a claim/unclaim result to the local slot list without a refetch:
// adding myPubkey to `targetSlotId` (or removing it entirely for unclaim)
// and dropping it from any other slot, since a user can only hold one claim
// per event (hub/src/routes/events.rs rsvp_event).
function applyClaim(slots: EventSlot[], myPubkey: string, targetSlotId: string | null): EventSlot[] {
  return slots.map((s) => {
    if (s.id === targetSlotId) {
      const claimants = s.claimants.includes(myPubkey) ? s.claimants : [...s.claimants, myPubkey];
      return { ...s, claimants, claimed: claimants.length };
    }
    if (s.claimants.includes(myPubkey)) {
      const claimants = s.claimants.filter((p) => p !== myPubkey);
      return { ...s, claimants, claimed: claimants.length };
    }
    return s;
  });
}

export function EventSlotList({ eventId, slots, myPubkey, users, onRsvp, onSlotsChange }: Props) {
  const { t } = useTranslation();
  const [pendingSlotId, setPendingSlotId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleClaim(slot: EventSlot) {
    if (!myPubkey || pendingSlotId) return;
    setError(null);
    setPendingSlotId(slot.id);
    try {
      await onRsvp(eventId, "going", slot.id);
      onSlotsChange(applyClaim(slots, myPubkey, slot.id));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setPendingSlotId(null);
    }
  }

  async function handleUnclaim(slot: EventSlot) {
    if (!myPubkey || pendingSlotId) return;
    setError(null);
    setPendingSlotId(slot.id);
    try {
      await onRsvp(eventId, "going");
      onSlotsChange(applyClaim(slots, myPubkey, null));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setPendingSlotId(null);
    }
  }

  if (slots.length === 0) return null;

  return (
    <div style={{ marginTop: 10 }}>
      <div className="settings-label" style={{ marginBottom: 4 }}>
        {t("events.slots.title")}
      </div>
      {slots.map((slot) => {
        const mine = isClaimedByMe(slot, myPubkey);
        const full = isSlotFull(slot);
        const disabled = pendingSlotId === slot.id || (!mine && !canClaimSlot(slot, myPubkey));
        return (
          <div
            key={slot.id}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              padding: "4px 0",
              fontSize: "var(--text-xs)",
              fontWeight: mine ? 600 : undefined,
            }}
          >
            <div>
              <span>{slot.name}</span>{" "}
              <span className="muted">
                {slot.capacity === null
                  ? t("events.slots.fill_unlimited", { claimed: slot.claimed })
                  : t("events.slots.fill", { claimed: slot.claimed, capacity: slot.capacity })}
              </span>
              {slot.claimants.length > 0 && (
                <span className="muted">
                  {" — "}
                  {slot.claimants
                    .map((p) => (p === myPubkey ? t("events.slots.you") : (users?.find((u) => u.public_key === p)?.display_name || formatPubkey(p))))
                    .join(", ")}
                </span>
              )}
            </div>
            {myPubkey && (
              <button
                className={mine ? "btn-primary" : "btn-secondary"}
                style={{ fontSize: "var(--text-xs)", padding: "2px 8px" }}
                disabled={disabled}
                onClick={() => (mine ? handleUnclaim(slot) : handleClaim(slot))}
              >
                {mine ? t("events.slots.unclaim") : full ? t("events.slots.full") : t("events.slots.claim")}
              </button>
            )}
          </div>
        );
      })}
      {error && <p style={{ color: "var(--danger)", fontSize: "var(--text-xs)", marginTop: 4 }}>{hubErrorText(error)}</p>}
    </div>
  );
}
