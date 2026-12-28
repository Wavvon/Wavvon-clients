import type { components } from "@wavvon/sdk";
import type { AllianceSharedChannel, ChannelKind } from "./hubWire";

/** A channel as the hub sends it. The type is left out on a category, and null
 *  clears what the hub would leave out. */
export type Channel = Omit<components["schemas"]["Channel"], "channel_type" | "is_temporary" | Clearable> & {
  channel_type?: ChannelKind;
  is_temporary?: boolean;
  /** Set on a channel an allied hub shares; absent on the hub's own. */
  allied?: AlliedChannel;
} & { [K in Clearable]?: string | null };
type Clearable = "banner_url" | "banner_file_id" | "owner_pubkey" | "spawner_name_template" | "event_id";

/** Where an allied channel comes from, and what stands between it and the reader. */
export interface AlliedChannel {
  alliance_id: string;
  alliance_name: string;
  hub_public_key: string;
  hub_name: string;
  /** Its hub does not answer; the channel is back when the hub is. */
  unreachable: boolean;
  /** False when none of the reader's alliance roles opens it. */
  accessible: boolean;
  /** Not accessible because the hub that owns it banned the reader. */
  banned?: boolean;
}

/** The channels allied hubs share, as channels: everything that lists, opens
 *  or counts a channel takes them as they are. One shared in two alliances is
 *  there once, from the alliance that opens it. */
export function alliedChannels(
  alliances: { id: string; name: string }[],
  shared: Record<string, AllianceSharedChannel[]>,
  ownHubId: string | null,
): Channel[] {
  const byId = new Map<string, Channel>();
  for (const alliance of alliances) {
    const list = (shared[alliance.id] ?? []).filter((c) => c.hub_public_key !== ownHubId);
    const ids = new Set(list.map((c) => c.channel_id));
    list.forEach((c, i) => {
      const held = byId.get(c.channel_id);
      if (held?.allied?.accessible || (held && c.accessible === false)) return;
      byId.set(c.channel_id, {
        id: c.channel_id,
        name: c.channel_name,
        created_by: c.hub_public_key,
        created_at: 0,
        parent_id: c.parent_id && ids.has(c.parent_id) ? c.parent_id : null,
        is_category: c.is_category,
        display_order: i,
        description: c.description ?? null,
        icon: c.icon ?? null,
        color: c.color ?? null,
        custom_icon_svg: c.custom_icon_svg ?? null,
        channel_type: c.is_category ? undefined : c.channel_type,
        banner_url: c.banner_url,
        banner_file_id: c.banner_file_id,
        forum_require_tag: c.forum_require_tag,
        nsfw: c.nsfw,
        slowmode_secs: c.slowmode_secs,
        shown: c.shown,
        allied: {
          alliance_id: alliance.id,
          alliance_name: alliance.name,
          hub_public_key: c.hub_public_key,
          hub_name: c.hub_name,
          unreachable: !!c.unreachable,
          accessible: c.accessible !== false,
          banned: !!c.banned,
        },
      });
    });
  }
  return [...byId.values()];
}

/** Whether the reader can open it now. The hub's own channels always open:
 *  the ones that do not are not in the list. */
export function canOpenChannel(c: Channel): boolean {
  return !c.allied || (c.allied.accessible && !c.allied.unreachable);
}

export interface TreeNode {
  node: Channel;
  depth: number;
  children: TreeNode[];
}

export interface FlatNode {
  node: Channel;
  depth: number;
  parentId: string | null;
  childrenCount: number;
}

export function buildChannelTree(channels: Channel[]): TreeNode[] {
  const sorted = [...channels].sort((a, b) => a.display_order - b.display_order);
  function buildChildren(parentId: string | null, depth: number): TreeNode[] {
    return sorted
      .filter((c) => c.parent_id === parentId)
      .map((c) => ({ node: c, depth, children: buildChildren(c.id, depth + 1) }));
  }
  return buildChildren(null, 0);
}

export function flattenTree(tree: TreeNode[]): FlatNode[] {
  const result: FlatNode[] = [];
  function walk(nodes: TreeNode[]) {
    for (const n of nodes) {
      result.push({ node: n.node, depth: n.depth, parentId: n.node.parent_id, childrenCount: n.children.length });
      walk(n.children);
    }
  }
  walk(tree);
  return result;
}

export function computeDepth(channels: Channel[], parentId: string | null): number {
  if (parentId === null) return 0;
  const parent = channels.find((c) => c.id === parentId);
  if (!parent) return 0;
  return 1 + computeDepth(channels, parent.parent_id ?? null);
}

/**
 * Root-to-leaf ancestor chain for a channel, including the channel itself.
 * Powers permalink breadcrumbs, the drill-in back-crumb, and permalink
 * resolution (see nested-channels-ux.md §1.4 / §2.4) — one tree-walk, three
 * surfaces. Returns `[]` if `id` isn't in `channels` (deleted / not visible).
 */
export function channelPath(channels: Channel[], id: string): Channel[] {
  const byId = new Map(channels.map((c) => [c.id, c]));
  const start = byId.get(id);
  if (!start) return [];

  const path: Channel[] = [start];
  const seen = new Set<string>([id]);
  let current = start;
  while (current.parent_id !== null) {
    if (seen.has(current.parent_id)) break; // defend against a parent_id cycle
    const parent = byId.get(current.parent_id);
    if (!parent) break;
    path.push(parent);
    seen.add(parent.id);
    current = parent;
  }
  return path.reverse();
}

/**
 * Finds a node anywhere in the tree by channel id. Shared by
 * `descendantIds` and the sidebar drill-in re-rooting (nested-channels-ux.md
 * §2.2) — one tree-walk, multiple callers.
 */
export function findTreeNode(tree: TreeNode[], id: string): TreeNode | null {
  for (const n of tree) {
    if (n.node.id === id) return n;
    const found = findTreeNode(n.children, id);
    if (found) return found;
  }
  return null;
}

export function descendantIds(tree: TreeNode[], id: string): Set<string> {
  function collectIds(nodes: TreeNode[], acc: Set<string>) {
    for (const n of nodes) {
      acc.add(n.node.id);
      collectIds(n.children, acc);
    }
  }
  const root = findTreeNode(tree, id);
  const ids = new Set<string>();
  if (root) collectIds(root.children, ids);
  return ids;
}
