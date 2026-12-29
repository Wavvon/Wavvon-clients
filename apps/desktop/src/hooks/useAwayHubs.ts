import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useReconnectBackoff } from "@wavvon/core";
import type { Hub } from "../types";
import type { AwayHub } from "./useSharedHubList";

export interface ReinstalledHub {
  hub_name: string;
  hub_url: string;
}

export interface AutoConnectResult {
  hubs: Hub[];
  unreachable: AwayHub[];
  reinstalled: ReinstalledHub[];
}

/** A hub that answered no is not asked every second. */
const REFUSED_RETRY_MS = 30_000;

/** The saved hubs this device has no session with: they did not answer, or
 *  refused, when it signed in. They stay in the list and are asked again until
 *  they let the member in (#1204); `onBack` gets what the shell answered then. */
export function useAwayHubs(hubs: Hub[], onBack: (hubId: string, result: AutoConnectResult) => void) {
  const [list, setList] = useState<AwayHub[]>([]);
  const away = list.filter((u) => !hubs.some((h) => h.hub_id === u.hub_id || h.hub_url === u.hub_url));
  const [openId, setOpenId] = useState<string | null>(null);
  const refusedTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const awayRef = useRef(away);
  awayRef.current = away;
  const mounted = useRef(true);
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  async function ask(hubId: string) {
    // Removed, or the account switched, meanwhile.
    const gone = () => !mounted.current || !awayRef.current.some((u) => u.hub_id === hubId);
    if (gone()) return;
    const result = await invoke<AutoConnectResult>("retry_saved_hub", { hubId }).catch((e: unknown) => {
      if (gone()) return null;
      throw e;
    });
    if (!result || gone()) return;
    const still = result.unreachable[0];
    if (still) {
      setList((prev) => prev.map((u) => (u.hub_id === hubId ? still : u)));
      if (!still.refused) throw new Error(still.error);
      return;
    }
    setList((prev) => prev.filter((u) => u.hub_id !== hubId));
    onBackRef.current(hubId, result);
  }
  const { reconnectingHubs, scheduleReconnect, onReconnected, onHubRemoved, clearReconnectTimer, cancelAll } = useReconnectBackoff(ask);

  const key = away.map((u) => `${u.hub_id}:${u.refused}`).sort().join();
  useEffect(() => {
    const silent = away.filter((u) => !u.refused).map((u) => u.hub_id);
    const refused = away.filter((u) => u.refused).map((u) => u.hub_id);
    for (const id of silent) if (!reconnectingHubs[id]) scheduleReconnect(id);
    for (const id of Object.keys(reconnectingHubs)) {
      if (!silent.includes(id)) { onReconnected(id); onHubRemoved(id); }
    }
    for (const id of refused) {
      if (refusedTimers.current.has(id)) continue;
      refusedTimers.current.set(id, setInterval(() => { void ask(id).catch(() => {}); }, REFUSED_RETRY_MS));
    }
    for (const [id, timer] of [...refusedTimers.current]) {
      if (!refused.includes(id)) { clearInterval(timer); refusedTimers.current.delete(id); }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // One that is in the list again is not away when it leaves it.
  useEffect(() => {
    setList((prev) => (prev.some((u) => hubs.some((h) => h.hub_id === u.hub_id || h.hub_url === u.hub_url))
      ? prev.filter((u) => !hubs.some((h) => h.hub_id === u.hub_id || h.hub_url === u.hub_url))
      : prev));
  }, [hubs]);

  useEffect(() => {
    mounted.current = true;
    const timers = refusedTimers.current;
    return () => {
      mounted.current = false;
      cancelAll();
      for (const timer of timers.values()) clearInterval(timer);
      timers.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Asks now, for a member who will not wait for the next turn. */
  async function retryNow(hubId: string) {
    clearReconnectTimer(hubId);
    try {
      await ask(hubId);
    } catch {
      scheduleReconnect(hubId);
    }
  }

  return {
    away,
    add: (more: AwayHub[]) => setList((prev) => [...prev.filter((u) => !more.some((m) => m.hub_id === u.hub_id)), ...more]),
    forget: (hubId: string) => setList((prev) => prev.filter((u) => u.hub_id !== hubId)),
    /** The one whose panel the member opened. */
    opened: away.find((u) => u.hub_id === openId),
    open: setOpenId,
    close: (hubId: string) => setOpenId((now) => (now === hubId ? null : now)),
    retryNow,
  };
}
