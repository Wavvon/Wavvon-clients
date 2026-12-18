// Action objects wired purely from static @platform imports — no App state,
// so they're built once at module scope instead of every render. Anything
// that closes over App state (userContextMenuActions, the various
// render*/onSave callbacks) stays in App.tsx or its container wrappers.
import {
  getUserProfile, listRoleCategories, patchMyProfileOnHub,
  activeHubSupports, listPermissionCatalogue,
} from "@platform";
import { getHubSettings, saveHubSettings, hubCall } from "@platform";
import {
  getChannelPermissions, setChannelRolePermissions, clearChannelRolePermissions,
  listChannelBans, banFromChannel, unbanFromChannel,
  listHubIcons, getTalkPower, setTalkPower,
} from "@platform";
import {
  listRoles, createRole, updateRole, deleteRole, reorderRoles,
  createRoleCategory, updateRoleCategory, deleteRoleCategory,
  listUserRoles, assignRoleToUser, removeRoleFromUser,
  getDiscoveryTags, setDiscoveryTags,
  listBadges, listPendingBadges, acceptBadge, declineBadge, removeBadge, grantBadge,
  createHubIcon, renameHubIcon, deleteHubIcon,
  getAuditLog,
  listCertIssuances, getCertSettings, saveCertSettings, issueCertManual, revokeCert, grantUserBadge,
  listCertTypes, createCertType, deleteCertType,
  listSoundboardClips, uploadSoundboardClip, deleteSoundboardClip,
  setLobbySettings, setChallengeSettings, getLobbyWelcome,
  getSurveyAdmin, setSurveyAdmin, getSurveyResponses,
  getApplicationAdmin, setApplicationAdmin,
  listAlliances, createAlliance, leaveAlliance,
  listPendingAllianceInvites, acceptAllianceInvite, declineAllianceInvite,
  listAllianceSharedChannels, shareChannelWithAlliance, unshareChannelFromAlliance,
  createAllianceInvite, sendAlliancePushInvite, joinAllianceByCode,
  getAlliance, getOwnHubKey, setAlliancePeopleVisible,
  listAllianceManagers, grantAllianceManager, revokeAllianceManager,
  listAllianceRoles, createAllianceRole, updateAllianceRole, deleteAllianceRole,
  listAllianceRoleHolders, addAllianceRoleHolder, removeAllianceRoleHolder,
  getAllianceMembers, listHubs, getActiveHubId, readInfo,
} from "@platform";
import { knownIssuerHubs, type AllianceRoleActions, type IssuerHub, type StickerPacksActions, type StickerStorageActions, type StickerSettingsActions } from "@wavvon/ui";
import {
  listStickerPacks, createStickerPack, renameStickerPack, deleteStickerPack,
  uploadStickerToPack, removeStickerFromPack,
  listStoredStickers, getStickerUsage, deleteStoredSticker, listStickerBlocklist, unblockSticker,
  getStickerSettings, saveStickerSettings,
} from "./commands/stickers";
import { fetchSoundboardAudioBytes } from "@platform";
import {
  adminListWebhooks, adminCreateWebhook, adminRegenerateWebhook, adminDeleteWebhook,
} from "./commands/apps";
import {
  getBanlistSettings, getBanlistEntries, getBanlistOverrides,
  addBanlistSource, removeBanlistSource, updateBanlistSourcePolicy,
  addBanlistOverride, removeBanlistOverride, setBanlistPublish,
} from "./commands/moderation";
import {
} from "@platform";
import { loadDefaultProfile, saveDefaultProfile, loadFollowsDefault } from "../utils/profiles";
import type {
  UserProfileCardActions,
  ChannelPermissionsTabActions, ChannelBansTabActions, ChannelTalkPowerTabActions,
  RolesSectionActions, MemberRoleManagerActions, ServerTagsSectionActions, InviteManagerActions,
  AuditLogSectionActions, MemberCertActions, EntryRequirementsActions, BadgesSectionActions, FederatedBanlistActions,
  SoundboardAdminSectionActions,
} from "@wavvon/ui";

