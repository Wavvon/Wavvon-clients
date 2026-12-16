import type { components } from "@wavvon/sdk";
import { hubFetch } from "../http";
import type {
  ChannelPermissionsResponse,
  ChannelRoleOverwrites,
  ChannelRolePermissions,
} from "@wavvon/ui";

export async function getChannelPermissions(channelId: string): Promise<ChannelPermissionsResponse> {
  const r = await hubFetch(`/channels/${channelId}/permissions`);
  return r.json() as Promise<ChannelPermissionsResponse>;
}

export type MyChannelPermissions = components["schemas"]["MyChannelPermissions"];

/** The caller's own effective channel-scoped permissions — unlike
 * getChannelPermissions this needs no manage_roles, so plain members can
 * gate UI affordances (soundboard button, composer, settings gear) on it. */
export async function getMyChannelPermissions(channelId: string): Promise<MyChannelPermissions> {
  const r = await hubFetch(`/channels/${channelId}/my-permissions`);
  return r.json() as Promise<MyChannelPermissions>;
}

export async function setChannelRolePermissions(
  channelId: string,
  roleId: string,
  overwrites: ChannelRoleOverwrites,
): Promise<ChannelRolePermissions> {
  const r = await hubFetch(`/channels/${channelId}/permissions/${roleId}`, {
    method: "PUT",
    body: JSON.stringify(overwrites),
  });
  return r.json() as Promise<ChannelRolePermissions>;
}

export async function clearChannelRolePermissions(channelId: string, roleId: string): Promise<void> {
  await hubFetch(`/channels/${channelId}/permissions/${roleId}`, { method: "DELETE" });
}

export type PermissionCatalogueEntry = components["schemas"]["PermissionCatalogueEntry"];

/** The permission catalogue this hub can express.
 *
 *  Gated on the `permissions.catalogue` capability by the caller: a hub
 *  without it has no such route, and its ids are the older snake_case set,
 *  which shares no spelling with these.
 */
export async function listPermissionCatalogue(): Promise<PermissionCatalogueEntry[]> {
  const r = await hubFetch("/permissions");
  const body = (await r.json()) as { permissions: PermissionCatalogueEntry[] };
  return body.permissions ?? [];
}
