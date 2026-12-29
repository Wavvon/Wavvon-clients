import type { components } from "@wavvon/sdk";
import type { LockdownSettings } from "@wavvon/ui";
import { hubCall } from "../http";
import { activeHubCapabilities } from "../session";
import { fetchAllPages, LIST_CURSOR_ADMIN_CAP, LIST_CURSOR_CAP, LIST_MAX_PAGES, LIST_PAGE_SIZE, pageQuery } from "./paged";
import type { MemberHistoryEntry, BanlistFlag } from "@wavvon/ui";
import type {
  Report,
  BanInfo,
  BanlistSource,
  FederatedBanEntry,
  BanlistOverride,
  MuteInfo,
} from "../../types";

export async function reportMessage(messageId: string, reason: string, channelId?: string): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/messages/{id}/report", { params: { path: { id: messageId }, query: { channel_id: channelId } }, body: { reason } }),
  );
}

export async function listReports(status?: string): Promise<Report[]> {
  const query = status ? { status: status as "pending" | "reviewed" } : undefined;
  return (await hubCall((rest) => rest.GET("/admin/reports", { params: { query } }))) as Report[];
}

export async function reviewReport(
  reportId: string,
  action: "dismiss" | "delete_message" | "ban_user",
  note?: string,
): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/admin/reports/{id}/review", { params: { path: { id: reportId } }, body: { action, note } }),
  );
}

export async function getBanlistSettings(): Promise<{
  publish_banlist: boolean;
  sources: BanlistSource[];
}> {
  return (await hubCall((rest) => rest.GET("/admin/settings/banlist"))) as {
    publish_banlist: boolean;
    sources: BanlistSource[];
  };
}

export async function addBanlistSource(
  url: string,
  policy: "hard-reject" | "soft-flag",
): Promise<void> {
  await hubCall((rest) => rest.POST("/admin/banlist/sources", { body: { url, policy } }));
}

export async function removeBanlistSource(url: string): Promise<void> {
  await hubCall((rest) => rest.DELETE("/admin/banlist/sources", { body: { url } }));
}

export async function updateBanlistSourcePolicy(
  url: string,
  policy: "hard-reject" | "soft-flag",
): Promise<void> {
  await hubCall((rest) => rest.PATCH("/admin/banlist/sources", { body: { url, policy } }));
}

/** Ban list entries, walked to exhaustion: the hub used to stop at 1000 silently. */
export async function getBanlistEntries(source?: string): Promise<FederatedBanEntry[]> {
  return fetchAllPages<FederatedBanEntry>({
    capabilities: activeHubCapabilities(),
    capability: LIST_CURSOR_ADMIN_CAP,
    pageSize: LIST_PAGE_SIZE,
    maxPages: LIST_MAX_PAGES,
    // An entry is keyed by the pair, so the cursor is too.
    cursorOf: (e) => `${e.source_hub_pubkey}:${e.target_master_pubkey}`,
    fetchPage: async (params) => {
      const query = { ...pageQuery(params), source: source || undefined };
      return (await hubCall((rest) => rest.GET("/admin/banlist/entries", { params: { query } }))) as FederatedBanEntry[];
    },
    label: "getBanlistEntries",
  });
}

export async function getBanlistOverrides(): Promise<BanlistOverride[]> {
  return (await hubCall((rest) => rest.GET("/admin/banlist/overrides"))) as BanlistOverride[];
}

export async function addBanlistOverride(
  targetPubkey: string,
  overrideType: "whitelist" | "blacklist",
  reason?: string,
): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/admin/banlist/overrides", {
      body: { target_pubkey: targetPubkey, override_type: overrideType, reason },
    }),
  );
}

export async function removeBanlistOverride(targetPubkey: string): Promise<void> {
  await hubCall((rest) =>
    rest.DELETE("/admin/banlist/overrides/{pubkey}", { params: { path: { pubkey: targetPubkey } } }),
  );
}

export async function setBanlistPublish(publish: boolean): Promise<void> {
  await hubCall((rest) => rest.PATCH("/admin/settings/banlist", { body: { publish_banlist: publish } }));
}

// ---- Per-member moderation actions (mute / timeout / voice-mute) ----

export async function muteMember(targetPublicKey: string, reason: string | null): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/moderation/mutes", { body: { target_public_key: targetPublicKey, reason: reason ?? undefined } }),
  );
}

export async function timeoutMember(
  targetPublicKey: string,
  durationSeconds: number,
  reason: string | null,
): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/moderation/timeout", {
      body: { target_public_key: targetPublicKey, duration_seconds: durationSeconds, reason: reason ?? undefined },
    }),
  );
}

