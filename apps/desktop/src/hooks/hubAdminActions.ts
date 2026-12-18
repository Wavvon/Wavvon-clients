import { invoke } from "@tauri-apps/api/core";
import { knownIssuerHubs, normalizeAuditPage, readDisclosures, type ChallengeDifficulty, type ChallengeMode, type IssuerHub } from "@wavvon/ui";
import { tryHubInfo } from "@wavvon/ui";
import type {
  RoleInfo,
  RoleCategory,
  InviteInfo,
  Hub,
} from "../types";
import type {
  MemberHistoryEntry,
  BanlistFlag,
  PermissionCatalogueEntry,
  RolesSectionActions,
  MemberRoleManagerActions,
  ServerTagsSectionActions,
  InviteManagerActions,
  AuditLogSectionActions,
  MemberCertActions,
  EntryRequirementsActions,
  BadgesSectionActions,
  AllianceMember,
  AllianceManager,
  WebhooksSectionActions,
  AlliancesSectionActions,
  AllianceDetail,
  AdminApp,
  ProgramsActions,
  HubIconsSectionActions,
  SurveyAdminSectionActions,
  HubIcon,
  WebhookInfo,
  WebhookCreatedResult,
  SurveyAdmin,
  SurveyResponseView,
  HubSelfTagSettings,
  HubBadge,
  PendingBadgeOffer,
  CertIssuance,
  CertAdmissionSettings,
  CertType,
  BadgeDef,
  BadgeAward,
  Alliance,
  AllianceInvite,
  PendingAllianceInvite,
  SharedChannel,
  ContentReportsActions,
  LockdownActions,
  FederatedBanlistActions,
  BanlistSource,
  FederatedBanEntry,
  BanlistOverride,
  Report,
  OutgoingWebhookActions,
  OutgoingWebhookSummary,
  OutgoingWebhookCreatedResult,
  OutgoingWebhookDelivery,
  EventSubscription,
  AllianceRoleActions,
  AllianceRole,
  AllianceRoleHolder,
  ChannelPermissionsResponse,
} from "@wavvon/ui";

// Pure invoke wrappers for HubAdminPage's sections that take no hub-url
// argument (they operate on "the active hub" implicitly via the request's
// auth context) — no App state involved, so these are stable module-level
// consts rather than something rebuilt every render inside App's JSX.
/** `rolesActions` plus one-call reordering, for a hub advertising `roles.order`. */
export const reorderRoles = (roleIds: string[]) => invoke<RoleInfo[]>("reorder_roles", { roleIds });

export const rolesActions: RolesSectionActions = {
  listRoles: () => invoke<RoleInfo[]>("list_roles"),
  createRole: (input) =>
    invoke<RoleInfo>("create_role", {
      name: input.name,
      permissions: input.permissions,
      priority: input.priority,
      displaySeparately: input.display_separately,
      talkPower: input.talk_power ?? null,
    }),
  updateRole: (roleId, updates) =>
    invoke<RoleInfo>("update_role", {
      roleId,
      name: updates.name ?? null,
      permissions: updates.permissions ?? null,
      priority: updates.priority ?? null,
      displaySeparately: updates.display_separately ?? null,
      color: updates.color ?? null,
      icon: updates.icon ?? null,
      categoryId: updates.category_id ?? null,
      mentionable: updates.mentionable ?? null,
      talkPower: updates.talk_power ?? null,
    }),
  deleteRole: (roleId) => invoke("delete_role", { roleId }),
  assignRoleToUser: (pubkey, roleId) => invoke("assign_role", { targetPublicKey: pubkey, roleId }),
  removeRoleFromUser: (pubkey, roleId) => invoke("unassign_role", { targetPublicKey: pubkey, roleId }),
  // What this screen offers to tick is the hub's catalogue, not a list this
  // build carries — same command the channel overwrite tab uses.
  listPermissionCatalogue: () => invoke<PermissionCatalogueEntry[]>("list_permission_catalogue"),
  listRoleCategories: () => invoke<RoleCategory[]>("list_role_categories"),
  createRoleCategory: (input) =>
    invoke<RoleCategory>("create_role_category", { name: input.name, position: input.position }),
  updateRoleCategory: (id, updates) =>
    invoke<RoleCategory>("update_role_category", {
      categoryId: id,
      name: updates.name ?? null,
      color: updates.color ?? null,
      icon: updates.icon ?? null,
      position: updates.position ?? null,
    }),
  deleteRoleCategory: (id) => invoke("delete_role_category", { categoryId: id }),
};

