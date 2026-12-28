export { activeSession, getActiveHubId, setActiveHubId, resetHubSessions, getSession, allSessions, hubSupports, activeHubCapabilities, activeHubSupports } from "./session";
export { hubCall, HubApiError, asHubApiError, fetchWithTimeout, isNotMemberError } from "./http";
export { readPublic, readInfo } from "./publicHub";
export { hubCallAs } from "./hubCallAs";
export { HubWebSocket } from "./ws";
export type { WsHandlers } from "./ws";
export {
  loadSavedHubs,
  saveSavedHubs,
  upsertSavedHub,
  removeSavedHub,
  loadActiveHubId,
  saveActiveHubId,
  saveToken,
  loadToken,
  clearToken,
} from "./storage";
export type { SavedHub } from "./storage";

export {
  addHub,
  listHubs,
  setActiveHub,
  removeHub,
  leaveHub,
  redeemInvite,
  rejoinHub,
  pingHub,
  reauthorizeHub,
  refreshHubInfo,
  takeReinstalledHubs,
  previewHubInfo,
  previewInvite,
  previewApplication,
  verifyLanFingerprint,
  restorePersistedHubs,
  connectHubWebSocket,
  reconnectHubWebSocket,
  ChallengeRequiredError,
  fetchAdmissionChallenge,
  submitAdmissionChallenge,
} from "./commands/hubs";

export { getLobbyStatus, getLobbyWelcome, submitLobbyPow, isLobbyScopeConfined } from "./commands/lobby";
export type { LobbyStatus, LobbyWelcome, SubmitPowResult } from "./commands/lobby";

export {
  getMessages,
  sendMessage,
  editMessage,
  deleteMessage,
  addReaction,
  removeReaction,
  searchMessages,
  searchHub,
  getThreadReplies,
  subscribeChannel,
  unsubscribeChannel,
  getUnreadCounts,
  getUnreadCountsFor,
  setChannelVisibility,
  listNotificationsFor,
  markChannelReadOn,
  markChannelRead,
  sendTypingEvent,
  sendDmTypingEvent,
  sendSetStatus,
  sendSetStatusTo,
  getAllianceChannelMessages,
  sendAllianceChannelMessage,
  ensureAllianceSticker,
} from "./commands/messages";
export type { UnreadCount } from "./commands/messages";

export { sendAppJoin, listAppCommands, listApps } from "./commands/apps";

export {
  listConversations,
  getConversation,
  createConversation,
  getDmMessages,
  sendDm,
  dmSecurityState,
  acceptIdentityHead,
  acceptDeviceKey,
  onDmNotice,
  recordDeviceEvent,
} from "./commands/dms";

export {
  getHomeHubDesignation,
  fetchPublicProfile,
  readOwnHomeHubs,
  chooseHomeHubs,
  shareHomeHubs,
  onOwnHomeHubs,
  homeHubSession,
  homeHubClient,
  NotOnHomeHubError,
  NoHomeHubError,
  getPrefsBlob,
  refreshOwnControl,
  listOwnDevices,
  unlinkDevice,
  setDeviceIdleDays,
  retireThisDevice,
  createPairingHost,
  waitForPairingClaim,
  approvePairingClaim,
  keepHomeHubs,
  refusePairingClaim,
  claimPairingOffer,
  waitForPairingComplete,
  publishLinkedDevice,
  offerToTakeMaster,
  listMasterCandidates,
  transferMaster,
  parsePairingCode,
  PairingError,
} from "./commands/identity";
export type { ClaimedPairing, PairedDevice, PairingClaimInfo, PairingHost, MasterCandidate, ApproveLinkOptions } from "./commands/identity";

export {
  getDiscoveryTags,
  setDiscoveryTags,
  submitToDirectory,
  loadDirectoryListing,
  listBadges,
  listPendingBadges,
  acceptBadge,
  declineBadge,
  removeBadge,
  grantBadge,
  listCertIssuances,
  listHubMembers,
  getCertSettings,
  saveCertSettings,
  issueCertManual,
  listCertTypes,
  createCertType,
  deleteCertType,
  revokeCert,
  updateDmBlocks,
  getDmBlocks,
  moveChannel,
  reorderChannels,
  saveHubSettings,
  getHubSettings,
  createInvite,
  getHubListingStatus,
  setHubListed,
  listInvites,
} from "./commands/hubAdmin";

export {
  forumListPosts,
  forumGetPost,
  forumCreatePost,
  forumEditPost,
  forumDeletePost,
  forumCreateReply,
  forumEditReply,
  forumDeleteReply,
  forumPinPost,
  forumLockPost,
  markPostRead,
  forumAddPostReaction,
  forumRemovePostReaction,
  forumAddReplyReaction,
  forumRemoveReplyReaction,
  forumListTags,
  forumCreateTag,
  forumEditTag,
  forumDeleteTag,
  getAllianceChannelPosts,
  getAllianceChannelPost,
  createAllianceChannelPost,
  createAllianceChannelReply,
  reactAllianceForum,
  allianceForumWriteErrorCode,
} from "./commands/forum";
export type { AllianceForumWriteErrorCode } from "./commands/forum";

export { uploadFile, uploadAllianceFile, getAttachmentSettings, saveAttachmentSettings, getRecoveryAdminText, saveRecoveryAdminText } from "./commands/uploads";

export { fetchLinkPreview } from "./commands/linkPreview";

export { pinMessage, unpinMessage, getPins } from "./commands/pins";
export { listChannels, createChannel, updateChannel, deleteChannel } from "./commands/channels";
export { listHubEmojis } from "./commands/emojis";

export { getUserProfile, getMe, patchMe, type MePatch } from "./commands/profiles";

