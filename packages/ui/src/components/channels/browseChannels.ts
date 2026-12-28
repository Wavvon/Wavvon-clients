import type { Channel } from "@wavvon/core";

/** One category's channels in Browse channels (channel-browse.md). `category`
 *  is null for the channels at the root of the hub. */
export interface BrowseGroup {
  category: Channel | null;
  /** The category's place in the tree, outermost first, for nested categories. */
  path: string[];
  channels: Channel[];
  /** Set on the channels allied hubs share. */
  alliance?: { id: string; name: string };
}

/** A channel a hub without `channels.browse` sends carries no `shown`: it is
 *  shown, as every channel was before. */
export function isShown(channel: Channel): boolean {
  return channel.shown !== false;
}

/** Whether the sidebar lists a channel. The one open stays until the member
 *  leaves it, so hiding it does not pull it out from under them. Categories
 *  are decided by their channels, elsewhere. */
export function inSidebar(channel: Channel, selectedId: string | null): boolean {
  return channel.is_category || isShown(channel) || channel.id === selectedId;
}

/** The list after the member shows or hides some channels, for the client to
 *  apply once the hub has saved it. */
export function withShown<C extends { id: string; shown?: boolean }>(
  channels: C[],
  ids: string[],
  shown: boolean,
): C[] {
  const set = new Set(ids);
  return channels.map((c) => (set.has(c.id) ? { ...c, shown } : c));
}

/** Every readable channel, grouped under the category that directly holds it,
 *  in sidebar order. Categories with no channel of their own are omitted. */
export function browseGroups(channels: Channel[]): BrowseGroup[] {
  const byId = new Map(channels.map((c) => [c.id, c]));
  const order = (a: Channel, b: Channel) => a.display_order - b.display_order;
  const pathOf = (cat: Channel): string[] => {
    const names: string[] = [];
    let cur: Channel | undefined = cat;
    for (let i = 0; cur && i < 32; i++) {
      names.unshift(cur.name);
      cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
    }
    return names;
  };

  const children = new Map<string | null, Channel[]>();
  for (const c of channels) {
    const parent = c.parent_id && byId.has(c.parent_id) ? c.parent_id : null;
    const list = children.get(parent) ?? [];
    list.push(c);
    children.set(parent, list);
  }

  const groups: BrowseGroup[] = [];
  const visit = (category: Channel | null) => {
    const kids = [...(children.get(category?.id ?? null) ?? [])].sort(order);
    const own = kids.filter((c) => !c.is_category);
    if (own.length > 0) {
      groups.push({ category, path: category ? pathOf(category) : [], channels: own });
    }
    for (const k of kids) if (k.is_category) visit(k);
  };
  visit(null);
  return groups;
}

/** The hub's own channels first, then what each alliance shares. */
export function browseGroupsByAlliance(channels: Channel[]): BrowseGroup[] {
  const alliances = new Map<string, { id: string; name: string }>();
  for (const { allied } of channels) if (allied) alliances.set(allied.alliance_id, { id: allied.alliance_id, name: allied.alliance_name });
  return [
    ...browseGroups(channels.filter((c) => !c.allied)),
    ...[...alliances.values()].flatMap((alliance) =>
      browseGroups(channels.filter((c) => c.allied?.alliance_id === alliance.id)).map((g) => ({ ...g, alliance }))),
  ];
}