export const rolesActionsWithOrder: RolesSectionActions = { ...rolesActions, reorderRoles };
export const rolesActionsWithEveryoneOrder: RolesSectionActions = { ...rolesActionsWithOrder, everyoneMovable: true };

const talkPowerVariants = new WeakMap<RolesSectionActions, RolesSectionActions>();

/** `actions` on a hub advertising `roles.talkpower`. One object per input,
 *  so the roles section, which reloads when its actions change, does not. */
export function withTalkPower(actions: RolesSectionActions): RolesSectionActions {
  let variant = talkPowerVariants.get(actions);
  if (!variant) {
    variant = { ...actions, talkPower: true };
    talkPowerVariants.set(actions, variant);
  }
  return variant;
}

export const memberRoleActions: MemberRoleManagerActions = {
  listRoles: () => invoke<RoleInfo[]>("list_roles"),
  listUserRoles: (pubkey) => invoke<RoleInfo[]>("list_user_roles", { targetPublicKey: pubkey }),
  assignRoleToUser: (pubkey, roleId) => invoke("assign_role", { targetPublicKey: pubkey, roleId }),
  removeRoleFromUser: (pubkey, roleId) => invoke("unassign_role", { targetPublicKey: pubkey, roleId }),
};

export const serverTagsActions: ServerTagsSectionActions = {
  getDiscoveryTags: () => invoke<HubSelfTagSettings>("get_discovery_settings"),
  setDiscoveryTags: (tags, nsfw, emoji) => invoke("set_discovery_tags", { tags, nsfw, emoji }),
  listBadges: () => invoke<HubBadge[]>("list_badges"),
  listPendingBadges: () => invoke<PendingBadgeOffer[]>("list_pending_badges"),
  acceptBadge: (id) => invoke("accept_badge", { badgeId: id }),
  declineBadge: (id) => invoke("decline_badge", { badgeId: id }),
  removeBadge: (id) => invoke("remove_badge", { badgeId: id }),
  grantBadge: (targetHubUrl, label) => invoke("grant_badge", { targetHubUrl, label }),
};

export const inviteActions: InviteManagerActions = {
  listRoles: () => invoke<RoleInfo[]>("list_roles"),
  getHubSettings: () =>
    invoke<{ default_invite_role_id: string | null }>("get_hub_settings").then((s) => ({
      default_invite_role_id: s.default_invite_role_id ?? null,
    })),
  saveHubSettings: (settings) =>
    invoke("update_hub_branding", { defaultInviteRoleId: settings.default_invite_role_id }),
};

/** Everything but this hub's own key, which needs the hub's URL: see `makeAllianceActions`. */
export const allianceActions: Omit<AlliancesSectionActions, "ownHubKey"> = {
  listAlliances: () => invoke<Alliance[]>("list_alliances"),
  getAlliance: (allianceId) => invoke<AllianceDetail>("get_alliance", { allianceId }),
  setAlliancePeopleVisible: (allianceId, visible) => invoke("set_alliance_people_visible", { allianceId, visible }),
  createAlliance: (name) => invoke<Alliance>("create_alliance", { name }),
  leaveAlliance: (allianceId) => invoke("leave_alliance", { allianceId }),
  listPendingAllianceInvites: () => invoke<PendingAllianceInvite[]>("list_pending_alliance_invites"),
  acceptAllianceInvite: (inviteId, ownHubUrl) =>
    invoke("respond_to_alliance_invite", { inviteId, accept: true, ownHubUrl }),
  declineAllianceInvite: (inviteId) =>
    invoke("respond_to_alliance_invite", { inviteId, accept: false }),
  listAllianceSharedChannels: (allianceId) =>
    invoke<SharedChannel[]>("list_alliance_shared_channels", { allianceId }),
  shareChannelWithAlliance: (allianceId, channelId, includeDescendants) =>
    invoke("share_channel_with_alliance", { allianceId, channelId, includeDescendants }),
  unshareChannelFromAlliance: (allianceId, channelId) =>
    invoke("unshare_channel_from_alliance", { allianceId, channelId }),
  createAllianceInvite: (allianceId) => invoke<AllianceInvite>("create_alliance_invite", { allianceId }),
  sendAlliancePushInvite: (allianceId, targetHubUrl, ownHubUrl, message) =>
    invoke("send_alliance_push_invite", { allianceId, targetHubUrl, ownHubUrl, message }),
  listAllianceManagers: (allianceId) =>
    invoke<AllianceManager[] | null>("alliance_managers", { allianceId, action: "list" }),
  grantAllianceManager: (allianceId, roleId) =>
    invoke("alliance_managers", { allianceId, action: "grant", roleId }).then(() => {}),
  revokeAllianceManager: (allianceId, roleId) =>
    invoke("alliance_managers", { allianceId, action: "revoke", roleId }).then(() => {}),
  joinAllianceByCode: (inviterHubUrl, allianceId, inviteToken, ownHubUrl) =>
    invoke("join_alliance", {
      inviterHubUrl, allianceId, inviteToken, ownHubPublicUrl: ownHubUrl,
    }).then(() => {}),
};