export async function unmuteMember(targetPublicKey: string): Promise<void> {
  await hubCall((rest) =>
    rest.DELETE("/moderation/mutes/{pubkey}", { params: { path: { pubkey: targetPublicKey } } }),
  );
}

/** Every mute and timeout on this hub, walked to exhaustion. */
export async function listMutes(): Promise<MuteInfo[]> {
  return fetchAllPages<MuteInfo>({
    capabilities: activeHubCapabilities(),
    capability: LIST_CURSOR_CAP,
    pageSize: LIST_PAGE_SIZE,
    maxPages: LIST_MAX_PAGES,
    cursorOf: (m) => m.target_public_key,
    fetchPage: async (params) =>
      (await hubCall((rest) =>
        rest.GET("/moderation/mutes", { params: { query: pageQuery(params) } }),
      )) as MuteInfo[],
    label: "listMutes",
  });
}

export type VoiceMuteInfo = components["schemas"]["VoiceMute"];

export async function voiceMuteMember(targetPublicKey: string, reason: string | null): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/moderation/voice-mutes", {
      body: { target_public_key: targetPublicKey, reason: reason ?? undefined },
    }),
  );
}

export async function voiceUnmuteMember(targetPublicKey: string): Promise<void> {
  await hubCall((rest) =>
    rest.DELETE("/moderation/voice-mutes/{pubkey}", { params: { path: { pubkey: targetPublicKey } } }),
  );
}

export async function listVoiceMutes(): Promise<VoiceMuteInfo[]> {
  return hubCall((rest) => rest.GET("/moderation/voice-mutes"));
}

/**
 * What other hubs have said about a member.
 *
 * The read side of `soft-flag`: a subscribed hub banned this person, this hub
 * let them in, and a moderator deciding what to do gets to know. Requires the
 * ban permission, same as the actions it informs.
 */
export async function fetchMemberHistory(pubkey: string): Promise<MemberHistoryEntry[]> {
  const body = (await hubCall((rest) =>
    rest.GET("/moderation/history/{pubkey}", { params: { path: { pubkey } } }),
  )) as { entries?: MemberHistoryEntry[] };
  return body.entries ?? [];
}

/** Soft-flag matches the hub raised (`moderation.banlistflags`); `cursor` is the last row id. */
export async function listBanlistFlags(status: "pending" | "dismissed", cursor?: string): Promise<BanlistFlag[]> {
  const query = { status, limit: 200, cursor: cursor || undefined };
  return (await hubCall((rest) => rest.GET("/moderation/banlist-flags", { params: { query } }))) as BanlistFlag[];
}

export async function dismissBanlistFlag(id: string): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/moderation/banlist-flags/{id}/dismiss", { params: { path: { id } } }),
  );
}

/**
 * Every ban on this hub, walked to exhaustion.
 *
 * The admin table wants the whole list — showing the first page of bans and
 * saying nothing would read as "this member is not banned" to whoever is
 * deciding whether to unban them.
 */
export async function listBans(): Promise<BanInfo[]> {
  return fetchAllPages<BanInfo>({
    capabilities: activeHubCapabilities(),
    capability: LIST_CURSOR_CAP,
    pageSize: LIST_PAGE_SIZE,
    maxPages: LIST_MAX_PAGES,
    cursorOf: (b) => b.target_public_key,
    fetchPage: async (params) =>
      (await hubCall((rest) =>
        rest.GET("/moderation/bans", { params: { query: pageQuery(params) } }),
      )) as BanInfo[],
    label: "listBans",
  });
}

/** Raid lockdown (`hub.lockdown`). */
export async function getLockdown(): Promise<LockdownSettings> {
  return hubCall((rest) => rest.GET("/admin/settings/lockdown"));
}

export async function putLockdown(settings: LockdownSettings): Promise<LockdownSettings> {
  return hubCall((rest) => rest.PUT("/admin/settings/lockdown", { body: settings }));
}

/** Mutes, kicks and bans from the member menus: no reason. */
export async function muteUser(pubkey: string): Promise<void> {
  await hubCall((rest) => rest.POST("/moderation/mutes", { body: { target_public_key: pubkey } }));
}

export async function kickUser(pubkey: string): Promise<void> {
  await hubCall((rest) => rest.POST("/moderation/kick", { body: { target_public_key: pubkey } }));
}

export async function banUser(pubkey: string, seconds?: number): Promise<void> {
  await hubCall((rest) => rest.POST("/moderation/bans", { body: { target_public_key: pubkey, duration_seconds: seconds } }));
}

export async function unbanUser(pubkey: string): Promise<void> {
  await hubCall((rest) => rest.DELETE("/moderation/bans/{pubkey}", { params: { path: { pubkey } } }));
}