// The member profile card's own-profile save also propagates to every other
// hub following the account's default profile (see utils/profiles.ts) — pure
// module-level plumbing, no App state needed.
export const profileCardActions: UserProfileCardActions = {
  getUserProfile: (pubkey) => getUserProfile(pubkey),
  listRoleCategories: () => listRoleCategories(),
  saveMyProfile: async (hubId, fields) => {
    await patchMyProfileOnHub(hubId, fields);
    const follows = loadFollowsDefault();
    if (follows.includes(hubId)) {
      const def = loadDefaultProfile();
      if (def) saveDefaultProfile({ ...def, ...fields });
      for (const hid of follows) {
        if (hid !== hubId) {
          try { await patchMyProfileOnHub(hid, fields); } catch { /* offline hub catches up later */ }
        }
      }
    }
  },
};

export const channelPermissionsTabActions: ChannelPermissionsTabActions = {
  getChannelPermissions,
  setChannelRolePermissions,
  clearChannelRolePermissions,
  listRoles,
  // The hub owns the catalogue; this build only knows how to name the ids.
  // Gated on the capability because an older hub has no such route at all.
  listPermissionCatalogue: async () =>
    activeHubSupports("permissions.catalogue") ? listPermissionCatalogue() : [],
};

export const channelBansTabActions: ChannelBansTabActions = {
  listChannelBans,
  banFromChannel,
  unbanFromChannel,
};

export const channelTalkPowerTabActions: ChannelTalkPowerTabActions = {
  getTalkPower,
  setTalkPower,
};

export const rolesActions = {
  listRoles, createRole, updateRole, deleteRole, assignRoleToUser, removeRoleFromUser,
  listRoleCategories, createRoleCategory, updateRoleCategory, deleteRoleCategory,
  // What this screen offers to tick comes from the hub, exactly as it does on
  // the channel overwrite tab. Gated on the capability because an older hub
  // has no such route at all.
  listPermissionCatalogue: async () =>
    activeHubSupports("permissions.catalogue") ? listPermissionCatalogue() : [],
} as RolesSectionActions;

/** `rolesActions` plus one-call reordering, for a hub advertising `roles.order`. */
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

export const memberRoleActions = { listRoles, listUserRoles, assignRoleToUser, removeRoleFromUser } as MemberRoleManagerActions;

export const serverTagsActions = {
  getDiscoveryTags, setDiscoveryTags,
  listBadges, listPendingBadges, acceptBadge, declineBadge, removeBadge, grantBadge,
} as ServerTagsSectionActions;

export const inviteActions = { listRoles, getHubSettings, saveHubSettings } as InviteManagerActions;

export const webhookActions = {
  loadWebhooks: adminListWebhooks,
  createWebhook: adminCreateWebhook,
  regenerateWebhook: adminRegenerateWebhook,
  deleteWebhook: adminDeleteWebhook,
};

export const auditLogActions = { getAuditLog } as AuditLogSectionActions;

/** A hub's `/info`, as an issuer the user can trust by address. */
export async function lookupIssuerHub(url: string): Promise<IssuerHub> {
  const base = url.trim().replace(/\/$/, "");
  const info = await readInfo<{ name: string; icon?: string | null; public_key: string }>(base);
  return { pubkey: info.public_key, name: info.name, url: base, icon: info.icon ?? null };
}

async function listKnownIssuerHubs(): Promise<IssuerHub[]> {
  const alliances = await listAlliances().catch(() => []);
  const partners = (await Promise.all(alliances.map((a) => getAllianceMembers(a.id).catch(() => [])))).flat();
  return knownIssuerHubs(listHubs(), partners, listHubs().find((h) => h.hub_id === getActiveHubId())?.hub_url);
}

export const memberCertActions: MemberCertActions = {
  listCertIssuances, getCertSettings, saveCertSettings, issueCertManual, revokeCert,
  listCertTypes, createCertType, deleteCertType,
};