const allianceRoles = (allianceId: string, action: string, args: Record<string, string | undefined> = {}) =>
  invoke("alliance_roles", { allianceId, action, ...args });

export const allianceRoleActions: AllianceRoleActions = {
  list: (allianceId, opts) => allianceRoles(allianceId, opts?.localOnly ? "list_local" : "list") as Promise<AllianceRole[]>,
  create: (allianceId, { name, colour }) => allianceRoles(allianceId, "create", { name, colour: colour ?? undefined }).then(() => {}),
  // The shell sends only the fields it is given; "" is how the hub clears a colour.
  update: (allianceId, roleId, patch) =>
    allianceRoles(allianceId, "update", {
      roleId,
      name: patch.name,
      colour: patch.colour === undefined ? undefined : patch.colour ?? "",
    }).then(() => {}),
  remove: (allianceId, roleId) => allianceRoles(allianceId, "delete", { roleId }).then(() => {}),
  holders: (allianceId, roleId) => allianceRoles(allianceId, "holders", { roleId }) as Promise<AllianceRoleHolder[]>,
  addHolder: (allianceId, roleId, pubkey) => allianceRoles(allianceId, "add_holder", { roleId, pubkey }).then(() => {}),
  removeHolder: (allianceId, roleId, pubkey) => allianceRoles(allianceId, "remove_holder", { roleId, pubkey }).then(() => {}),
  channelPermissions: (channelId) => invoke<ChannelPermissionsResponse>("get_channel_permissions", { channelId }),
};

/** The alliance actions for one hub; `people` is the hub's `alliance.people`,
 *  `roles` its `alliance.roles`. */
export function makeAllianceActions(hubUrl: string, people: boolean, roles: boolean): AlliancesSectionActions {
  return {
    ...allianceActions,
    setAlliancePeopleVisible: people ? allianceActions.setAlliancePeopleVisible : undefined,
    roles: roles ? allianceRoleActions : undefined,
    ownHubKey: async () => {
      const info = await tryHubInfo(hubUrl);
      if (!info?.public_key) throw new Error("no /info");
      return info.public_key;
    },
  };
}

export const programsActions: ProgramsActions = {
  listApps: () => invoke<AdminApp[]>("admin_apps", { action: "list" }),
  grantNeed: (pubkey, need) => invoke<AdminApp>("admin_apps", { action: "grant", pubkey, need }),
  grantAllNeeds: (pubkey) => invoke<AdminApp>("admin_apps", { action: "grant_all", pubkey }),
};

export const submitToDirectory = (
  directoryUrl: string,
  tags: string[],
  languages: string[],
  bio: string,
  inviteCode: string | null,
) => invoke<void>("submit_to_directory", { directoryUrl, tags, languages, bio, inviteCode });

export const hubIconActions: HubIconsSectionActions = {
  listHubIcons: () => invoke<HubIcon[]>("list_hub_icons"),
  createHubIcon: (name, svgContent) => invoke<HubIcon>("create_hub_icon", { name, svgContent }),
  renameHubIcon: (iconId, name) => invoke("rename_hub_icon", { iconId, name }),
  deleteHubIcon: (iconId) => invoke("delete_hub_icon", { iconId }),
};

