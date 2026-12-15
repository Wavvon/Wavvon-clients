import { useCallback, useRef, useState } from "react";
import {
  fromHubNotification,
  markAllActivityRead,
  mergeHubActivity,
  unreadChannelsByHub,
  type ActivityFailure,
  type ActivityItem,
  type HubNotification,
} from "../utils/activity";

export interface ActivityHub {
  hub_id: string;
  hub_name: string;
  hub_icon?: string | null;
}

export interface ActivityDeps {
  hubs: ActivityHub[];
  /** Whether the hub keeps notifications (`notifications.inbox`). */
  supports: (hubId: string) => boolean;
  /** The folder a hub is filed in, shown before its name. */
  folderOf: (hubId: string) => string | undefined;
  /** Transport: web asks the hub's session, desktop the Tauri shell. */
  fetchNotifications: (hubId: string) => Promise<HubNotification[]>;
  markChannelRead: (hubId: string, channelId: string) => Promise<unknown>;
  /** Tells the unread counts what "mark all read" just cleared. */
  onChannelsRead: (hubId: string, channelIds: string[]) => void;
}

/** The Activity panel's state: open, every hub's list, and the hubs that did
 *  not answer. Fetched each time the panel opens, so it is never stale. */
export function useActivity(deps: ActivityDeps) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState(0);
  const depsRef = useRef(deps);
  depsRef.current = deps;

  const loadHub = useCallback((hubId: string) => {
    const d = depsRef.current;
    const hub = d.hubs.find((h) => h.hub_id === hubId);
    if (!hub) return;
    const meta = { hubId, hubName: hub.hub_name, hubIcon: hub.hub_icon, folderName: d.folderOf(hubId) };
    setPending((n) => n + 1);
    d.fetchNotifications(hubId)
      .then((rows) => {
        setItems((prev) => mergeHubActivity(prev, hubId, rows.map((r) => fromHubNotification(r, meta))));
        setFailed((prev) => {
          if (!prev.has(hubId)) return prev;
          const next = new Set(prev);
          next.delete(hubId);
          return next;
        });
      })
      .catch(() => setFailed((prev) => new Set(prev).add(hubId)))
      .finally(() => setPending((n) => n - 1));
  }, []);

  const openPanel = useCallback(() => {
    setOpen(true);
    for (const h of depsRef.current.hubs) {
      if (depsRef.current.supports(h.hub_id)) loadHub(h.hub_id);
    }
  }, [loadHub]);

  const markAllRead = useCallback(() => {
    const d = depsRef.current;
    const byHub = unreadChannelsByHub(items);
    setItems(markAllActivityRead);
    for (const [hubId, channels] of Object.entries(byHub)) {
      for (const c of channels) d.markChannelRead(hubId, c).catch(() => {});
      d.onChannelsRead(hubId, channels);
    }
  }, [items]);

  /** Opening a row reads its channel, as opening the channel does. */
  const markOpened = useCallback((item: ActivityItem) => {
    setItems((prev) =>
      prev.map((i) => (i.hubId === item.hubId && i.channelId === item.channelId && !i.read ? { ...i, read: true } : i)),
    );
  }, []);

  const failures: ActivityFailure[] = deps.hubs
    .filter((h) => failed.has(h.hub_id))
    .map((h) => ({ hubId: h.hub_id, hubName: h.hub_name, hubIcon: h.hub_icon }));

  return {
    open,
    close: useCallback(() => setOpen(false), []),
    openPanel,
    items,
    failures,
    loading: pending > 0,
    retry: loadHub,
    markAllRead,
    markOpened,
  };
}
