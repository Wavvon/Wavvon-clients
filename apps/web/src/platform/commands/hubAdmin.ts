import { hubCall, rawFetch } from "../http";
import { readInfo, readPublic } from "../publicHub";
import { activeHubCapabilities, activeSession } from "../session";
import { fetchAllPages, LIST_CURSOR_ADMIN_CAP, LIST_CURSOR_CAP, LIST_MAX_PAGES, LIST_PAGE_SIZE, pageQuery } from "./paged";
import type { HubDirectoryListing, MemberAdminInfo } from "@wavvon/ui";
import type {
  HubSelfTagSettings,
  HubBadge,
  PendingBadgeOffer,
  RecoveryAdminRequest,
  InviteInfo,
} from "../../types";
import type { CertIssuance, CertAdmissionSettings, CertType, NameColorMode } from "@wavvon/ui";

type DiscoveryTags = { tags: string[]; nsfw: boolean; emoji?: Record<string, string> };
type DirectorySignature = { canonical_payload: unknown; hub_pubkey: string; signature: string };
type HubSettingsRead = {
  require_approval: boolean;
  invite_only: boolean;
  min_security_level: number;
  max_channel_depth: number;
  default_invite_role_id?: string | null;
  timezone?: string | null;
  birthdays_enabled?: boolean;
  afk_channel_id?: string | null;
  afk_timeout_secs?: number;
  name_color_mode?: NameColorMode;
  max_attachment_bytes?: number;
};
type HubInfoRead = { name: string; description?: string | null; icon?: string | null };

// ---- Discovery / self-tags ----

export async function getDiscoveryTags(): Promise<HubSelfTagSettings> {
  const body = (await hubCall((rest) => rest.GET("/admin/settings/tags"))) as DiscoveryTags;
  return { self_tags: body.tags, nsfw: body.nsfw, emoji: body.emoji };
}

export async function setDiscoveryTags(tags: string[], nsfw: boolean, emoji?: Record<string, string>): Promise<void> {
  await hubCall((rest) => rest.PATCH("/admin/settings/tags", { body: { tags, nsfw, emoji } }));
}

export async function submitToDirectory(
  directoryUrl: string,
  tags: string[],
  languages: string[],
  bio: string,
  inviteCode: string | null,
): Promise<void> {
  // The directory takes only a listing the hub itself signed, so the hub
  // signs first (`/admin/directory-sign`), as on desktop.
  const { hub_url } = activeSession();
  const listing = { hub_url, tags, languages, bio, invite_code: inviteCode };
  const signed = (await hubCall((rest) => rest.POST("/admin/directory-sign", { body: listing }))) as DirectorySignature;
  await rawFetch(`${directoryUrl.replace(/\/+$/, "")}/api/hubs`, {
    method: "POST",
    body: JSON.stringify({ ...listing, ...signed }),
  });
}

/** This hub's key, and what the directory at `directoryUrl` holds for it;
 *  `listing` is null when the directory has never heard of the hub. */
export async function loadDirectoryListing(directoryUrl: string): Promise<{ hubPubkey: string; listing: HubDirectoryListing | null }> {
  const { hub_url } = activeSession();
  const info = await readInfo<{ public_key: string }>(hub_url);
  const res = await fetch(`${directoryUrl.replace(/\/+$/, "")}/api/hubs/${info.public_key}`);
  // 404 is "not listed yet"; any other failure is not an answer.
  if (res.status === 404) return { hubPubkey: info.public_key, listing: null };
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const l = (await res.json()) as Partial<HubDirectoryListing>;
  return {
    hubPubkey: info.public_key,
    listing: { tags: l.tags ?? [], languages: l.languages ?? [], bio: l.bio ?? "", invite_code: l.invite_code ?? null },
  };
}

// ---- Badges ----

export async function listBadges(): Promise<HubBadge[]> {
  return (await hubCall((rest) => rest.GET("/badges"))) as HubBadge[];
}

export async function listPendingBadges(): Promise<PendingBadgeOffer[]> {
  return (await hubCall((rest) => rest.GET("/badges/pending"))) as PendingBadgeOffer[];
}

export async function acceptBadge(id: string): Promise<void> {
  await hubCall((rest) => rest.POST("/badges/pending/{id}/accept", { params: { path: { id } } }));
}

export async function declineBadge(id: string): Promise<void> {
  await hubCall((rest) => rest.POST("/badges/pending/{id}/decline", { params: { path: { id } } }));
}

export async function removeBadge(id: string): Promise<void> {
  await hubCall((rest) => rest.DELETE("/badges/{id}", { params: { path: { id } } }));
}