// The rest of HubAdminPage's sections need the active hub's URL, which is
// App state — these are factories rather than plain consts, parameterized
// by a getter so HubAdminContainer can supply "whichever hub is active
// right now" without the factories themselves closing over App state.
export function makeWebhookActions(getHubUrl: () => string): WebhooksSectionActions {
  return {
    loadWebhooks: () => invoke<WebhookInfo[]>("admin_list_webhooks", { hubUrl: getHubUrl() }),
    createWebhook: (channelId, displayName, avatarUrl) =>
      invoke<WebhookCreatedResult>("admin_create_webhook", { hubUrl: getHubUrl(), channelId, displayName, avatarUrl }),
    regenerateWebhook: (webhookId) =>
      invoke<WebhookCreatedResult>("admin_regenerate_webhook", { hubUrl: getHubUrl(), webhookId }),
    deleteWebhook: (webhookId) => invoke("admin_delete_webhook", { hubUrl: getHubUrl(), webhookId }),
  };
}

export function makeAuditLogActions(getHubUrl: () => string): AuditLogSectionActions {
  return {
    getAuditLog: async (opts) =>
      normalizeAuditPage(
        await invoke<unknown>("get_audit_log", {
          hubUrl: getHubUrl(),
          cursor: opts.cursor ?? null,
          limit: opts.limit,
          eventType: opts.eventType ?? null,
          actor: opts.actor ?? null,
          staffOnly: opts.staffOnly ?? null,
        }),
        opts.limit,
      ),
  };
}

/** A hub's `/info`, as an issuer the user can trust by address. */
export async function lookupIssuerHub(url: string): Promise<IssuerHub> {
  const base = url.trim().replace(/\/$/, "");
  const info = await invoke<{ name: string; icon?: string | null; public_key: string }>("preview_hub_info", { url: base });
  return { pubkey: info.public_key, name: info.name, url: base, icon: info.icon ?? null };
}

export function makeMemberCertActions(getHubUrl: () => string): MemberCertActions {
  return {
    listCertIssuances: () => invoke<CertIssuance[]>("list_issued_certs", { hubUrl: getHubUrl() }),
    getCertSettings: () => invoke<CertAdmissionSettings>("get_cert_settings", { hubUrl: getHubUrl() }),
    saveCertSettings: (settings) => invoke("save_cert_settings", { hubUrl: getHubUrl(), settings }),
    issueCertManual: (subjectPubkey, certType) => invoke("issue_cert", { hubUrl: getHubUrl(), subjectPubkey, certType: certType ?? null }),
    listCertTypes: (hubUrl) => invoke<CertType[]>("list_cert_types", { hubUrl: hubUrl ?? getHubUrl() }),
    createCertType: (name, description) => invoke("create_cert_type", { hubUrl: getHubUrl(), name, description: description ?? null }),
    deleteCertType: (id) => invoke("delete_cert_type", { hubUrl: getHubUrl(), id }),
    revokeCert: (subjectPubkey) => invoke("revoke_cert", { hubUrl: getHubUrl(), subjectPubkey }),
  };
}

export function makeBadgeActions(getHubUrl: () => string): BadgesSectionActions {
  return {
    grantUserBadge: (subjectPubkey, label, description, icon) =>
      invoke("grant_user_badge", { hubUrl: getHubUrl(), subjectPubkey, label, description, icon }),
    badgeCatalogue: {
      listBadgeDefs: () => invoke<BadgeDef[]>("list_badge_defs", { hubUrl: getHubUrl() }),
      previewBadgeDef: (request) => invoke<Record<string, number>>("preview_badge_def", { hubUrl: getHubUrl(), request }),
      createBadgeDef: (request) => invoke<BadgeDef>("create_badge_def", { hubUrl: getHubUrl(), request }),
      setBadgeDefHidden: (id, hidden) => invoke("set_badge_def_hidden", { hubUrl: getHubUrl(), id, hidden }),
      deleteBadgeDef: (id) => invoke("delete_badge_def", { hubUrl: getHubUrl(), id }),
      listBadgeAwards: (id) => invoke<BadgeAward[]>("list_badge_awards", { hubUrl: getHubUrl(), id }),
      grantBadgeDef: (id, subjects, level) => invoke("grant_badge_def", { hubUrl: getHubUrl(), id, subjects, level: level ?? null }),
      revokeBadgeAward: (id, pubkey) => invoke("revoke_badge_award", { hubUrl: getHubUrl(), id, pubkey }),
    },
  };
}

