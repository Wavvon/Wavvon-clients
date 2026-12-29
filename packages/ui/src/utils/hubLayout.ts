import type { MentionMap } from "./unreadCounts";

// How a member arranges their hubs in the top bar: folders of hubs, and an
// ordered list of what is pinned as a tab (hub ids and folder ids). Personal
// state: it rides the synced settings, never a hub.

export interface HubFolder {
  id: string;
  name: string;
  hubs: string[];
}

export interface HubLayout {
  folders: HubFolder[];
  /** Tab order; each entry is a hub id or a folder id. */
  pinned: string[];
}

export const EMPTY_LAYOUT: HubLayout = { folders: [], pinned: [] };

/** A stored layout, or the empty one when it is missing or malformed. */
export function parseLayout(raw: string | null): HubLayout {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<HubLayout> | null;
    if (!v || !Array.isArray(v.folders) || !Array.isArray(v.pinned)) return EMPTY_LAYOUT;
    const folders = v.folders
      .filter((f): f is HubFolder => !!f && typeof f.id === "string" && typeof f.name === "string" && Array.isArray(f.hubs))
      .map((f) => ({ id: f.id, name: f.name, hubs: f.hubs.filter((h) => typeof h === "string") }));
    return { folders, pinned: v.pinned.filter((p) => typeof p === "string") };
  } catch {
    return EMPTY_LAYOUT;
  }
}

/** Drops hubs this account no longer has, and folders and pins left pointing nowhere. */
export function pruneLayout(layout: HubLayout, hubIds: string[]): HubLayout {
  const known = new Set(hubIds);
  const folders = layout.folders.map((f) => ({ ...f, hubs: f.hubs.filter((h) => known.has(h)) }));
  const folderIds = new Set(folders.map((f) => f.id));
  const pinned = layout.pinned.filter((p) => known.has(p) || folderIds.has(p));
  const same = pinned.length === layout.pinned.length &&
    folders.every((f, i) => f.hubs.length === layout.folders[i].hubs.length);
  return same ? layout : { folders, pinned };
}

/** Puts back what an edit made on the pruned view could not see: the hubs
 *  in `full` this device does not have. The layout is synced, so another
 *  device's pins and folder places must survive an edit here (#685). An
 *  unknown pin keeps its place after the entry it followed; an unknown hub
 *  goes back into its folder if the folder still exists. */
export function mergeUnknownHubs(full: HubLayout, edited: HubLayout, hubIds: string[]): HubLayout {
  const known = new Set(hubIds);
  const fullFolderIds = new Set(full.folders.map((f) => f.id));
  const isUnknownHub = (id: string) => !known.has(id) && !fullFolderIds.has(id);

  const folders = edited.folders.map((f) => {
    const before = full.folders.find((g) => g.id === f.id);
    const lost = before ? before.hubs.filter((h) => isUnknownHub(h) && !f.hubs.includes(h)) : [];
    return lost.length ? { ...f, hubs: [...f.hubs, ...lost] } : f;
  });

  const pinned = [...edited.pinned];
  full.pinned.forEach((id, i) => {
    if (!isUnknownHub(id) || pinned.includes(id)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const k = pinned.indexOf(full.pinned[j]);
      if (k >= 0) { at = k + 1; break; }
    }
    pinned.splice(at, 0, id);
  });

  const same = pinned.length === edited.pinned.length && folders.every((f, i) => f === edited.folders[i]);
  return same ? edited : { folders, pinned };
}

export function folderOf(layout: HubLayout, hubId: string): HubFolder | undefined {
  return layout.folders.find((f) => f.hubs.includes(hubId));
}

export function isPinned(layout: HubLayout, id: string): boolean {
  return layout.pinned.includes(id);
}

export function togglePin(layout: HubLayout, id: string): HubLayout {
  return {
    ...layout,
    pinned: isPinned(layout, id) ? layout.pinned.filter((p) => p !== id) : [...layout.pinned, id],
  };
}

export function createFolder(layout: HubLayout, name: string, id: string): HubLayout {
  return { ...layout, folders: [...layout.folders, { id, name, hubs: [] }] };
}

export function deleteFolder(layout: HubLayout, folderId: string): HubLayout {
  return {
    folders: layout.folders.filter((f) => f.id !== folderId),
    pinned: layout.pinned.filter((p) => p !== folderId),
  };
}

/** Moves a hub into a folder (null takes it out of any). A hub that goes into
 *  a folder loses its own tab: the folder's tab now speaks for it. */
export function moveHubToFolder(layout: HubLayout, hubId: string, folderId: string | null): HubLayout {
  const folders = layout.folders.map((f) => {
    const without = f.hubs.filter((h) => h !== hubId);
    return f.id === folderId ? { ...f, hubs: [...without, hubId] } : { ...f, hubs: without };
  });
  return { folders, pinned: folderId ? layout.pinned.filter((p) => p !== hubId) : layout.pinned };
}

export function movePinned(layout: HubLayout, fromId: string, toId: string): HubLayout {
  const from = layout.pinned.indexOf(fromId);
  const to = layout.pinned.indexOf(toId);
  if (from < 0 || to < 0 || from === to) return layout;
  const pinned = [...layout.pinned];
  pinned.splice(to, 0, pinned.splice(from, 1)[0]);
  return { ...layout, pinned };
}

/** Where a hub's notifications are counted: its own tab when pinned, else its
 *  folder's tab when that is pinned, else null — the "Hubs" button. */
export function badgeHome(layout: HubLayout, hubId: string): string | null {
  if (isPinned(layout, hubId)) return hubId;
  const folder = folderOf(layout, hubId);
  return folder && isPinned(layout, folder.id) ? folder.id : null;
}

export interface Badge {
  /** Mentions and replies addressed to the member. */
  mentions: number;
  unread: boolean;
}

/** Each notification counted in exactly one place: a pinned tab or the rest.
 *  A channel two allied hubs share counts once where both are. */
export function tabBadges(layout: HubLayout, hubIds: string[], unreadByHub: Record<string, number>, mentionsByChannel: MentionMap): { tabs: Record<string, Badge>; rest: Badge } {
  const tabs: Record<string, Badge> = {};
  const rest: Badge = { mentions: 0, unread: false };
  const seen = new Map<Badge, Set<string>>();
  for (const h of hubIds) {
    if ((unreadByHub[h] ?? 0) === 0) continue;
    const home = badgeHome(layout, h);
    const b = home ? (tabs[home] ??= { mentions: 0, unread: false }) : rest;
    const counted = seen.get(b) ?? new Set();
    seen.set(b, counted);
    for (const [channel, n] of Object.entries(mentionsByChannel[h] ?? {})) {
      if (counted.has(channel)) continue;
      counted.add(channel);
      b.mentions += n;
    }
    b.unread = true;
  }
  return { tabs, rest };
}
