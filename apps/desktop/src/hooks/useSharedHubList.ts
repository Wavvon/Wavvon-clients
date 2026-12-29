import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { PROFILE_PULL_MS, within } from "@wavvon/ui";
import type { Hub } from "../types";

export interface AwayHub {
  hub_id: string;
  hub_name: string;
  hub_url: string;
  error: string;
  /** It answered, and `error` is why it will not let this person in. */
  refused: boolean;
}

interface HubListSync {
  changed: boolean;
  hubs: Hub[];
  unreachable: AwayHub[];
}

/** Keeps the list of joined hubs the same as on the person's other devices, as
 *  web does through its synced settings: at the start, once a home hub is
 *  chosen, and whenever a hub is joined or left here. Answers false until the
 *  first round is over, or for as long as a home hub is worth waiting for. */
export function useSharedHubList({ started, hubs, noHomeHub, onHubs }: {
  started: boolean;
  hubs: Hub[];
  noHomeHub: boolean;
  onHubs: (hubs: Hub[], away: AwayHub[]) => void;
}): boolean {
  const [ready, setReady] = useState(false);
  const joined = hubs.map((h) => h.hub_id).sort().join();
  useEffect(() => {
    if (!started) return;
    let live = true;
    const round = invoke<HubListSync>("sync_saved_hubs").then((r) => {
      if (live && r.changed) onHubs(r.hubs, r.unreachable);
    });
    void within(round, PROFILE_PULL_MS).then(() => { if (live) setReady(true); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started, joined, noHomeHub]);
  return ready;
}