export function makeEntryActions(getHubUrl: () => string, readback = false): EntryRequirementsActions {
  return {
    getEntrySettings: readback
      ? async () => {
          const [settings, info] = await Promise.all([
            invoke<{ lobby_enabled?: boolean | null; challenge_difficulty?: string | null }>("get_hub_settings"),
            invoke<{ challenge_mode?: string | null }>("preview_hub_info", { url: getHubUrl() }),
          ]);
          return {
            lobby_enabled: settings.lobby_enabled ?? undefined,
            challenge_difficulty: (settings.challenge_difficulty ?? undefined) as ChallengeDifficulty | undefined,
            challenge_mode: (info.challenge_mode ?? undefined) as ChallengeMode | undefined,
          };
        }
      : undefined,
    getCertSettings: () => invoke<CertAdmissionSettings>("get_cert_settings", { hubUrl: getHubUrl() }),
    saveCertSettings: (settings) => invoke("save_cert_settings", { hubUrl: getHubUrl(), settings }),
    listCertTypes: (hubUrl) => invoke<CertType[]>("list_cert_types", { hubUrl: hubUrl ?? getHubUrl() }),
    listKnownHubs: async () => {
      const hubs = await invoke<Hub[]>("list_hubs");
      const alliances = await invoke<Alliance[]>("list_alliances").catch(() => [] as Alliance[]);
      const partners = (
        await Promise.all(
          alliances.map((a) => invoke<AllianceMember[]>("get_alliance_members", { allianceId: a.id }).catch(() => [] as AllianceMember[])),
        )
      ).flat();
      return knownIssuerHubs(hubs, partners, getHubUrl());
    },
    lookupHub: lookupIssuerHub,
    setLobbySettings: (lobbyEnabled, welcomeMd) =>
      invoke("set_lobby_settings", { hubUrl: getHubUrl(), lobbyEnabled, welcomeMd }),
    setChallengeSettings: (mode, difficulty) =>
      invoke("set_challenge_settings", { hubUrl: getHubUrl(), challengeMode: mode, challengeDifficulty: difficulty }),
    getLobbyWelcome: () =>
      invoke<{ welcome_md: string }>("lobby_get_welcome", { hubUrl: getHubUrl() }),
  };
}

export function makeSurveyActions(getHubUrl: () => string, browse = false): SurveyAdminSectionActions {
  return {
    // On a hub with `channels.browse`, a survey choice can also show channels.
    loadChannels: browse
      ? () => invoke<{ id: string; name: string; is_category: boolean }[]>("list_channels")
      : undefined,
    getSurveyAdmin: () => invoke<SurveyAdmin | null>("survey_admin_get", { hubUrl: getHubUrl() }),
    setSurveyAdmin: (survey) => invoke("survey_admin_put", { hubUrl: getHubUrl() , survey }),
    getSurveyResponses: () =>
      invoke<SurveyResponseView[]>("survey_admin_responses", { hubUrl: getHubUrl(), status: "all" }),
    loadAssignableRoles: () =>
      invoke<RoleInfo[]>("list_roles").then((roles) =>
        roles.filter((r) => r.id !== "builtin-owner").map((r) => ({ id: r.id, name: r.name }))
      ),
  };
}


// The join application (join-forms.md): the survey commands against its own
// route. Its answers are read in the approval queue, and it maps no roles.
export function makeApplicationActions(getHubUrl: () => string): SurveyAdminSectionActions {
  return {
    getSurveyAdmin: () =>
      invoke<SurveyAdmin | null>("survey_admin_get", { hubUrl: getHubUrl(), form: "application" }),
    setSurveyAdmin: (survey) =>
      invoke("survey_admin_put", { hubUrl: getHubUrl(), survey, form: "application" }),
    getSurveyResponses: async () => [],
    loadAssignableRoles: async () => [],
  };
}

