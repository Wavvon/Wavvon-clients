import type { RoleInfo } from "../../types";

/** Giving and taking a member's roles, from the members list. */
export interface MemberRoleManagerActions {
  listRoles: () => Promise<RoleInfo[]>;
  listUserRoles: (pubkey: string) => Promise<RoleInfo[]>;
  assignRoleToUser: (pubkey: string, roleId: string) => Promise<void>;
  removeRoleFromUser: (pubkey: string, roleId: string) => Promise<void>;
}
