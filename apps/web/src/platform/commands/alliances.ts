import { hubFetch } from "../http";
import type { Alliance, AllianceMember, AlliancePerson, AllianceDetail, AllianceInvite, PendingAllianceInvite, SharedChannel, AllianceManager, AllianceRole, AllianceRoleHolder } from "@wavvon/ui";

export type { Alliance, AllianceMember, AlliancePerson, AllianceDetail, AllianceInvite, PendingAllianceInvite, SharedChannel };

export async function listAlliances(): Promise<Alliance[]> {
  const r = await hubFetch("/alliances");
  return r.json() as Promise<Alliance[]>;
}

export async function createAlliance(name: string): Promise<Alliance> {
  const r = await hubFetch("/alliances", { method: "POST", body: JSON.stringify({ name }) });
  return r.json() as Promise<Alliance>;
}

export async function leaveAlliance(allianceId: string): Promise<void> {
  await hubFetch(`/alliances/${allianceId}/leave`, { method: "DELETE" });
}

export async function listPendingAllianceInvites(): Promise<PendingAllianceInvite[]> {
  const r = await hubFetch("/alliances/pending-invites");
  return r.json() as Promise<PendingAllianceInvite[]>;
}

export async function acceptAllianceInvite(inviteId: string, ownHubUrl: string): Promise<AllianceDetail> {
  const r = await hubFetch(`/alliances/pending-invites/${inviteId}/accept`, {
    method: "POST",
    body: JSON.stringify({ own_hub_url: ownHubUrl }),
  });
  return r.json() as Promise<AllianceDetail>;
}

export async function declineAllianceInvite(inviteId: string): Promise<void> {
  await hubFetch(`/alliances/pending-invites/${inviteId}`, { method: "DELETE" });
}

export async function listAllianceSharedChannels(allianceId: string): Promise<SharedChannel[]> {
  const r = await hubFetch(`/alliances/${allianceId}/channels`);
  return r.json() as Promise<SharedChannel[]>;
}

export async function shareChannelWithAlliance(
  allianceId: string,
  channelId: string,
  includeDescendants = false,
): Promise<void> {
  await hubFetch(`/alliances/${allianceId}/channels`, {
    method: "POST",
    body: JSON.stringify({ channel_id: channelId, include_descendants: includeDescendants }),
  });
}

export async function unshareChannelFromAlliance(allianceId: string, channelId: string): Promise<void> {
  await hubFetch(`/alliances/${allianceId}/channels/${channelId}`, { method: "DELETE" });
}

/** Mints a signed invite token for this alliance (admin-only). `hub_url` in
 *  the response is always "self" from the issuing hub's point of view — the
 *  caller pairs the token with its own known hub URL. */
export async function createAllianceInvite(allianceId: string): Promise<AllianceInvite> {
  const r = await hubFetch(`/alliances/${allianceId}/invite`, { method: "POST" });
  return r.json() as Promise<AllianceInvite>;
}

/** Pushes a direct invite to another hub's federation endpoint (admin-only). */
export async function sendAlliancePushInvite(
  allianceId: string,
  targetHubUrl: string,
  ownHubUrl: string,
  message: string | null,
): Promise<void> {
  await hubFetch(`/alliances/${allianceId}/push-invite`, {
    method: "POST",
    body: JSON.stringify({ target_hub_url: targetHubUrl, own_hub_url: ownHubUrl, message }),
  });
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
  const r = await hubFetch("/alliances/join", {
    method: "POST",
    body: JSON.stringify({
      inviter_hub_url: inviterHubUrl,
      alliance_id: allianceId,
      invite_token: inviteToken,
      own_hub_url: ownHubUrl,
    }),
  });
  return r.json() as Promise<AllianceDetail>;
}

export async function getAllianceMembers(allianceId: string): Promise<AllianceMember[]> {
  const r = await hubFetch(`/alliances/${allianceId}`);
  return ((await r.json()) as AllianceDetail).members;
}