// Content reports: the queue of what members flagged. Unlike most of the
// sections above these commands take no hub URL — `list_reports` /
// `review_report` act on the active session, the way the rest of the
// moderation surface will when it follows (parity pass, 2026-09-08).
export const fetchMemberHistory = (pubkey: string) =>
  invoke<MemberHistoryEntry[]>("fetch_member_history", { pubkey });
export const listBanlistFlags = (status: "pending", cursor?: string) =>
  invoke<BanlistFlag[]>("list_banlist_flags", { status, cursor: cursor ?? null, limit: 200 });
export const dismissBanlistFlag = (id: string) => invoke<void>("dismiss_banlist_flag", { id });

export const contentReportActions: ContentReportsActions = {
  listReports: (status) => invoke<Report[]>("list_reports", { status }),
  reviewReport: (reportId, action) => invoke("review_report", { reportId, action, note: null }),
};

// Raid lockdown (`hub.lockdown`), on the active session.
export const lockdownActions: LockdownActions = {
  getLockdown: () => invoke("get_lockdown"),
  putLockdown: (settings) => invoke("put_lockdown", { settings }),
};

// Federated ban lists. Every call acts on the active session, like the rest of
// the moderation tab.
export const banlistActions: FederatedBanlistActions = {
  getBanlistSettings: () =>
    invoke<{ publish_banlist: boolean; sources: BanlistSource[] }>("get_banlist_settings"),
  getBanlistEntries: (source) =>
    invoke<FederatedBanEntry[]>("get_banlist_entries", { source: source ?? null }),
  getBanlistOverrides: () => invoke<BanlistOverride[]>("get_banlist_overrides"),
  addBanlistSource: (url, policy) => invoke("add_banlist_source", { url, policy }),
  removeBanlistSource: (url) => invoke("remove_banlist_source", { url }),
  updateBanlistSourcePolicy: (url, policy) =>
    invoke("update_banlist_source_policy", { url, policy }),
  addBanlistOverride: (targetPubkey, overrideType, reason) =>
    invoke("add_banlist_override", { targetPubkey, overrideType, reason: reason ?? null }),
  removeBanlistOverride: (targetPubkey) =>
    invoke("remove_banlist_override", { targetPubkey }),
  setBanlistPublish: (publish) => invoke("set_banlist_publish", { publish }),
};

// Outgoing webhooks. Active-session calls like the rest of the moderation
// surface; only the disclosure read needs the hub's address, since /info is
// public. Memoize the result per hub: the section loads on mount, and a fresh
// object every render would reload it every render.
//
// `update` passes only the fields it was given — the Rust side builds the
// PATCH body from the ones that are Some, because the hub reads an absent
// field as "leave it alone" and Tauri cannot tell an omitted argument from an
// explicit null.
export const makeOutgoingWebhookActions = (hubUrl: string): OutgoingWebhookActions => ({
  disclosures: () => tryHubInfo(hubUrl).then(readDisclosures),
  list: () => invoke<OutgoingWebhookSummary[]>("admin_list_outgoing_webhooks"),
  create: (url, displayName) =>
    invoke<OutgoingWebhookCreatedResult>("admin_create_outgoing_webhook", {
      url,
      displayName,
    }),
  update: (id, patch) =>
    invoke("admin_update_outgoing_webhook", {
      id,
      url: patch.url ?? null,
      displayName: patch.display_name ?? null,
      active: patch.active ?? null,
    }),
  remove: (id) => invoke("admin_delete_outgoing_webhook", { id }),
  getSubscriptions: (id) =>
    invoke<EventSubscription[]>("admin_get_outgoing_webhook_subscriptions", { id }),
  setSubscriptions: (id, subscriptions) =>
    invoke<{ count: number }>("admin_set_outgoing_webhook_subscriptions", { id, subscriptions }),
  rotateSecret: (id) => invoke<{ secret: string }>("admin_rotate_outgoing_webhook_secret", { id }),
  enable: (id) => invoke("admin_enable_outgoing_webhook", { id }),
  listDeliveries: (id, params) =>
    invoke<OutgoingWebhookDelivery[]>("admin_list_outgoing_webhook_deliveries", {
      id,
      limit: params.limit ?? null,
      cursor: params.cursor ?? null,
      eventType: params.eventType ?? null,
      success: params.success ?? null,
    }),
});
