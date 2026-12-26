import type { RoleInfo } from "../types";

/** Whether a member with these roles holds `permission` across the hub. The
 *  owner role lists no permissions: it has them all. */
export function holds(roles: Pick<RoleInfo, "id" | "permissions">[], permission: string): boolean {
  return roles.some((r) => r.id === "builtin-owner" || r.permissions?.includes(permission));
}
