import type { HubRefusal } from "@wavvon/core";
import { useEffect, useState } from "react";
import { disablePush, removeHub, setActiveHub, listHubs } from "@platform";
import { getActiveAccountId } from "@identity/index";
import type { Hub } from "@shared/types";
import { useHubPing } from "@wavvon/ui";

export interface UseHubLifecycleParams {
  loadHubData: () => Promise<void>;
  // Clears the channel and conversation selection shared with the message
  // and DM hooks; App owns the wiring since those hooks' setters live
  // outside this one. `clearMessages` matches handleSwitchHub (true) vs
  // handleRemoveHub (false), same as the original inline bodies.
  resetChannelSelectionState: (clearMessages: boolean) => void;
  goToChannelsView: () => void;
}

// Hub roster state (joined hubs, active hub, per-hub ping/timezone, lobby and
// pending-approval sets) plus the switch/remove/reorder mutations. loadHubData
// itself, hub restore-on-startup, deep-link application, and lobby promotion
// stay in App.tsx — they reach into WS handler and channel-selection internals
// tangled enough that extracting them here would need multi-way ref plumbing
// for little benefit (same reasoning App.tsx already applies to loadHubData).
export function useHubLifecycle({ loadHubData, resetChannelSelectionState, goToChannelsView }: UseHubLifecycleParams) {
  const [hubs, setHubs] = useState<Hub[]>([]);
  // Active hub's ambient IANA timezone (HubClock in the sidebar header) —
  // member-facing, so fetched from /info alongside the loadHubData self-heal
  // rather than gated behind the admin settings fetch.
  const [activeHubTimezone, setActiveHubTimezone] = useState<string | null>(null);
  const [activeHubId, setActiveHubIdState] = useState<string | null>(null);
  const pingByHub = useHubPing(
    hubs.map((h) => h.hub_id),
    async (hubId) => {
      const { pingHub } = await import("../platform/commands/hubs");
      return pingHub(hubId);
    },
  );
  // lobby-survey.md Feature 1 — hubs whose session is confined to the
  // lobby (PoW below the hub's min_security_level). Detected reactively via
  // the 403 lobby_scope_confined body loadHubData() gets back from
  // /channels, which covers both the initial join and reconnect-after-close
  // (requirement: re-detect on reload) with one code path.
  const [lobbyHubs, setLobbyHubs] = useState<Set<string>>(new Set());
  const [pendingApprovalHubs, setPendingApprovalHubs] = useState<Set<string>>(new Set());
  const [refusedHubs, setRefusedHubs] = useState<Map<string, HubRefusal>>(new Map());
  // The open hub, when it gave nothing to show because it does not answer.
  const [unreachableHubId, setUnreachableHubId] = useState<string | null>(null);


  async function handleSwitchHub(hubId: string) {
    setActiveHub(hubId);
    setActiveHubIdState(hubId);
    resetChannelSelectionState(true);
    goToChannelsView();
    await loadHubData();
  }

  async function handleRemoveHub(hubId: string) {
    // Before the session goes: the hub is told while there is a token to tell it with.
    const account = getActiveAccountId();
    if (account) await disablePush(account, hubId).catch(() => {});
    await removeHub(hubId);
    const list = listHubs();
    setHubs(list);
    if (activeHubId === hubId) {
      const next = list[0]?.hub_id ?? null;
      setActiveHubIdState(next);
      resetChannelSelectionState(false);
      if (next) await loadHubData();
    }
  }

  return {
    hubs, setHubs,
    activeHubId, setActiveHubIdState,
    activeHubTimezone, setActiveHubTimezone,
    pingByHub,
    lobbyHubs, setLobbyHubs,
    pendingApprovalHubs, setPendingApprovalHubs,
    refusedHubs, setRefusedHubs,
    unreachableHubId, setUnreachableHubId,
    handleSwitchHub,
    handleRemoveHub,
  };
}
