import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Hub } from "../types";
import { useHubPing } from "@wavvon/ui";

/** Hubs being removed: their socket closing is not a lost connection. */
export const leavingHubs = new Set<string>();

export interface UseHubLifecycleParams {
  setError: (msg: string) => void;
  clearReconnectTimer: (hubId: string) => void;
  resetAttempts: (hubId: string) => void;
  setReconnecting: (hubId: string, value: boolean) => void;
  scheduleReconnect: (hubId: string) => void;
  clearHubUnread: (hubId: string) => void;
  onHubRemovedReconnect: (hubId: string) => void;
}

// Hub roster state (joined hubs, active hub + ref mirrors, per-hub ping,
// active hub's timezone, lobby scope) plus the switch/remove/reorder/
// reconnect mutations. loadHubData itself, hub restore-on-startup, and the
// reload-on-hub-switch effect stay in App.tsx — they reach into
// loadSlashCommands/myApprovalStatus/theme-restore internals tangled enough
// that extracting them here would need multi-way plumbing for little
// benefit (same reasoning web's useHubLifecycle documents).
export function useHubLifecycle({
  setError,
  clearReconnectTimer,
  resetAttempts,
  setReconnecting,
  scheduleReconnect,
  clearHubUnread,
  onHubRemovedReconnect,
}: UseHubLifecycleParams) {
  // Multi-hub state
  const [hubs, setHubs] = useState<Hub[]>([]);
  const hubsRef = useRef<Hub[]>([]);
  useEffect(() => { hubsRef.current = hubs; }, [hubs]);

  const [activeHubId, setActiveHubId] = useState<string | null>(null);
  const activeHubIdRef = useRef<string | null>(null);
  useEffect(() => {
    activeHubIdRef.current = activeHubId;
  }, [activeHubId]);

  // Active hub's ambient IANA timezone (HubClock in the sidebar header) —
  // member-facing, fetched alongside the rest of loadHubData rather than
  // gated behind opening the admin panel.
  const [activeHubTimezone, setActiveHubTimezone] = useState<string | null>(null);

  const [hubScope, setHubScope] = useState<Record<string, "lobby" | "member">>({});
  const lobbyHubIds = useMemo(
    () => new Set(Object.entries(hubScope).filter(([, scope]) => scope === "lobby").map(([id]) => id)),
    [hubScope],
  );

  const pingByHub = useHubPing(
    hubs.map((h) => h.hub_id),
    (hubId) => invoke<number>("ping_hub", { hubId }),
  );


  async function handleReconnect() {
    if (!activeHubId) return;
    // Manual click is a fresh start: cancel any pending auto-retry and
    // reset backoff so a subsequent failure starts at 1s again.
    clearReconnectTimer(activeHubId);
    resetAttempts(activeHubId);
    setReconnecting(activeHubId, true);
    try {
      await invoke("reconnect_hub", { hubId: activeHubId });
      // The hub-ws-status:true event will flip hubConnected and clear
      // the banner; if reconnect succeeded but the event hasn't arrived
      // yet, the banner still shows briefly -- that's fine.
    } catch (e) {
      setError(String(e));
      setReconnecting(activeHubId, false);
      // Hand control back to the auto-reconnect loop after the manual
      // attempt fails, so we keep trying in the background.
      scheduleReconnect(activeHubId);
    }
  }

  // The hub last asked for, ahead of `activeHubId` while the shell switches:
  // a click back on the hub being left is a switch too.
  const wantedHubIdRef = useRef<string | null>(null);
  useEffect(() => {
    wantedHubIdRef.current = activeHubId;
  }, [activeHubId]);
  // Counts switches: there and back within one render leaves `activeHubId` as
  // it was, though what loaded meanwhile may have come from the other hub.
  const [hubSwitches, setHubSwitches] = useState(0);

  async function handleSwitchHub(hubId: string) {
    if (hubId === wantedHubIdRef.current) return;
    wantedHubIdRef.current = hubId;
    try {
      await invoke("set_active_hub", { hubId });
      if (wantedHubIdRef.current !== hubId) return;
      setHubSwitches((n) => n + 1);
      setActiveHubId(hubId);
      setHubs((prev) =>
        prev.map((h) => ({ ...h, is_active: h.hub_id === hubId }))
      );
      // Leave per-channel unread alone -- it'll clear when the user
      // actually opens the relevant channel.
    } catch (e) {
      if (wantedHubIdRef.current === hubId) wantedHubIdRef.current = activeHubIdRef.current;
      setError(String(e));
    }
  }

  // No confirmation here: `useRemoveHubConfirm` owns the asking, because the
  // question is not a yes/no — a removed *home* hub keeps receiving DMs the
  // client stops reading, and a `confirm("Leave...")` said the one word this
  // does not do (decisions.md, "Leave hub does not leave").
  // `leave` asks the hub to delete the membership first, then forgets it too.
  async function handleRemoveHub(hubId: string, leave = false) {
    leavingHubs.add(hubId);
    try {
      await invoke(leave ? "leave_hub" : "remove_hub", { hubId });
      let remaining = await invoke<Hub[]>("list_hubs");
      if (activeHubId === hubId) {
        const next = remaining[0]?.hub_id ?? null;
        // The shell forgot its active hub with the one removed.
        if (next) {
          await invoke("set_active_hub", { hubId: next });
          remaining = remaining.map((h) => ({ ...h, is_active: h.hub_id === next }));
        }
        setActiveHubId(next);
      }
      setHubs(remaining);
      clearHubUnread(hubId);
      onHubRemovedReconnect(hubId);
    } catch (e) {
      leavingHubs.delete(hubId);
      setError(String(e));
    }
  }

  return {
    hubs, setHubs, hubsRef,
    activeHubId, setActiveHubId, activeHubIdRef,
    activeHubTimezone, setActiveHubTimezone,
    hubScope, setHubScope, lobbyHubIds,
    pingByHub,
    handleReconnect,
    handleSwitchHub,
    handleRemoveHub,
    hubSwitches,
  };
}