export const banlistActions: FederatedBanlistActions = {
  getBanlistSettings, getBanlistEntries, getBanlistOverrides,
  addBanlistSource, removeBanlistSource, updateBanlistSourcePolicy,
  addBanlistOverride, removeBanlistOverride, setBanlistPublish,
};

export const entryActions: EntryRequirementsActions = {
  getCertSettings, saveCertSettings, listCertTypes,
  listKnownHubs: listKnownIssuerHubs,
  lookupHub: lookupIssuerHub,
  setLobbySettings, setChallengeSettings, getLobbyWelcome,
};

export const badgeActions: BadgesSectionActions = { grantUserBadge };

export const soundboardActions = {
  listSoundboardClips, uploadSoundboardClip, deleteSoundboardClip, fetchSoundboardAudioBytes,
} as SoundboardAdminSectionActions;

export const stickerPacksActions: StickerPacksActions = {
  listPacks: listStickerPacks,
  createPack: createStickerPack,
  renamePack: renameStickerPack,
  deletePack: deleteStickerPack,
  uploadSticker: uploadStickerToPack,
  removeSticker: removeStickerFromPack,
};

export const stickerStorageActions: StickerStorageActions = {
  listStored: listStoredStickers,
  getUsage: getStickerUsage,
  deleteSticker: deleteStoredSticker,
  listBlocklist: listStickerBlocklist,
  unblock: unblockSticker,
};

export const stickerSettingsActions: StickerSettingsActions = {
  getSettings: getStickerSettings,
  saveSettings: saveStickerSettings,
};

export const allianceActions = {
  listAlliances, createAlliance, leaveAlliance,
  listPendingAllianceInvites,
  acceptAllianceInvite: (inviteId: string, ownHubUrl: string) => acceptAllianceInvite(inviteId, ownHubUrl).then(() => {}),
  declineAllianceInvite,
  listAllianceSharedChannels, shareChannelWithAlliance, unshareChannelFromAlliance,
  createAllianceInvite, sendAlliancePushInvite,
  getAlliance, ownHubKey: getOwnHubKey,
  setAlliancePeopleVisible,
  listAllianceManagers: (allianceId: string) =>
    activeHubSupports("alliance.permissions") ? listAllianceManagers(allianceId) : Promise.resolve(null),
  grantAllianceManager,
  revokeAllianceManager,
  joinAllianceByCode: (inviterHubUrl: string, allianceId: string, inviteToken: string, ownHubUrl: string) =>
    joinAllianceByCode(inviterHubUrl, allianceId, inviteToken, ownHubUrl).then(() => {}),
};

/** Alliance roles, for a hub advertising `alliance.roles`. */
export const allianceRoleActions: AllianceRoleActions = {
  list: listAllianceRoles,
  create: createAllianceRole,
  update: updateAllianceRole,
  remove: deleteAllianceRole,
  holders: listAllianceRoleHolders,
  addHolder: addAllianceRoleHolder,
  removeHolder: removeAllianceRoleHolder,
  channelPermissions: getChannelPermissions,
};

export const hubIconActions = { listHubIcons, createHubIcon, renameHubIcon, deleteHubIcon };

// The application's answers live in the approval queue, and it maps no roles.
export const applicationActions = {
  getSurveyAdmin: getApplicationAdmin,
  setSurveyAdmin: setApplicationAdmin,
  getSurveyResponses: async () => [],
  loadAssignableRoles: async () => [],
};

export const surveyActions = {
  getSurveyAdmin, setSurveyAdmin, getSurveyResponses,
  loadAssignableRoles: () =>
    listRoles().then((roles) => roles.filter((r) => r.id !== "builtin-owner").map((r) => ({ id: r.id, name: r.name }))),
};

/** On a hub with `channels.browse`, a survey choice can also show channels. */
export const surveyActionsWithChannels = {
  ...surveyActions,
  loadChannels: () =>
    hubCall((rest) => rest.GET("/channels")).then((r) => r as { id: string; name: string; is_category: boolean }[]),
};