export async function grantBadge(targetHubUrl: string, label: string): Promise<void> {
  await hubCall((rest) => rest.POST("/admin/badges/issued", { body: { recipient_hub_url: targetHubUrl, label } }));
}

// ---- Hub certifications ----

export async function listCertIssuances(): Promise<CertIssuance[]> {
  return fetchAllPages<CertIssuance>({
    capabilities: activeHubCapabilities(),
    capability: LIST_CURSOR_ADMIN_CAP,
    pageSize: LIST_PAGE_SIZE,
    maxPages: LIST_MAX_PAGES,
    cursorOf: (c) => c.id,
    fetchPage: async (params) =>
      (await hubCall((rest) => rest.GET("/admin/certs", { params: { query: pageQuery(params) } }))) as CertIssuance[],
    label: "listCertIssuances",
  });
}

/** Every member, walked to exhaustion: the hub used to stop at 1000 silently. */
export async function listHubMembers(): Promise<MemberAdminInfo[]> {
  return fetchAllPages<MemberAdminInfo>({
    capabilities: activeHubCapabilities(),
    capability: LIST_CURSOR_ADMIN_CAP,
    pageSize: LIST_PAGE_SIZE,
    maxPages: LIST_MAX_PAGES,
    cursorOf: (m) => m.public_key,
    fetchPage: async (params) =>
      (await hubCall((rest) => rest.GET("/hub/members", { params: { query: pageQuery(params) } }))) as MemberAdminInfo[],
    label: "listHubMembers",
  });
}

export async function getCertSettings(): Promise<CertAdmissionSettings> {
  return (await hubCall((rest) => rest.GET("/admin/settings/certs"))) as CertAdmissionSettings;
}

export async function saveCertSettings(settings: Partial<CertAdmissionSettings>): Promise<void> {
  await hubCall((rest) => rest.PATCH("/admin/settings/certs", { body: settings }));
}

export async function issueCertManual(subjectPubkey: string, certType?: string): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/admin/certs/{pubkey}", {
      params: { path: { pubkey: subjectPubkey } },
      ...(certType ? { body: { cert_type: certType } } : {}),
    }),
  );
}

/** A hub's certificate catalogue: this hub's, or another's by base URL
 *  (public, so a plain fetch reaches it). */
export async function listCertTypes(hubUrl?: string): Promise<CertType[]> {
  if (!hubUrl) return (await hubCall((rest) => rest.GET("/certs/types"))) as CertType[];
  return readPublic<CertType[]>(hubUrl, (h) => h.GET("/certs/types"));
}

export async function createCertType(name: string, description?: string): Promise<void> {
  await hubCall((rest) => rest.POST("/admin/cert-types", { body: { name, description } }));
}

export async function deleteCertType(id: string): Promise<void> {
  await hubCall((rest) => rest.DELETE("/admin/cert-types/{id}", { params: { path: { id } } }));
}

export async function revokeCert(subjectPubkey: string): Promise<void> {
  await hubCall((rest) => rest.DELETE("/admin/certs/{pubkey}", { params: { path: { pubkey: subjectPubkey } } }));
}

// ---- Recovery: admin queue ----

export async function listAdminRecoveryRequests(): Promise<RecoveryAdminRequest[]> {
  return (await hubCall((rest) => rest.GET("/admin/recovery/pending"))) as RecoveryAdminRequest[];
}

export async function approveRecoveryRequest(requestId: string): Promise<void> {
  await hubCall((rest) => rest.POST("/admin/recovery/{id}/approve", { params: { path: { id: requestId } } }));
}

export async function denyRecoveryRequest(requestId: string): Promise<void> {
  await hubCall((rest) => rest.POST("/admin/recovery/{id}/deny", { params: { path: { id: requestId } } }));
}

// ---- Block / DM-blocks ----

export async function updateDmBlocks(blockedPubkeys: string[]): Promise<void> {
  // Server contract (identity.rs DmBlocksRequest) names the field `pubkeys`;
  // the old `blocked_pubkeys` body 422'd on every block and the caller's
  // empty catch hid it — blocks never persisted.
  await hubCall((rest) => rest.PUT("/identity/dm-blocks", { body: { pubkeys: blockedPubkeys } }));
}

export async function getDmBlocks(): Promise<string[]> {
  const body = (await hubCall((rest) => rest.GET("/identity/dm-blocks"))) as { pubkeys: string[] };
  return body.pubkeys;
}

// ---- Channel reorder / reparent ----

export async function moveChannel(channelId: string, parentId: string | null): Promise<void> {
  await hubCall((rest) =>
    rest.PATCH("/channels/{channel_id}", { params: { path: { channel_id: channelId } }, body: { parent_id: parentId } }),
  );
}

