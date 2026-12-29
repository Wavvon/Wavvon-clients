import type { components } from "@wavvon/sdk";
import { hubCall, hubCallWithToken } from "../http";
import { activeSession, getSession } from "../session";
import { absoluteCrest } from "@wavvon/ui";
import type {
  ChannelMember,
  ChannelPermissionsResponse,
  ChannelRoleOverwrites,
  ChannelRolePermissions,
} from "@wavvon/ui";

export async function getChannelPermissions(channelId: string): Promise<ChannelPermissionsResponse> {
  return (await hubCall((rest) =>
    rest.GET("/channels/{channel_id}/permissions", { params: { path: { channel_id: channelId } } }),
  )) as unknown as ChannelPermissionsResponse;
}

export type MyChannelPermissions = components["schemas"]["MyChannelPermissions"];

/** The caller's own effective channel-scoped permissions — unlike
 * getChannelPermissions this needs no manage_roles, so plain members can
 * gate UI affordances (soundboard button, composer, settings gear) on it. */
export async function getMyChannelPermissions(channelId: string): Promise<MyChannelPermissions> {
  return hubCall((rest) =>
    rest.GET("/channels/{channel_id}/my-permissions", { params: { path: { channel_id: channelId } } }),
  );
}

/** The same on another joined hub. */
export async function getMyChannelPermissionsOn(hubId: string, channelId: string): Promise<MyChannelPermissions> {
  const s = getSession(hubId);
  if (!s) throw new Error("Hub not connected");
  return hubCallWithToken(s.hub_url, s.token, (rest) =>
    rest.GET("/channels/{channel_id}/my-permissions", { params: { path: { channel_id: channelId } } }),
  );
}

/** Everyone who can read a channel shared in an alliance, over every hub of it. */
export async function getChannelMembers(channelId: string): Promise<ChannelMember[]> {
  const hubUrl = activeSession().hub_url;
  const members = await hubCall((rest) =>
    rest.GET("/channels/{channel_id}/members", { params: { path: { channel_id: channelId } } }),
  );
  return members.map((m) => absoluteCrest(m, hubUrl));
}

export async function setChannelRolePermissions(
  channelId: string,
  roleId: string,
  overwrites: ChannelRoleOverwrites,
): Promise<ChannelRolePermissions> {
  return (await hubCall((rest) =>
    rest.PUT("/channels/{channel_id}/permissions/{role_id}", {
      params: { path: { channel_id: channelId, role_id: roleId } },
      body: overwrites,
    }),
  )) as ChannelRolePermissions;
}

export async function clearChannelRolePermissions(channelId: string, roleId: string): Promise<void> {
  await hubCall((rest) =>
    rest.DELETE("/channels/{channel_id}/permissions/{role_id}", {
      params: { path: { channel_id: channelId, role_id: roleId } },
    }),
  );
}

export type PermissionCatalogueEntry = components["schemas"]["PermissionCatalogueEntry"];

/** The permission catalogue this hub can express.
 *
 *  Gated on the `permissions.catalogue` capability by the caller: a hub
 *  without it has no such route, and its ids are the older snake_case set,
 *  which shares no spelling with these.
 */
export async function listPermissionCatalogue(): Promise<PermissionCatalogueEntry[]> {
  const body = (await hubCall((rest) => rest.GET("/permissions"))) as { permissions?: PermissionCatalogueEntry[] };
  return body.permissions ?? [];
}