export async function getAlliance(allianceId: string): Promise<AllianceDetail> {
  const r = await hubFetch(`/alliances/${allianceId}`);
  return r.json() as Promise<AllianceDetail>;
}

/** The active hub's own key, as `/info` gives it. */
export async function getOwnHubKey(): Promise<string> {
  const r = await hubFetch("/info");
  return ((await r.json()) as { public_key: string }).public_key;
}

export async function setAlliancePeopleVisible(allianceId: string, visible: boolean): Promise<void> {
  await hubFetch(`/alliances/${allianceId}/people-visibility`, {
    method: "PUT",
    body: JSON.stringify({ visible }),
  });
}

export async function listAlliancePeople(
  allianceId: string,
  hubPublicKey: string,
  opts: { q: string; cursor: string | null; limit: number },
): Promise<AlliancePerson[]> {
  const params = new URLSearchParams({ hub: hubPublicKey, limit: String(opts.limit) });
  if (opts.q) params.set("q", opts.q);
  if (opts.cursor) params.set("cursor", opts.cursor);
  const r = await hubFetch(`/alliances/${allianceId}/people?${params}`);
  return r.json() as Promise<AlliancePerson[]>;
}

export async function listAllianceManagers(allianceId: string): Promise<AllianceManager[]> {
  const r = await hubFetch(`/alliances/${allianceId}/managers`);
  return r.json() as Promise<AllianceManager[]>;
}

export async function grantAllianceManager(allianceId: string, roleId: string): Promise<void> {
  await hubFetch(`/alliances/${allianceId}/managers/${roleId}`, { method: "PUT" });
}

export async function revokeAllianceManager(allianceId: string, roleId: string): Promise<void> {
  await hubFetch(`/alliances/${allianceId}/managers/${roleId}`, { method: "DELETE" });
}

// Alliance roles (`alliance.roles`): one list shared by every member hub,
// holders vouched for by their own hub.

export async function listAllianceRoles(allianceId: string, opts: { localOnly?: boolean } = {}): Promise<AllianceRole[]> {
  const r = await hubFetch(`/alliances/${allianceId}/roles${opts.localOnly ? "?local_only=true" : ""}`);
  return r.json() as Promise<AllianceRole[]>;
}

export async function createAllianceRole(allianceId: string, input: { name: string; colour: string | null }): Promise<void> {
  await hubFetch(`/alliances/${allianceId}/roles`, {
    method: "POST",
    body: JSON.stringify(input.colour ? { name: input.name, colour: input.colour } : { name: input.name }),
  });
}

/** Only the fields given are sent; a `colour` of null clears it (the hub reads "" as clear). */
export async function updateAllianceRole(
  allianceId: string,
  roleId: string,
  patch: { name?: string; colour?: string | null },
): Promise<void> {
  const body: Record<string, string> = {};
  if (patch.name !== undefined) body.name = patch.name;
  if (patch.colour !== undefined) body.colour = patch.colour ?? "";
  await hubFetch(`/alliances/${allianceId}/roles/${roleId}`, { method: "PUT", body: JSON.stringify(body) });
}

export async function deleteAllianceRole(allianceId: string, roleId: string): Promise<void> {
  await hubFetch(`/alliances/${allianceId}/roles/${roleId}`, { method: "DELETE" });
}

export async function listAllianceRoleHolders(allianceId: string, roleId: string): Promise<AllianceRoleHolder[]> {
  const r = await hubFetch(`/alliances/${allianceId}/roles/${roleId}/holders`);
  return r.json() as Promise<AllianceRoleHolder[]>;
}

export async function addAllianceRoleHolder(allianceId: string, roleId: string, pubkey: string): Promise<void> {
  await hubFetch(`/alliances/${allianceId}/roles/${roleId}/holders/${pubkey}`, { method: "PUT" });
}

export async function removeAllianceRoleHolder(allianceId: string, roleId: string, pubkey: string): Promise<void> {
  await hubFetch(`/alliances/${allianceId}/roles/${roleId}/holders/${pubkey}`, { method: "DELETE" });
}
