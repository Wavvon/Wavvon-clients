import { useCallback, useMemo, useRef, useState } from "react";
import { alliedChannels as toChannels, type Channel } from "@wavvon/core";
import type { AllianceInfo, AllianceSharedChannel } from "../types";

export interface AllianceDeps {
  /** The open hub: what it shares itself is already among its own channels. */
  activeHubId: string | null;
  listAlliances: () => Promise<AllianceInfo[]>;
  listSharedChannels: (allianceId: string) => Promise<AllianceSharedChannel[]>;
}

export interface AlliancesReturn {
  userAlliances: AllianceInfo[];
  allianceChannels: Record<string, AllianceSharedChannel[]>;
  /** What allied hubs share with this one, as channels. */
  alliedChannels: Channel[];
  /** Answers what it read, for a caller that cannot wait for a render; null
   *  when the hub did not answer. */
  loadAlliances: () => Promise<Channel[] | null>;
  resetAlliances: () => void;
  /** Applies a sidebar choice the hub has saved. */
  setAlliedShown: (channelIds: string[], shown: boolean) => void;
}

/** Which alliances the open hub is in and which channels each one shares. The
 *  hub pushes `channels_updated` when any of it changes: nothing is polled. */
export function useAlliances(deps: AllianceDeps): AlliancesReturn {
  const [userAlliances, setUserAlliances] = useState<AllianceInfo[]>([]);
  const [allianceChannels, setAllianceChannels] = useState<Record<string, AllianceSharedChannel[]>>({});
  // Only the latest load may write: one still running for the hub just left
  // would put its alliances under the new one.
  const loadSeqRef = useRef(0);

  async function loadAlliances(): Promise<Channel[] | null> {
    const seq = ++loadSeqRef.current;
    let list: AllianceInfo[];
    try {
      list = await deps.listAlliances();
    } catch (e) {
      // Not asked is not "in no alliance": what is on screen stays.
      console.warn("[alliances] could not list alliances:", e);
      return null;
    }
    const lists = await Promise.all(
      list.map((a) => deps.listSharedChannels(a.id).catch((e) => {
        console.warn(`[alliances] could not list shared channels of ${a.id}:`, e);
        return null;
      })),
    );
    if (seq !== loadSeqRef.current) return null;
    setUserAlliances(list);
    setAllianceChannels((prev) => Object.fromEntries(list.map((a, i) => [a.id, lists[i] ?? prev[a.id] ?? []])));
    return toChannels(list, Object.fromEntries(list.map((a, i) => [a.id, lists[i] ?? []])), null);
  }

  const resetAlliances = useCallback(() => {
    loadSeqRef.current++;
    setUserAlliances([]);
    setAllianceChannels({});
  }, []);

  const setAlliedShown = useCallback((channelIds: string[], shown: boolean) => {
    const ids = new Set(channelIds);
    setAllianceChannels((prev) => Object.fromEntries(
      Object.entries(prev).map(([id, list]) => [id, list.map((c) => (ids.has(c.channel_id) ? { ...c, shown } : c))]),
    ));
  }, []);

  const alliedChannels = useMemo(
    () => toChannels(userAlliances, allianceChannels, deps.activeHubId),
    [userAlliances, allianceChannels, deps.activeHubId],
  );

  return { userAlliances, allianceChannels, alliedChannels, loadAlliances, resetAlliances, setAlliedShown };
}