export async function reorderChannels(channelIds: string[]): Promise<void> {
  await hubCall((rest) => rest.POST("/channels/reorder", { body: { channel_ids: channelIds } }));
}

// ---- Hub overview settings ----

export async function saveHubSettings(settings: {
  name?: string;
  description?: string;
  icon?: string;
  require_approval?: boolean;
  min_security_level?: number;
  max_channel_depth?: number;
  /** Role auto-granted at invite redemption when the invite carries no
   *  explicit grant_role_id. null clears it (newcomers get only @everyone). */
  default_invite_role_id?: string | null;
  /** IANA name; "" clears it (matches this route's other empty-string-clears
   *  fields). */
  timezone?: string;
  birthdays_enabled?: boolean;
  /** AFK channel for the hub's idle-voice sweep; "" clears it. */
  afk_channel_id?: string;
  /** Idle threshold in seconds; hub minimum is 60. */
  afk_timeout_secs?: number;
  name_color_mode?: NameColorMode;
  /** Per-message attachment cap in bytes. The hub clamps it to its own floor
   *  and ceiling and rejects anything outside them. */
  max_attachment_bytes?: number;
}): Promise<void> {
  await hubCall((rest) => rest.PATCH("/hub", { body: settings }));
}

export async function getHubSettings(): Promise<{
  hub_name: string;
  hub_description: string;
  hub_icon: string;
  require_approval: boolean;
  min_security_level: number;
  max_channel_depth: number;
  default_invite_role_id: string | null;
  timezone: string;
  birthdays_enabled: boolean;
  afk_channel_id: string;
  afk_timeout_secs: number;
  name_color_mode: NameColorMode;
  max_attachment_bytes: number;
}> {
  const [settingsRes, infoRes] = await Promise.all([
    hubCall((rest) => rest.GET("/hub/settings")).then((r) => r as HubSettingsRead),
    hubCall((rest) => rest.GET("/info")).then((r) => r as HubInfoRead),
  ]);
  return {
    hub_name: infoRes.name,
    hub_description: infoRes.description ?? "",
    hub_icon: infoRes.icon ?? "",
    require_approval: settingsRes.require_approval,
    min_security_level: settingsRes.min_security_level,
    max_channel_depth: settingsRes.max_channel_depth,
    default_invite_role_id: settingsRes.default_invite_role_id ?? null,
    timezone: settingsRes.timezone ?? "",
    birthdays_enabled: settingsRes.birthdays_enabled ?? true,
    afk_channel_id: settingsRes.afk_channel_id ?? "",
    afk_timeout_secs: settingsRes.afk_timeout_secs ?? 300,
    name_color_mode: settingsRes.name_color_mode ?? "role_over_user",
    // Falls back to the hub's own default, for a hub predating the setting.
    max_attachment_bytes: settingsRes.max_attachment_bytes ?? 3 * 1024 * 1024,
  };
}

// ---- Invites ----

/** Creates an invite. Self-contained (not routed through the admin invite
 *  list state) for lightweight callers like the member quick-invite flow. */
export async function createInvite(
  maxUses: number | null,
  expiresInSeconds: number | null,
  grantRoleId: string | null,
): Promise<InviteInfo> {
  return (await hubCall((rest) =>
    rest.POST("/invites", {
      body: {
        max_uses: maxUses,
        expires_in_seconds: expiresInSeconds,
        grant_role_id: grantRoleId,
      },
    }),
  )) as InviteInfo;
}

// ---- Public listing (/federation/listing itself is unauthenticated, but
// the bearer header is harmless against it; the admin toggle lives at
// /admin/settings/listing) ----

export async function getHubListingStatus(): Promise<boolean> {
  const body = (await hubCall((rest) => rest.GET("/federation/listing"))) as { listed?: boolean };
  return body.listed ?? false;
}

export async function setHubListed(listed: boolean): Promise<void> {
  await hubCall((rest) => rest.PATCH("/admin/settings/listing", { body: { listed } }));
}

/** Every active invite on this hub, walked to exhaustion. */
export async function listInvites(): Promise<InviteInfo[]> {
  return fetchAllPages<InviteInfo>({
    capabilities: activeHubCapabilities(),
    capability: LIST_CURSOR_CAP,
    pageSize: LIST_PAGE_SIZE,
    maxPages: LIST_MAX_PAGES,
    cursorOf: (i) => i.code,
    fetchPage: async (params) =>
      (await hubCall((rest) => rest.GET("/invites", { params: { query: pageQuery(params) } }))) as InviteInfo[],
    label: "listInvites",
  });
}
