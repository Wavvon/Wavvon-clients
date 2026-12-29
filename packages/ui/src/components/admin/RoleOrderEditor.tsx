import { arrayMove } from "@dnd-kit/sortable";
import type { RoleInfo } from "../../types";
import { NEW_ROLE_ID } from "./roleDraft";

/** The roles the caller may move, highest first: what `PUT /roles/order`
 *  takes, and nothing it would refuse. `everyone` moves only on hubs with
 *  `roles.order.everyone`. */
export function movableRoles(roles: RoleInfo[], myMaxPriority: number, everyoneMovable = false): RoleInfo[] {
  return roles
    .filter((r) => r.id !== "builtin-owner" && r.id !== NEW_ROLE_ID && (everyoneMovable || r.id !== "builtin-everyone") && r.priority < myMaxPriority)
    .sort((a, b) => b.priority - a.priority);
}

/** Priority is one global order while the list is shown grouped by category,
 *  so a drag inside a group permutes only the slots that group's roles already
 *  held in the global order. Returns the new global order, or null when the
 *  drag changes nothing. */
export function reorderWithinGroup(
  movableIds: string[],
  groupIds: string[],
  activeId: string,
  overId: string,
): string[] | null {
  const from = groupIds.indexOf(activeId);
  const to = groupIds.indexOf(overId);
  if (from < 0 || to < 0 || from === to) return null;
  const reordered = arrayMove(groupIds, from, to);
  const inGroup = new Set(groupIds);
  let next = 0;
  return movableIds.map((id) => (inGroup.has(id) ? reordered[next++] : id));
}

/** A role dropped next to one of another group takes the place beside it in the
 *  global order. Null when it was there already. */
export function placeBeside(movableIds: string[], activeId: string, overId: string, after: boolean): string[] | null {
  const rest = movableIds.filter((id) => id !== activeId);
  const at = rest.indexOf(overId);
  if (at < 0 || rest.length === movableIds.length) return null;
  const next = [...rest.slice(0, at + (after ? 1 : 0)), activeId, ...rest.slice(at + (after ? 1 : 0))];
  return next.join() === movableIds.join() ? null : next;
}
