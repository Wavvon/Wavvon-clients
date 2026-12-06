import { hubFetch, rawFetch } from "../http";
import { activeHubCapabilities, activeSession, allSessions } from "../session";
import { fetchAllPages, LIST_CURSOR_ADMIN_CAP, LIST_CURSOR_CAP, LIST_MAX_PAGES, LIST_PAGE_SIZE } from "./paged";
import type { HubDirectoryListing, MemberAdminInfo } from "@wavvon/ui";
import type {
  HubSelfTagSettings,
  HubBadge,
  PendingBadgeOffer,
  RecoverySettings,
  RecoveryAdminRequest,
  RecoveryRequestBundle,
  InviteInfo,
} from "../../types";
import type { CertIssuance, CertAdmissionSettings, CertType, NameColorMode } from "@wavvon/ui";
import { signRecoveryRequest, signRecoveryAttestation, publicKeyHex } from "@wavvon/core";
import { loadIdentity } from "../../identity/store";

// ---- Discovery / self-tags ----

export async function getDiscoveryTags(): Promise<HubSelfTagSettings> {
  const r = await hubFetch("/admin/settings/tags");
  const body = (await r.json()) as { tags: string[]; nsfw: boolean };
  return { self_tags: body.tags, nsfw: body.nsfw };
}

export async function setDiscoveryTags(tags: string[], nsfw: boolean): Promise<void> {
  await hubFetch("/admin/settings/tags", {
    method: "PATCH",
    body: JSON.stringify({ tags, nsfw }),
  });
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
  const signed = (await (await hubFetch("/admin/directory-sign", {
    method: "POST",
    body: JSON.stringify(listing),
  })).json()) as { canonical_payload: unknown; hub_pubkey: string; signature: string };
  await rawFetch(`${directoryUrl.replace(/\/+$/, "")}/api/hubs`, {
    method: "POST",
    body: JSON.stringify({ ...listing, ...signed }),
  });
}

/** This hub's key, and what the directory at `directoryUrl` holds for it;
 *  `listing` is null when the directory has never heard of the hub. */
export async function loadDirectoryListing(directoryUrl: string): Promise<{ hubPubkey: string; listing: HubDirectoryListing | null }> {
  const { hub_url } = activeSession();
  const info = (await rawFetch(`${hub_url.replace(/\/+$/, "")}/info`).then((r) => r.json())) as { public_key: string };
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
  const r = await hubFetch("/badges");
  return r.json() as Promise<HubBadge[]>;
}

export async function listPendingBadges(): Promise<PendingBadgeOffer[]> {
  const r = await hubFetch("/badges/pending");
  return r.json() as Promise<PendingBadgeOffer[]>;
}

export async function acceptBadge(id: string): Promise<void> {
  await hubFetch(`/badges/pending/${id}/accept`, { method: "POST", body: JSON.stringify({}) });
}

export async function declineBadge(id: string): Promise<void> {
  await hubFetch(`/badges/pending/${id}/decline`, { method: "POST", body: JSON.stringify({}) });
}

export async function removeBadge(id: string): Promise<void> {
  await hubFetch(`/badges/${id}`, { method: "DELETE" });
}

export async function grantBadge(targetHubUrl: string, label: string): Promise<void> {
  await hubFetch("/admin/badges/issued", {
    method: "POST",
    body: JSON.stringify({ recipient_hub_url: targetHubUrl, label }),
  });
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
      (await (await hubFetch(params ? `/admin/certs?${params}` : "/admin/certs")).json()) as CertIssuance[],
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
      (await (await hubFetch(params ? `/hub/members?${params}` : "/hub/members")).json()) as MemberAdminInfo[],
    label: "listHubMembers",
  });
}

export async function getCertSettings(): Promise<CertAdmissionSettings> {
  const r = await hubFetch("/admin/settings/certs");
  return r.json() as Promise<CertAdmissionSettings>;
}

export async function saveCertSettings(settings: Partial<CertAdmissionSettings>): Promise<void> {
  await hubFetch("/admin/settings/certs", {
    method: "PATCH",
    body: JSON.stringify(settings),
  });
}

export async function issueCertManual(subjectPubkey: string, certType?: string): Promise<void> {
  await hubFetch(`/admin/certs/${subjectPubkey}`, {
    method: "POST",
    ...(certType ? { body: JSON.stringify({ cert_type: certType }) } : {}),
  });
}

/** A hub's certificate catalogue: this hub's, or another's by base URL
 *  (public, so a plain fetch reaches it). */