export { getMyProfileOnHub, updateMyProfileOnHub, patchMyProfileOnHub, getFindableByAllies, setFindableByAllies, getWidgetHidden, setWidgetHidden, NO_HUB_SESSION, type MyHubProfile } from "./commands/myProfile";
export { listWidgets, createWidget, updateWidget, deleteWidget, previewWidget } from "./commands/widget";
export { listHubThemes, fetchHubThemePackage, createHubTheme, publishHubTheme, setHubThemeInUse, removeHubTheme } from "./commands/hubThemes";
export { listHubLanguages, uploadHubLanguage, fetchHubLanguage, removeHubLanguage } from "./commands/hubLanguages";

export { createPoll, getPolls, votePoll, deletePoll, getAlliancePolls, createAlliancePoll, voteAlliancePoll } from "./commands/polls";

export {
  getEvents,
  getEvent,
  createEvent,
  rsvpEvent,
  deleteEvent,
  getEventRsvps,
  getEventAssignments,
  createEventSquadRooms,
  getAllianceEvents,
  createAllianceEvent,
  rsvpAllianceEvent,
} from "./commands/events";
export type { CreateEventSlotInput } from "./commands/events";

export { pushSupported, enablePush, disablePush, disableAllPush } from "./push";
export type { PushNotifyMode, PushPrefs, PushTexts } from "./push";

export { fetchVoiceRoster, kickFromVoice } from "./commands/voice";

export {
  listSoundboardClips,
  uploadSoundboardClip,
  deleteSoundboardClip,
  markSoundboardPlayed,
  fetchSoundboardAudioBytes,
} from "./commands/soundboard";

export {
  fetchMemberHistory,
  listBanlistFlags,
  dismissBanlistFlag,
  reportMessage,
  listReports,
  reviewReport,
  getBanlistSettings,
  addBanlistSource,
  removeBanlistSource,
  updateBanlistSourcePolicy,
  getBanlistEntries,
  getBanlistOverrides,
  addBanlistOverride,
  removeBanlistOverride,
  setBanlistPublish,
  muteMember,
  unmuteMember,
  listMutes,
  timeoutMember,
  voiceMuteMember,
  voiceUnmuteMember,
  listVoiceMutes,
  listBans,
  muteUser,
  kickUser,
  banUser,
  unbanUser,
} from "./commands/moderation";
export type { VoiceMuteInfo } from "./commands/moderation";

export {
  getChannelPermissions,
  listPermissionCatalogue,
  getMyChannelPermissions,
  setChannelRolePermissions,
  clearChannelRolePermissions,
} from "./commands/channelPermissions";
export type { MyChannelPermissions } from "./commands/channelPermissions";

export { fetchAllUsers, searchMemberKeys } from "./commands/users";
export { listRoles, createRole, updateRole, deleteRole, reorderRoles, listUserRoles, assignRoleToUser, removeRoleFromUser } from "./commands/roles";
export type { RoleCreateInput, RoleUpdateInput } from "./commands/roles";

export {
  listFriends,
  listPendingFriendRequests,
  sendFriendRequest,
  acceptFriendRequest,
  removeFriend,
} from "./commands/friends";

export { getAuditLog } from "./commands/audit";
export type { AuditLogEntry, AuditLogPage } from "@wavvon/ui";
export { listChannelBans, banFromChannel, unbanFromChannel } from "./commands/channelBans";
export type { ChannelBan } from "./commands/channelBans";
export { getTalkPower, setTalkPower } from "./commands/talkPower";
export { listHubIcons, createHubIcon, renameHubIcon, deleteHubIcon } from "./commands/hubIcons";
export type { HubIcon } from "./commands/hubIcons";
export {
  listAlliances, createAlliance, leaveAlliance,
  listPendingAllianceInvites, acceptAllianceInvite, declineAllianceInvite,
  listAllianceSharedChannels, shareChannelWithAlliance, unshareChannelFromAlliance,
  createAllianceInvite, sendAlliancePushInvite, joinAllianceByCode,
  getAllianceMembers, getAlliance, getOwnHubKey, setAlliancePeopleVisible, listAlliancePeople,
  listAllianceManagers, grantAllianceManager, revokeAllianceManager,
  listAllianceRoles, createAllianceRole, updateAllianceRole, deleteAllianceRole,
  listAllianceRoleHolders, addAllianceRoleHolder, removeAllianceRoleHolder,
} from "./commands/alliances";
export type { Alliance, AllianceDetail, AllianceMember, AllianceInvite, PendingAllianceInvite, SharedChannel } from "./commands/alliances";
export {
  setLobbySettings, listPendingUsers, approvePendingUser, setChallengeSettings,
} from "./commands/onboardingAdmin";
export type { PendingUser, ChallengeMode, ChallengeDifficulty } from "./commands/onboardingAdmin";
export { listMyCertifications, grantUserBadge } from "./commands/certifications";
export { badgeCatalogueActions } from "./commands/badgeCatalogue";
export type { Certification } from "./commands/certifications";
export { getSurveyAdmin, setSurveyAdmin, getSurveyResponses, getCurrentSurvey, submitSurvey, getApplicationAdmin, setApplicationAdmin, getApplicationForm, getApplicationStatus, submitApplication, getApplicationResponse, rejectApplication } from "./commands/survey";
export type { SurveyAdmin, SurveyQuestion, SurveyChoice, SurveyResponseView, SurveyAnswerInput } from "./commands/survey";

export {
  listRoleCategories,
  createRoleCategory,
  updateRoleCategory,
  deleteRoleCategory,
} from "./commands/roleCategories";
export type { RoleCategoryCreateInput, RoleCategoryUpdateInput } from "./commands/roleCategories";

