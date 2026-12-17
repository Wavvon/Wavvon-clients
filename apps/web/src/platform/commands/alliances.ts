import { hubCall } from "../http";
import type { Alliance, AllianceMember, AlliancePerson, AllianceDetail, AllianceInvite, PendingAllianceInvite, SharedChannel, AllianceManager, AllianceRole, AllianceRoleHolder } from "@wavvon/ui";

export type { Alliance, AllianceMember, AlliancePerson, AllianceDetail, AllianceInvite, PendingAllianceInvite, SharedChannel };

export async function listAlliances(): Promise<Alliance[]> {
  return (await hubCall((rest) => rest.GET("/alliances"))) as Alliance[];
}

export async function createAlliance(name: string): Promise<Alliance> {
  return (await hubCall((rest) => rest.POST("/alliances", { body: { name } }))) as Alliance;
}

export async function leaveAlliance(allianceId: string): Promise<void> {
  await hubCall((rest) =>
    rest.DELETE("/alliances/{alliance_id}/leave", { params: { path: { alliance_id: allianceId } } }),
  );
}

export async function listPendingAllianceInvites(): Promise<PendingAllianceInvite[]> {
  return (await hubCall((rest) => rest.GET("/alliances/pending-invites"))) as PendingAllianceInvite[];
}

export async function acceptAllianceInvite(inviteId: string, ownHubUrl: string): Promise<AllianceDetail> {
  return (await hubCall((rest) =>
    rest.POST("/alliances/pending-invites/{invite_id}/accept", {
      params: { path: { invite_id: inviteId } },
      body: { own_hub_url: ownHubUrl },
    }),
  )) as AllianceDetail;
}

export async function declineAllianceInvite(inviteId: string): Promise<void> {
  await hubCall((rest) =>
    rest.DELETE("/alliances/pending-invites/{invite_id}", { params: { path: { invite_id: inviteId } } }),
  );
}

export async function listAllianceSharedChannels(allianceId: string): Promise<SharedChannel[]> {
  return (await hubCall((rest) =>
    rest.GET("/alliances/{alliance_id}/channels", { params: { path: { alliance_id: allianceId } } }),
  )) as SharedChannel[];
}

export async function shareChannelWithAlliance(
  allianceId: string,
  channelId: string,
  includeDescendants = false,
): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/alliances/{alliance_id}/channels", {
      params: { path: { alliance_id: allianceId } },
      body: { channel_id: channelId, include_descendants: includeDescendants },
    }),
  );
}

export async function unshareChannelFromAlliance(allianceId: string, channelId: string): Promise<void> {
  await hubCall((rest) =>
    rest.DELETE("/alliances/{alliance_id}/channels/{channel_id}", {
      params: { path: { alliance_id: allianceId, channel_id: channelId } },
    }),
  );
}

/** Mints a signed invite token for this alliance (admin-only). `hub_url` in
 *  the response is always "self" from the issuing hub's point of view — the
 *  caller pairs the token with its own known hub URL. */
export async function createAllianceInvite(allianceId: string): Promise<AllianceInvite> {
  return (await hubCall((rest) =>
    rest.POST("/alliances/{alliance_id}/invite", { params: { path: { alliance_id: allianceId } } }),
  )) as AllianceInvite;
}

/** Pushes a direct invite to another hub's federation endpoint (admin-only). */
export async function sendAlliancePushInvite(
  allianceId: string,
  targetHubUrl: string,
  ownHubUrl: string,
  message: string | null,
): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/alliances/{alliance_id}/push-invite", {
      params: { path: { alliance_id: allianceId } },
      body: { target_hub_url: targetHubUrl, own_hub_url: ownHubUrl, message },
    }),
  );
}

/** Joins an alliance from a pasted share code: calls out to the inviter to
 *  register, then mirrors the alliance locally (`join_alliance_local` on the
 *  hub — note this is `POST /alliances/join`, not `/alliances/{id}/join`;
 *  the latter is a federation-only, hub-to-hub endpoint). */
export async function joinAllianceByCode(
  inviterHubUrl: string,
  allianceId: string,
  inviteToken: string,
  ownHubUrl: string,
): Promise<AllianceDetail> {
  return (await hubCall((rest) =>
    rest.POST("/alliances/join", {
      body: {
        inviter_hub_url: inviterHubUrl,
        alliance_id: allianceId,
        invite_token: inviteToken,
        own_hub_url: ownHubUrl,
      },
    }),
  )) as AllianceDetail;
}

export async function getAllianceMembers(allianceId: string): Promise<AllianceMember[]> {
  return (await getAlliance(allianceId)).members;
}

export async function getAlliance(allianceId: string): Promise<AllianceDetail> {
  return (await hubCall((rest) =>
    rest.GET("/alliances/{alliance_id}", { params: { path: { alliance_id: allianceId } } }),
  )) as AllianceDetail;
}