export async function listCertTypes(hubUrl?: string): Promise<CertType[]> {
  if (!hubUrl) return (await hubFetch("/certs/types")).json() as Promise<CertType[]>;
  const r = await fetch(`${hubUrl.replace(/\/$/, "")}/certs/types`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json() as Promise<CertType[]>;
}

export async function createCertType(name: string, description?: string): Promise<void> {
  await hubFetch("/admin/cert-types", { method: "POST", body: JSON.stringify({ name, description }) });
}

export async function deleteCertType(id: string): Promise<void> {
  await hubFetch(`/admin/cert-types/${id}`, { method: "DELETE" });
}

export async function revokeCert(subjectPubkey: string): Promise<void> {
  await hubFetch(`/admin/certs/${subjectPubkey}`, { method: "DELETE" });
}

// ---- Recovery contacts ----

export async function getRecoveryContacts(): Promise<RecoverySettings> {
  const r = await hubFetch("/recovery/contacts");
  return r.json() as Promise<RecoverySettings>;
}

export async function setRecoveryContacts(threshold: number, contactPubkeys: string[]): Promise<void> {
  await hubFetch("/recovery/contacts", {
    method: "PUT",
    body: JSON.stringify({ threshold, contacts: contactPubkeys }),
  });
}

export async function removeRecoveryContact(pubkey: string): Promise<void> {
  await hubFetch(`/recovery/contacts/${encodeURIComponent(pubkey)}`, { method: "DELETE" });
}

export async function listAdminRecoveryRequests(): Promise<RecoveryAdminRequest[]> {
  const r = await hubFetch("/admin/recovery/pending");
  return r.json() as Promise<RecoveryAdminRequest[]>;
}

export async function approveRecoveryRequest(requestId: string): Promise<void> {
  await hubFetch(`/admin/recovery/${requestId}/approve`, { method: "POST" });
}

export async function denyRecoveryRequest(requestId: string): Promise<void> {
  await hubFetch(`/admin/recovery/${requestId}/deny`, { method: "POST" });
}

// ---- Recovery: rotation-request open/status/attest. Unauthenticated on the
// hub (the requester/a contact may hold no session there at all) — plain
// rawFetch rather than hubFetch's active-session auth. ----

async function hubPublicKey(hubUrl: string): Promise<string> {
  const r = await rawFetch(`${hubUrl.replace(/\/$/, "")}/info`);
  const info = (await r.json()) as { public_key: string };
  return info.public_key;
}

/** This device's active identity always opens the request as the new key
 *  (identity-recovery.md — "O-new opens the request"); `oldPubkey` is the
 *  lost identity the caller remembers or was told out-of-band. */
export async function openRotationRequest(
  hubUrl: string,
  oldPubkey: string,
  reason?: string,
): Promise<RecoveryRequestBundle> {
  const identity = await loadIdentity();
  if (!identity) throw new Error("No local identity");
  // Sign with the identity key the hub knows this account by (roster
  // pubkey), NOT the derived multi-device master — contacts are designated
  // and requests approved against hub-known pubkeys.
  const newSeed = identity.seed_hex;
  const newPubkey = publicKeyHex(identity.seed_hex);
  const base = hubUrl.replace(/\/$/, "");
  const hubPubkey = await hubPublicKey(base);
  const newKeySignature = signRecoveryRequest(newSeed, hubPubkey, oldPubkey, newPubkey);

  const r = await rawFetch(`${base}/recovery/rotate-key`, {
    method: "POST",
    body: JSON.stringify({
      old_pubkey: oldPubkey,
      new_pubkey: newPubkey,
      reason,
      new_key_signature: newKeySignature,
    }),
  });
  const created = (await r.json()) as { id: string };
  return getRotationRequestBundle(hubUrl, created.id);
}

export async function getRotationRequestBundle(hubUrl: string, id: string): Promise<RecoveryRequestBundle> {
  const r = await rawFetch(`${hubUrl.replace(/\/$/, "")}/recovery/rotation-request/${id}`);
  return r.json() as Promise<RecoveryRequestBundle>;
}

/** The hub key a vouch signs: the key of the hub this client authenticated
 *  to, never the one the request carries. The request is hub-supplied, so
 *  trusting its field let a hostile hub collect a vouch that verifies on
 *  another hub. A request naming a different hub is refused outright. */
export function vouchHubKey(knownHubKey: string | undefined, requestHubKey: string): string {
  if (!knownHubKey) throw new Error("Not connected to this hub: cannot vouch for a request on it");
  if (knownHubKey.toLowerCase() !== requestHubKey.toLowerCase()) {
    throw new Error("This recovery request names a different hub than the one it came from");
  }
  return knownHubKey;
}

/** Signs the bundle as this device's active identity (the attesting contact)
 *  and submits it. Crypto stays client-side but never leaves this function —
 *  callers only ever see the fetched bundle, never raw key material. */
export async function attestRotationRequest(hubUrl: string, bundle: RecoveryRequestBundle): Promise<void> {
  const identity = await loadIdentity();
  if (!identity) throw new Error("No local identity");
  const contactSeed = identity.seed_hex;
  const attester = publicKeyHex(identity.seed_hex);
  const base = hubUrl.replace(/\/$/, "");
  const hubPubkey = vouchHubKey(
    allSessions().find((s) => s.hub_url.replace(/\/$/, "") === base)?.hub_pubkey,
    bundle.hub_pubkey,
  );
  const signature = signRecoveryAttestation(
    contactSeed,
    hubPubkey,
    bundle.old_pubkey,
    bundle.new_pubkey,
    bundle.nonce,
  );
  await rawFetch(`${hubUrl.replace(/\/$/, "")}/recovery/rotation-request/${bundle.id}/attest`, {
    method: "POST",
    body: JSON.stringify({ attester, signature }),
  });
}

// ---- Block / DM-blocks ----

export async function updateDmBlocks(blockedPubkeys: string[]): Promise<void> {
  // Server contract (identity.rs DmBlocksRequest) names the field `pubkeys`;
  // the old `blocked_pubkeys` body 422'd on every block and the caller's
  // empty catch hid it — blocks never persisted.
  await hubFetch("/identity/dm-blocks", {
    method: "PUT",
    body: JSON.stringify({ pubkeys: blockedPubkeys }),
  });
}

export async function getDmBlocks(): Promise<string[]> {
  const res = await hubFetch("/identity/dm-blocks");
  const body = (await res.json()) as { pubkeys: string[] };
  return body.pubkeys;
}

// ---- Channel reorder / reparent ----

export async function moveChannel(channelId: string, parentId: string | null): Promise<void> {
  await hubFetch(`/channels/${channelId}`, {
    method: "PATCH",
    body: JSON.stringify({ parent_id: parentId }),
  });
}

export async function reorderChannels(channelIds: string[]): Promise<void> {
  await hubFetch("/channels/reorder", {
    method: "POST",
    body: JSON.stringify({ channel_ids: channelIds }),
  });
}

// ---- Hub overview settings ----

export async function saveHubSettings(settings: {
  name?: string;
  description?: string;
  icon?: string;
  require_approval?: boolean;
  min_security_level?: number;
  max_channel_depth?: number;
  farewell_label?: string;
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
  await hubFetch("/hub", {
    method: "PATCH",
    body: JSON.stringify(settings),
  });
}

export async function getHubSettings(): Promise<{
  hub_name: string;
  hub_description: string;
  hub_icon: string;
  require_approval: boolean;
  min_security_level: number;
  max_channel_depth: number;
  farewell_label: string;
  default_invite_role_id: string | null;
  timezone: string;
  birthdays_enabled: boolean;
  afk_channel_id: string;
  afk_timeout_secs: number;
  name_color_mode: NameColorMode;
  max_attachment_bytes: number;
}> {
  const [settingsRes, infoRes] = await Promise.all([
    hubFetch("/hub/settings").then((r) => r.json() as Promise<{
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
    }>),
    hubFetch("/info").then((r) => r.json() as Promise<{
      name: string;
      description?: string | null;
      icon?: string | null;
      farewell_label?: string | null;
    }>),
  ]);
  return {
    hub_name: infoRes.name,
    hub_description: infoRes.description ?? "",
    hub_icon: infoRes.icon ?? "",
    require_approval: settingsRes.require_approval,
    min_security_level: settingsRes.min_security_level,
    max_channel_depth: settingsRes.max_channel_depth,
    farewell_label: infoRes.farewell_label ?? "",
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
  const r = await hubFetch("/invites", {
    method: "POST",
    body: JSON.stringify({
      max_uses: maxUses,
      expires_in_seconds: expiresInSeconds,
      grant_role_id: grantRoleId,
    }),
  });
  return r.json() as Promise<InviteInfo>;
}

// ---- Public listing (/federation/listing itself is unauthenticated, but
// hubFetch's auth header is harmless against it; the admin toggle lives at
// /admin/settings/listing) ----

export async function getHubListingStatus(): Promise<boolean> {
  const r = await hubFetch("/federation/listing");
  const body = (await r.json()) as { listed?: boolean };
  return body.listed ?? false;
}

export async function setHubListed(listed: boolean): Promise<void> {
  await hubFetch("/admin/settings/listing", {
    method: "PATCH",
    body: JSON.stringify({ listed }),
  });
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
      (await (await hubFetch(params ? `/invites?${params}` : "/invites")).json()) as InviteInfo[],
    label: "listInvites",
  });
}
