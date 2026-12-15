import type { AllianceRole, AllianceRoleHolder, ChannelPermissionsResponse } from "../../types";

/** Alliance roles (`alliance.roles`): the names are the alliance's, who holds
 *  one is this hub's to say for its own members. Absent on an older hub, and
 *  then neither the alliance page nor Membri draws them. */
export interface AllianceRoleActions {
  /** `localOnly` skips asking the partner hubs: this hub's copy of the list,
   *  with `holders_total` left out of it. */
  list: (allianceId: string, opts?: { localOnly?: boolean }) => Promise<AllianceRole[]>;
  create: (allianceId: string, input: { name: string; colour: string | null }) => Promise<void>;
  /** Only the fields given change; a `colour` of null clears it. */
  update: (allianceId: string, roleId: string, patch: { name?: string; colour?: string | null }) => Promise<void>;
  remove: (allianceId: string, roleId: string) => Promise<void>;
  holders: (allianceId: string, roleId: string) => Promise<AllianceRoleHolder[]>;
  addHolder: (allianceId: string, roleId: string, pubkey: string) => Promise<void>;
  removeHolder: (allianceId: string, roleId: string, pubkey: string) => Promise<void>;
  /** What one channel grants each role, for the base role's "Permessi". */
  channelPermissions?: (channelId: string) => Promise<ChannelPermissionsResponse>;
}

/** The base role of an alliance, as the hub derives it. */
export function allianceBaseRoleId(allianceId: string): string {
  return `alleati-${allianceId}`;
}