/** The active hub's own key, as `/info` gives it. */
export async function getOwnHubKey(): Promise<string> {
  return ((await hubCall((rest) => rest.GET("/info"))) as { public_key: string }).public_key;
}

export async function setAlliancePeopleVisible(allianceId: string, visible: boolean): Promise<void> {
  await hubCall((rest) =>
    rest.PUT("/alliances/{alliance_id}/people-visibility", {
      params: { path: { alliance_id: allianceId } },
      body: { visible },
    }),
  );
}

export async function listAlliancePeople(
  allianceId: string,
  hubPublicKey: string,
  opts: { q: string; cursor: string | null; limit: number },
): Promise<AlliancePerson[]> {
  const query: { hub: string; limit: number; q?: string; cursor?: string } = { hub: hubPublicKey, limit: opts.limit };
  if (opts.q) query.q = opts.q;
  if (opts.cursor) query.cursor = opts.cursor;
  return (await hubCall((rest) =>
    rest.GET("/alliances/{alliance_id}/people", { params: { path: { alliance_id: allianceId }, query } }),
  )) as AlliancePerson[];
}

export async function listAllianceManagers(allianceId: string): Promise<AllianceManager[]> {
  return (await hubCall((rest) =>
    rest.GET("/alliances/{alliance_id}/managers", { params: { path: { alliance_id: allianceId } } }),
  )) as AllianceManager[];
}

export async function grantAllianceManager(allianceId: string, roleId: string): Promise<void> {
  await hubCall((rest) =>
    rest.PUT("/alliances/{alliance_id}/managers/{role_id}", {
      params: { path: { alliance_id: allianceId, role_id: roleId } },
    }),
  );
}

export async function revokeAllianceManager(allianceId: string, roleId: string): Promise<void> {
  await hubCall((rest) =>
    rest.DELETE("/alliances/{alliance_id}/managers/{role_id}", {
      params: { path: { alliance_id: allianceId, role_id: roleId } },
    }),
  );
}

// Alliance roles (`alliance.roles`): one list shared by every member hub,
// holders vouched for by their own hub.

export async function listAllianceRoles(allianceId: string, opts: { localOnly?: boolean } = {}): Promise<AllianceRole[]> {
  return (await hubCall((rest) =>
    rest.GET("/alliances/{alliance_id}/roles", {
      params: { path: { alliance_id: allianceId }, query: opts.localOnly ? { local_only: true } : {} },
    }),
  )) as AllianceRole[];
}

export async function createAllianceRole(allianceId: string, input: { name: string; colour: string | null }): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/alliances/{alliance_id}/roles", {
      params: { path: { alliance_id: allianceId } },
      body: input.colour ? { name: input.name, colour: input.colour } : { name: input.name },
    }),
  );
}

/** Only the fields given are sent; a `colour` of null clears it (the hub reads "" as clear). */
export async function updateAllianceRole(
  allianceId: string,
  roleId: string,
  patch: { name?: string; colour?: string | null },
): Promise<void> {
  const body: { name?: string; colour?: string } = {};
  if (patch.name !== undefined) body.name = patch.name;
  if (patch.colour !== undefined) body.colour = patch.colour ?? "";
  await hubCall((rest) =>
    rest.PUT("/alliances/{alliance_id}/roles/{role_id}", {
      params: { path: { alliance_id: allianceId, role_id: roleId } },
      body,
    }),
  );
}

export async function deleteAllianceRole(allianceId: string, roleId: string): Promise<void> {
  await hubCall((rest) =>
    rest.DELETE("/alliances/{alliance_id}/roles/{role_id}", {
      params: { path: { alliance_id: allianceId, role_id: roleId } },
    }),
  );
}

export async function listAllianceRoleHolders(allianceId: string, roleId: string): Promise<AllianceRoleHolder[]> {
  return (await hubCall((rest) =>
    rest.GET("/alliances/{alliance_id}/roles/{role_id}/holders", {
      params: { path: { alliance_id: allianceId, role_id: roleId } },
    }),
  )) as AllianceRoleHolder[];
}

export async function addAllianceRoleHolder(allianceId: string, roleId: string, pubkey: string): Promise<void> {
  await hubCall((rest) =>
    rest.PUT("/alliances/{alliance_id}/roles/{role_id}/holders/{pubkey}", {
      params: { path: { alliance_id: allianceId, role_id: roleId, pubkey } },
    }),
  );
}

export async function removeAllianceRoleHolder(allianceId: string, roleId: string, pubkey: string): Promise<void> {
  await hubCall((rest) =>
    rest.DELETE("/alliances/{alliance_id}/roles/{role_id}/holders/{pubkey}", {
      params: { path: { alliance_id: allianceId, role_id: roleId, pubkey } },
    }),
  );
}
