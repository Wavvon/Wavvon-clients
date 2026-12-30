export type {
  Attachment,
  AttachmentRef,
  Reaction,
  Message,
  AllianceSharedChannel,
  BlockEntry,
  AppLaunchEvent,
  AppCommandDef,
  AppProfile,
  HubEmoji,
  ClaimantVoiceStatus,
  StagingGroup,
  Hub,
  NotifyMode,  ReactionCount,
  ForumAttachment,
  TagRef,
  ForumTagDef,
  PostSummary,
  ReplyView,
  PostDetail,
  PostListResponse,
  VoiceParticipant,
  PollOption,
  Poll,
  RsvpStatus,
  EventRsvp,
  EventSlot,
  HubEvent,
  EventMoveAssignment,
  AllianceInfo,
  Conversation,
  DmMessage,
  DmGuardian,
  WhisperTarget,
  WhisperList,
  WhisperReplyBind,
  SoundboardChip,
} from "./types";
export { Avatar } from "./components/Avatar";
export { CrestMark } from "./components/users/CrestMark";
export { dmPeerNames } from "./utils/dmPeerLabel";
export { absoluteCrest, applyCrestChoice, loadCrestOptions, CREST_CHOICE_KEY } from "./utils/crest";
export type { CrestChoiceActions } from "./components/profile/useCrestDraft";
export { publicHub, fetchHubInfo, tryHubInfo, dataOrNull, PUBLIC_READ_TIMEOUT_MS } from "./utils/publicHub";
export type { CrestPolicy, CrestPolicyActions } from "./components/admin/OtherHubsPage";
export type { CrestEditorActions, OwnCrest } from "./components/admin/CrestEditor";
export { AvatarPicker } from "./components/AvatarPicker";
export { generateAvatarDataUrl, randomAvatarSeed } from "./utils/avatarGenerator";
export { MessageAttachments, PendingAttachments } from "./components/Attachments";
export { PendingFiles } from "./components/PendingFiles";
export { takeText } from "./utils/unsentText";
export { ownerHub, refuseOversizeShared, refuseOversize, smallerCap, uploadCapOf, UPLOAD_CEILING_BYTES } from "./utils/uploadCap";
export { CHANNEL_RESYNC, resyncMessages } from "./utils/resyncMessages";
export { confirmVisit } from "./utils/confirmVisit";
export { useDmDrafts, type DmDraft } from "./hooks/useDmDrafts";
export { usePendingFiles } from "./hooks/usePendingFiles";
export { useArrivedDraft } from "./hooks/useArrivedDraft";
export type { PendingFile, PendingFilesState, TakenFiles } from "./hooks/usePendingFiles";
export { StoredAttachment } from "./components/StoredAttachment";
export { passphraseStrength, PASSPHRASE_STRENGTH_KEY } from "./utils/passphraseStrength";
export { countsToShow, firstUnreadId } from "./utils/unreadCounts";
export { toggleReaction } from "./utils/toggleReaction";
export { withOwnRow } from "./utils/ownRow";
export { checkDmPeer, type DmPeerCheck } from "./utils/dmPeer";
export { heardSpeakers } from "./utils/heardSpeakers";
export { readFileAsB64 } from "./utils/attachments";
export type { PassphraseStrength } from "./utils/passphraseStrength";
export { FullArchiveSection } from "./components/FullArchiveSection";
export type { FullArchiveSectionActions, FullArchiveRestoreResult } from "./components/FullArchiveSection";
export {
  ARCHIVE_KIND,
  ARCHIVE_DOCUMENT_VERSION,
  buildDmArchiveConversation,
  parseArchiveDocument,
  planRestore,
  totalRestored,
  totalSkipped,
} from "./utils/fullArchive";
export type {
  ArchiveDocument,
  ArchiveHub,
  ArchiveIdentity,
  DmArchiveConversation,
  DmArchiveMessage,
  ExistingAccountSnapshot,
  LocalPrefsSnapshot,
  RestorableArchive,
  RestorePlan,
  RestoreSummary,
  UnrestorableNote,
} from "./utils/fullArchive";
export { AppLaunchCard } from "./components/AppLaunchCard";
export { ErrorRetry } from "./components/ErrorRetry";
export { HubRefusedPanel } from "./components/HubRefusedPanel";
export { HubUnreachablePanel } from "./components/HubUnreachablePanel";
export { DisplayNamePrompt } from "./components/DisplayNamePrompt";
export { FocusTrap } from "./components/FocusTrap";
export { JoinForm } from "./components/JoinForm";
export { ApplicationPanel } from "./components/ApplicationPanel";
export { ApplicationPreview } from "./components/ApplicationPreview";
export type { ApplicationActions } from "./components/ApplicationPanel";
export { AdmissionChallenge } from "./components/AdmissionChallenge";
export type { AdmissionChallengeProps } from "./components/AdmissionChallenge";
export { Lightbox } from "./components/Lightbox";
export { BannerEditModal } from "./components/channels/BannerEditModal";
export { ChannelAlliancesTab } from "./components/channels/ChannelAlliancesTab";
export type { ChannelAlliancesTabActions } from "./components/channels/ChannelAlliancesTab";
export { GameCard } from "./components/GameCard";
export { GameModal, type MiniAppVoiceBridge } from "./components/GameModal";
export { HoverSubmenu } from "./components/HoverSubmenu";
export { HubClock } from "./components/HubClock";
export { ImagePicker } from "./components/ImagePicker";
export { KeyboardShortcuts } from "./components/KeyboardShortcuts";
export * from "./keybinds/keybinds";
export { useShortcuts, type ShortcutHandlers, type ShortcutContext } from "./keybinds/useShortcuts";
export { useKeybindings, type KeybindStorage, type KeybindingsState } from "./keybinds/useKeybindings";
export { requestComposerEmoji } from "./keybinds/composerEmoji";
export { KeybindsPage } from "./components/settings/keybinds/KeybindsPage";
export { TakenKeysProvider, useKeysInUse, takenBy, type TakenKey } from "./keybinds/takenKeys";
export { ChannelPalette } from "./components/ChannelPalette";
export { MessageContent } from "./components/MessageContent";
export { TypingIndicator } from "./components/TypingIndicator";
export { VoiceMoveMenu } from "./components/VoiceMoveMenu";
export type { VoiceMoveChannelOption } from "./components/VoiceMoveMenu";
export { VoiceMoveToast } from "./components/VoiceMoveToast";
export { NoticeToast } from "./components/NoticeToast";
export { VoiceMovePromptModal } from "./components/VoiceMovePromptModal";
export { StagingPanel } from "./components/StagingPanel";
export { StagingSlotGroup } from "./components/StagingSlotGroup";
export { EmojiPicker } from "./components/content/EmojiPicker";
export { ReconnectBanner } from "./components/content/ReconnectBanner";
export { EMOJI_CATALOG, QUICK_REACTIONS } from "./emojiCatalog";
export { ForumView } from "./components/forum/ForumView";
export type { ForumActions } from "./components/forum/ForumView";
export { ForumTagPicker } from "./components/forum/ForumTagPicker";
export { ForumTagManager } from "./components/forum/ForumTagManager";
export type { ForumTagManagerActions } from "./components/forum/ForumTagManager";
export { toggleTagSelection } from "./utils/forumTags";
export { forumPage, FORUM_PAGE_SIZE } from "./utils/forumPage";
export { EventCard } from "./components/events/EventCard";
export type { EventStagingCapability } from "./components/events/EventCard";
export { EventComposer } from "./components/events/EventComposer";
export type { CreateEventPayload } from "./components/events/EventComposer";
export { EventsPanel } from "./components/events/EventsPanel";
export { PollCard } from "./components/polls/PollCard";
export { PollComposer } from "./components/polls/PollComposer";
export type {
  Alliance,
  AllianceMember,
  AllianceDetail,
  AllianceInvite,
  PendingAllianceInvite,
  AllianceManager,
  AllianceRole,
  AllianceRoleHolder,
  SharedChannel,
  WebhookInfo,
  WebhookCreatedResult,
  EventSubscription,
  OutgoingWebhookSummary,
  OutgoingWebhookCreatedResult,
  OutgoingWebhookDelivery,
  HubIcon,
  SurveyChoice,
  SurveyQuestion,
  SurveyAdmin,
  SurveyResponseView,
  Survey,
  SurveyAnswer,
  ApplicationStatus,
  SurveyResponseAdmin,
} from "./types";
export { AlliancesSection } from "./components/admin/AlliancesSection";
export type { AlliancesSectionActions, AllianceManagerRoles } from "./components/admin/AlliancesSection";
export type { AllianceRoleActions } from "./components/admin/allianceRoleActions";
export { WebhooksSection } from "./components/admin/WebhooksSection";
export type { WebhooksSectionActions } from "./components/admin/WebhooksSection";
export { HubIconsSection } from "./components/admin/HubIconsSection";
export type { HubIconsSectionActions } from "./components/admin/HubIconsSection";
export type { SurveyAdminSectionActions } from "./components/admin/SurveyPage";
export type { JoinFormActions } from "./components/admin/JoinFormBox";
export type { RecoveryQueueActions } from "./components/admin/RequestsPage";
export { RecoveryAdminTextSection, RECOVERY_ADMIN_TEXT_MAX } from "./components/admin/RecoveryAdminTextSection";
export type { RecoveryAdminTextActions } from "./components/admin/RecoveryAdminTextSection";
export { SearchBar } from "./components/layout/SearchBar";
export type { GlobalSearchResult } from "./types";
export type { Report, ReportAction, BanlistSource, FederatedBanEntry, BanlistOverride } from "./types";
export { DiscoverPage } from "./components/hubs/DiscoverPage";
export { InterestsStep } from "./components/hubs/InterestsStep";
export { HubSuggestions } from "./components/hubs/HubSuggestions";
export { hubInterestsOrDefault, saveHubInterests } from "./utils/hubInterests";
export type { HubInterests } from "./utils/hubInterests";
export type { HubListing } from "./types";
export { HubSetupWizard } from "./components/hubs/HubSetupWizard";
export type { HubSetupWizardActions, HubSetupWizardCreateChannelFields } from "./components/hubs/HubSetupWizard";
export { Lobby } from "./components/layout/Lobby";
export type { LobbyActions } from "./components/layout/Lobby";
export type { LobbyStatusInfo, LobbyWelcomeInfo, SubmitPowResultInfo } from "./types";
export { resolveSessionScope } from "./utils/lobbyDecision";
export type {
  ReplyContext,
  Embed,
  EmbedField,
  ComponentRow,
  MessageComponent,
  SelectOption,
  User,
  LinkPreview,
} from "./types";
export { MessageEmbeds } from "./components/content/MessageEmbeds";
export { MessageReactions } from "./components/content/MessageReactions";
export { MessageComponents } from "./components/content/MessageComponents";
export { URL_RE } from "./components/content/MessageHelpers";
export { LinkPreviewCard } from "./components/content/LinkPreviewCard";
export { LinkPreviewInMessage } from "./components/content/LinkPreviewInMessage";
export { ReactionPicker } from "./components/content/ReactionPicker";
export { MessageContextMenu } from "./components/content/MessageContextMenu";
export { MessageRow } from "./components/content/MessageRow";
export type { MessageRowActions } from "./components/content/MessageRow";
export { ChannelHeader } from "./components/content/ChannelHeader";
export { ConnectionStatus } from "./components/content/ConnectionStatus";
export { ChannelComposer } from "./components/content/ChannelComposer";
export { ChannelMessageList } from "./components/content/ChannelMessageList";
export { DmView, type DmItemMessage } from "./components/content/DmView";
export { ContentArea } from "./components/content/ContentArea";
export type { VoiceStageInfo, VoiceFloor, VoiceStagePins } from "./components/content/VoiceStage";
export type { VoiceLive } from "./components/content/LiveTray";
export { PinnedMessagesModal } from "./components/content/PinnedMessagesModal";
export type { PinnedMessageEntry } from "./components/content/PinnedMessagesModal";
export { SavedMessagesModal } from "./components/content/SavedMessagesModal";
export { useSavedMessages } from "./hooks/useSavedMessages";
export type { SavedMessages } from "./hooks/useSavedMessages";
export { parseSaved, savedKey, toggleSaved, markSavedDeleted, remindDeadline, REMIND_IN, notifyReminder } from "./utils/savedMessages";
export { RemindAtModal } from "./components/content/RemindAtModal";
export type { SavedMessage } from "./utils/savedMessages";
export { ErrorBoundary } from "./components/ErrorBoundary";
export { SortableHubIcon, SortableChannelItem, SortableCategoryItem } from "./components/SortableItems";
export {
  PhoneOffIcon,
  MicOnIcon,
  MicOffIcon,
  DeafenIcon,
  ScreenShareIcon,
  CameraOnIcon,
  CameraOffIcon,
  PingIcon,
  CHANNEL_ICONS,
  ChannelIconGlyph,
  ChannelIcon,
  PinIcon,
  SearchIcon,
  MembersIcon,
  LinkIcon,
  FlagIcon,
  ReplyIcon,
  EditIcon,
  TrashIcon,
  VolumeIcon,
  GearIcon,
  PlusIcon,
  CloseIcon,
  ChevronIcon,
  ExpandIcon,
  ResetIcon,
  ForumIcon,
  BellOffIcon,
  LockIcon,
  PaperclipIcon,
  SpeakerIcon,
  ClockIcon,
  WhisperIcon,
  CakeIcon,
  CalendarIcon,
  WaveIcon,
  ReactionAddIcon,
  MessagesIcon,
  DiscoverIcon,
  MentionIcon,
  BookmarkIcon,
} from "./components/Icons";
export { HubStreamsPanel, liveScreenShares, camerasOn } from "./components/HubStreamsPanel";
export { ShareDialog, shareVideoConstraints, declaredQuality, estimateKbps } from "./components/voice/ShareDialog";
export type { ShareQuality, StreamLimits } from "./components/voice/ShareDialog";
export { ScreenShareModal, type ScreenShareOpts } from "./components/voice/ScreenShareModal";
export type { HubStreamInfo } from "./types";
export { ScreenShareViewer } from "./components/ScreenShareViewer";
export type { ScreenShareViewerRef } from "./components/ScreenShareViewer";
export type { ActiveStream } from "./types";
export { MobileShell } from "./components/MobileShell";
export {
  THEME_TOKENS,
  composeRgba,
  splitRgba,
} from "./themes/themeTokens";
export {
  THEME_MANIFEST_FILE,
  validateThemeManifest,
  loadTheme,
  exportTheme,
  newTheme,
  resolveScheme,
  applyThemeTokens,
  clearThemeTokens,
  readBaseToken,
  downloadTheme,
} from "./themes/theme";
export type { Scheme, SchemeMode, ThemeManifest, ThemePackage } from "./themes/theme";
export { PackageError, loadPackage, buildPackage } from "./themes/packageFormat";
export type { PackageSpec, LoadedPackage, PackageFiles } from "./themes/packageFormat";
export { contrastRatio, contrastWarnings, WCAG_AA } from "./themes/contrast";
export { createIdbPackageStore, createMemoryPackageStore, newPackageId, bytesToBase64, base64ToBytes } from "./themes/packageStore";
export type { PackageStore, StoredPackage } from "./themes/packageStore";
export { deviceThemeStore, themesForArchive, restoreThemes } from "./themes/themeStore";
export type { ThemeStore, ArchiveTheme, RestoredTheme } from "./themes/themeStore";
export { useThemes, primeHubTheme, hubThemeWanted, APPEARANCE_KEY } from "./hooks/useThemes";
export type { ThemesController, UseThemesOptions } from "./hooks/useThemes";
export {
  deviceLanguageStore,
  loadLangPack,
  exportLangPack,
  registerLangPack,
  registerInstalledLanguages,
  installLangPack,
  removeLangPack,
  languagesForArchive,
  restoreLanguages,
  MAX_LANG_BYTES,
} from "./languages/langPack";
export type { LangManifest, LangPackage, StoredLangPack, LanguageStore, ArchiveLanguage, RestoredLanguage } from "./languages/langPack";
export { loadHubTheme } from "./themes/hubTheme";
export type { HubThemeRef, HubTheme, HubThemeActions, HubThemeEntry } from "./themes/hubTheme";
export { LAYOUT_OPTIONS, LAYOUT_KEYS, LAYOUT_DEFAULTS, normalizeLayout, resolveLayout } from "./themes/layout";
export type { LayoutKey, LayoutChoice } from "./themes/layout";
export { ICON_NAMES, isIconName, OFF_STATE_ICONS } from "./themes/iconRegistry";
export { ThemesGallery } from "./components/ThemesGallery";
export { LanguagesGallery } from "./components/LanguagesGallery";
export type { ThemeListing } from "./themes/gallery";
export { AddHubModal } from "./components/hubs/AddHubModal";
export { invitePermissions } from "./utils/inviteRoles";
export { QuickInviteModal, type QuickInviteModalActions } from "./components/hubs/QuickInviteModal";
export { WelcomeScreen } from "./components/layout/WelcomeScreen";
export { UserContextMenu } from "./components/users/UserContextMenu";
export type { UserContextMenuActions } from "./components/users/UserContextMenu";
export { UserListGrouped } from "./components/users/UserListGrouped";
export { UserProfileCard } from "./components/users/UserProfileCard";
export type { UserProfileCardActions } from "./components/users/UserProfileCard";
export { FriendsModal } from "./components/users/FriendsModal";
export type { FriendsModalActions } from "./components/users/FriendsModal";
export { AutoGrowTextarea } from "./components/profile/AutoGrowTextarea";
export { StatusBubble } from "./components/profile/StatusBubble";
export { GameEmojiRow } from "./components/profile/GameEmojiRow";
export { BADGES_EARNED_CAP, BADGES_HIDE_CAP, readHubBadges, withProgramNames } from "./components/profile/hubBadges";
export type { RawHubProfile } from "./components/profile/hubBadges";
export {
  HEX_RE,
  safeRoleColor,
  distinguishingRoles,
  groupRolesByCategory,
  roleTintStyle,
  nameColorStyle,
} from "./utils/roleAppearance";
export type { RoleCategoryGroup } from "./utils/roleAppearance";
export type { NameColorMode } from "./types";
export { identityGradient, profileBannerStyle } from "./utils/identityColor";
export { insertAtLineStart } from "./utils/activityEmoji";
export type {
  RoleInfo,
  RoleCategory,
  Friend,
  FavoriteHub,
  BadgeSummary,
  UserProfile,
  MemberExit,
  PublicHubEntry,
  PublicHubProfile,
  MemberHistoryEntry,
  BanlistFlag,
  MemberHistoryActions,
} from "./types";
export type {
  ChannelRoleOverwrites,
  ChannelRolePermissions,
  ChannelPermissionsResponse,
  ChannelAllianceRolePermissions,
} from "./types";
export { sanitizeSvgMarkup } from "./utils/svgSanitize";
export {
  overwritableIds,
  deriveRowStates,
  buildOverwritePayload,
} from "./utils/channelPermissions";
export type { TriState, PermissionCatalogueEntry } from "./utils/channelPermissions";
export { EditDescriptionModal } from "./components/channels/EditDescriptionModal";
export { ChannelPermissionsTab } from "./components/channels/ChannelPermissionsTab";
export type { ChannelPermissionsTabActions } from "./components/channels/ChannelPermissionsTab";
export { ChannelBansTab } from "./components/channels/ChannelBansTab";
export type { ChannelBansTabActions, ChannelBanRow, ChannelBansTabUser } from "./components/channels/ChannelBansTab";
export { ChannelTalkPowerTab } from "./components/channels/ChannelTalkPowerTab";
export type { ChannelTalkPowerTabActions } from "./components/channels/ChannelTalkPowerTab";
export { ChannelSettingsModal, BANNER_MAX_BYTES, BANNER_MIME_TYPES } from "./components/channels/ChannelSettingsModal";
export type { ChannelSettingsModalChannel, ChannelSettingsSaveFields, BannerSource } from "./components/channels/ChannelSettingsModal";

// ---------------------------------------------------------------------------
// ChannelSidebar (parity hoist, 2026-07-20)
// ---------------------------------------------------------------------------
export { ChannelSidebar, categoryHasVisibleChannel } from "./components/layout/ChannelSidebar";
export { browseGroups, inSidebar, isShown, withShown } from "./components/channels/browseChannels";
export type { BrowseGroup } from "./components/channels/browseChannels";
export {
  INDENT_CAP,
  STEP,
  DRILL_DEPTH,
  computeIndent,
  resolveDrillInScope,
  computeDragIntent,
} from "./components/layout/channelSidebarLayout";
export type { IndentInfo, DrillInScope, DragIntent, DragRect } from "./components/layout/channelSidebarLayout";
export { WhisperPanel } from "./components/voice/WhisperPanel";
export { WhisperToasts } from "./components/voice/WhisperToasts";
export { ActivityPanel } from "./components/layout/ActivityPanel";
export {
  fromHubNotification, mergeHubActivity, markAllActivityRead, unreadChannelsByHub, whisperActivity,
  type ActivityItem, type ActivityFailure, type HubNotification, type AwaySummary,
} from "./utils/activity";
export { SoundboardPopover } from "./components/voice/SoundboardPopover";
export {
  isSpawnerChannel,
  resolveOwnerDisplayName,
} from "./utils/spawnerChannels";
export { moveChannelOptions, decideVoiceMove } from "./utils/voiceMove";
export type { VoiceMovePush, VoiceMoveDecision } from "./utils/voiceMove";

// ---------------------------------------------------------------------------
// HubAdminPage (parity hoist, 2026-07-20)
// ---------------------------------------------------------------------------
export { HubAdminPage } from "./components/admin/HubAdminPage";
export { canOpenHubAdmin, HUB_ADMIN_PERMISSIONS } from "./components/admin/hubAdminMenu";
export type { HubAdminTab, HubAdminPageProps, MemberAction } from "./components/admin/HubAdminPage";
export { RolesSection, ALL_PERMISSIONS } from "./components/admin/RolesSection";
export type { RolesSectionActions, RoleUpdateInput } from "./components/admin/RolesSection";
export type { MemberRoleManagerActions } from "./components/admin/memberRoleActions";
export type { RoleCategoryManagerActions } from "./components/admin/RolesSection";
export { ColorSwatchPicker } from "./components/admin/ColorSwatchPicker";
export { OtherHubsPage } from "./components/admin/OtherHubsPage";
export type { ServerTagsSectionActions } from "./components/admin/OtherHubsPage";
export { ProgramsPage } from "./components/admin/ProgramsPage";
export type { AdminApp, AppNeed, AppNeedStatus, ProgramsActions } from "./components/admin/ProgramsPage";
export { InviteManager } from "./components/admin/InviteManager";
export type { InviteManagerActions } from "./components/admin/InviteManager";
export { AuditLogSection, normalizeAuditPage } from "./components/admin/AuditLogSection";
export type { AuditLogSectionActions, AuditLogQuery } from "./components/admin/AuditLogSection";
export type { BadgesSectionActions } from "./components/admin/BadgesSection";
export type { EntryRequirementsActions } from "./components/admin/EntryRequirementsSection";
export type { MemberCertActions } from "./components/admin/CertificatesPage";
export type { BadgeCatalogueActions } from "./components/admin/BadgeCatalogueActions";

// ---------------------------------------------------------------------------
// Settings: ProfileTab / ProfileEditorSection + TABS skeleton (settings-ia.md
// parity hoist, 2026-07-20)
// ---------------------------------------------------------------------------
export { ProfileTab } from "./components/settings/ProfileTab";
export { PROFILE_PULL_MS, within } from "./utils/within";
export { ProfileEditorSection } from "./components/settings/ProfileEditorSection";
export { userSettingsLayout } from "./components/settings/userSettingsLayout";
export type { UserSettingsSection } from "./components/settings/userSettingsLayout";
export { IssuerHubPicker, knownIssuerHubs, type IssuerHub } from "./components/settings/IssuerHubPicker";
export {
  EMPTY_HUB_TRUST,
  hubMark,
  hubStanding,
  markHub,
  normalizePubkey,
  parseHubTrust,
  serializeHubTrust,
} from "./utils/hubTrust";
export type { HubMark, HubStanding, HubTrust, HubTrustControl } from "./utils/hubTrust";
export { AvatarChooser } from "./components/settings/AvatarChooser";
export type {
  ProfileAccountRef,
  ProfileDraftFields,
  HubProfileSnapshot,
  EarnedHubBadge,
  ProfileEditorActions,
  MyCertification,
  PerAccountProps,
} from "./types";
export { resolveManagingAccount } from "./utils/resolveManagingAccount";
export { loadHiddenBadgeSet, saveHiddenBadgeSet } from "./utils/hiddenBadges";
export { SettingsShell } from "./components/settings/SettingsShell";
export type { SettingsMenuGroup, SettingsMenuItem } from "./components/settings/SettingsShell";
export { useSettingsSubpage } from "./components/settings/SettingsSubpage";
export { DraftProvider, useDraftRegistry, useDraftSection } from "./components/settings/SettingsDraft";
export { SettingsAccountPicker } from "./components/settings/SettingsAccountPicker";
export { ActiveAccountOnlyNotice } from "./components/settings/ActiveAccountOnlyNotice";
export { StickersPage } from "./components/admin/StickersPage";
export type { StickerPacksActions, StickerSettingsActions } from "./components/admin/StickersPage";
export { EmojiPage } from "./components/admin/EmojiPage";
export type { HubEmojiActions } from "./components/admin/EmojiPage";
export { StickerStorageSection } from "./components/admin/StickerStorageSection";
export type { StickerStorageActions } from "./components/admin/StickerStorageSection";
export { AttachmentSettingsSection } from "./components/admin/AttachmentSettingsSection";
export type { AttachmentSettingsActions } from "./components/admin/AttachmentSettingsSection";
export { InviteClientsSection, MAX_INVITE_CLIENTS } from "./components/admin/InviteClientsSection";
export type { InviteClient, InviteClientInput, InviteClientsActions } from "./components/admin/InviteClientsSection";
export { HubVisibilityPage, directoryHubPage } from "./components/admin/HubVisibilityPage";
export type { HubDirectoryActions, HubDirectoryListing } from "./components/admin/HubVisibilityPage";
export { widgetEmbedCode } from "./components/admin/widgets/widgetModel";
export type { SavedWidget, WidgetActions, WidgetInput } from "./components/admin/widgets/widgetModel";
export { HubThemeLanguagesPage } from "./components/admin/HubThemeLanguagesPage";
export type { HubLanguagesActions } from "./components/admin/HubThemeLanguagesPage";
export { HubCardPage } from "./components/admin/HubCardPage";
export type { InviteLandingActions } from "./components/admin/HubCardPage";
export { StickerPicker } from "./components/stickers/StickerPicker";
export { StickerMessage } from "./components/stickers/StickerMessage";
export type { StickerActions, StickerCollectionState } from "./components/stickers/stickerActions";
export type { StickerToSend } from "./components/stickers/chatStickerActions";
export {
  stickerErrorKey, parseHubError, savedEntryFor, withSaved, withoutSaved, isSaved, needsExternal, stickerSrc,
} from "./utils/stickers";
export { SoundboardAdminSection } from "./components/admin/SoundboardAdminSection";
export type { SoundboardAdminSectionActions } from "./components/admin/SoundboardAdminSection";
export type { EntryBaseRulesActions } from "./components/admin/EntryBaseRules";
export { ChallengePreviewModal } from "./components/admin/ChallengePreviewModal";
export type {
  PendingUser,
  MemberAdminInfo,
  BanInfo,
  InviteInfo,
  HubSelfTagSettings,
  HubBadge,
  PendingBadgeOffer,
  SoundboardClip,
  Sticker,
  StickerPack,
  AdminSticker,
  StickerUsage,
  StickerBudget,
  StickerBlockEntry,
  StickerSettings,
  AttachmentSettings,
  AuditLogEntry,
  AuditLogPage,
  CertIssuance,
  CertAdmissionSettings,
  CertType,
  BadgeDef,
  BadgeDefRequest,
  BadgeAward,
  BadgeRule,
  BadgeLevel,
  TrustedCertType,
  ChallengeMode,
  ChallengeDifficulty,
  RecoveryAdminRequest,
} from "./types";

// Shared app-orchestration hooks (used by both web and desktop App.tsx).
export { useNoticeToast } from "./hooks/useNoticeToast";
export type { Notice } from "./hooks/useNoticeToast";
export { useVoiceMoveUx } from "./hooks/useVoiceMoveUx";
export type { VoiceMoveMenuState, VoiceChannelNameHint } from "./hooks/useVoiceMoveUx";
export { useVoiceKickedUx } from "./hooks/useVoiceKickedUx";
export { useFormerMembersState, FormerMembersContext } from "./hooks/useFormerMembers";

export { RemoveHubModal } from "./components/RemoveHubModal";
export { EncryptionWarningModal } from "./components/EncryptionWarningModal";
export { ReportsPage, groupReports } from "./components/admin/ReportsPage";
export type { BanlistFlagsActions, ContentReportsActions } from "./components/admin/ReportsPage";
export { RaidPage, lockdownSpan } from "./components/admin/RaidPage";
export type { LockdownActions, LockdownSettings } from "./components/admin/RaidPage";
export { BansPage } from "./components/admin/BansPage";
export type { FederatedBanlistActions } from "./components/admin/BansPage";
export { OutgoingWebhooksSection } from "./components/admin/OutgoingWebhooksSection";
export type { OutgoingWebhookActions } from "./components/admin/OutgoingWebhooksSection";
export {
  EventSubscriptionEditor,
  eventSubscriptionsAreValid,
} from "./components/events/EventSubscriptionEditor";
export type { EventSubscriptionEditorProps } from "./components/events/EventSubscriptionEditor";
export type { EncryptionWarning } from "./components/EncryptionWarningModal";
export { homeHubStatus } from "./utils/homeHubStatus";
export { resolveStoredPresence, storedPresenceFor } from "./utils/presenceExpiry";
export type { StoredPresence } from "./utils/presenceExpiry";
export { MUTE_FOR, muteDeadline, expiredMutes, withoutDeadlines } from "./utils/muteExpiry";
export type { MuteDeadlines, MuteFor, ExpiredMutes } from "./utils/muteExpiry";
export { notifyDelivery, addressedToMe } from "./utils/notifyDelivery";
export type { IncomingMessage, Delivery } from "./utils/notifyDelivery";
export { useMuteExpiry } from "./hooks/useMuteExpiry";
export type { HomeHubStatus } from "./utils/homeHubStatus";
export { useDmReadMarks } from "./hooks/useDmReadMarks";
export { useSending } from "./hooks/useSending";
export { useUnopenedDms } from "./hooks/useUnopenedDms";
export { useUnreadCounts } from "./hooks/useUnreadCounts";
export { useBatchedAnnouncement } from "./hooks/useBatchedAnnouncement";
export { ROOM_MAP_ATTENUATION } from "./components/content/VoiceRoomMap";
export type { VoiceRoomMapInfo } from "./components/content/VoiceRoomMap";
export { useJumpToMessage } from "./hooks/useJumpToMessage";
export { useOlderPages, mergeOlderPage, MESSAGE_PAGE_SIZE } from "./hooks/useOlderPages";
export { askConfirm, useConfirm } from "./components/ConfirmDialog";
export { SettingRow } from "./components/SettingRow";
export { HoverTips } from "./components/HoverTips";
export { SoundboardBurst } from "./components/SoundboardBurst";
export { applyHubLanguages, registerHubLanguages, loadHubLangPack, readHubLanguages, readHubLangPackBytes, LANGUAGE_CHOICE_KEY } from "./languages/hubLanguages";
export type { HubLanguagesInfo } from "./languages/hubLanguages";
export { shouldShowLanguageNotice } from "./languages/languageNotice";
export type { OfferedLanguage } from "./languages/languageNotice";
export { HubLanguageNotice } from "./components/HubLanguageNotice";
export { chooseLanguage } from "./components/settings/appearance/languageChoice";
export type { SettingRowProps } from "./components/SettingRow";
export { AppearanceSettings } from "./components/settings/appearance/AppearanceSettings";
export { AccountPage } from "./components/settings/account/AccountPage";
export type { AccountRowData } from "./components/settings/account/AccountRows";
export { DevicesPage } from "./components/settings/devices/DevicesPage";
export { IdentityRecoveryPage, WarningTriangle } from "./components/identity/IdentityRecoveryPage";
export { RecoverySetupWizard } from "./components/identity/RecoverySetupWizard";
export { hasRecoveryDraft, mayCloseSettings, mayQuit, onRecoveryDraft } from "./components/identity/recoveryDraft";
export { reviewPolicy } from "./utils/policyReview";
export type { AdminGuardianHub, DraftGuardian, HubOption, PolicyReview, RecoverySetupActions } from "./components/identity/RecoverySetupWizard";
export { RecoveryInProgressBanner, IdentityNoticesBar, IdentityBannerStack, guardianKindList } from "./components/identity/IdentityBanners";
export { RecoverIdentityFlow } from "./components/identity/RecoverIdentityFlow";
export type { RecoverActions, RecoveryAttemptView, RecoveryFactorState, BackupHint } from "./components/identity/RecoverIdentityFlow";
export { FriendApprovalCard } from "./components/identity/FriendApprovalCard";
export { GuardianInviteCard } from "./components/identity/GuardianInviteCard";
export type { FriendGuardianActions } from "./components/identity/FriendGuardianEnrol";
export { QrCode } from "./components/identity/QrCode";
export { identityErrorText } from "./utils/identityErrorText";
export { systemNotice } from "./utils/systemNotice";
export { PrivacyPage } from "./components/settings/privacy/PrivacyPage";
export type { BlockedRow } from "./components/settings/privacy/BlockedCard";
export type { DirectoryActions } from "./components/settings/privacy/DirectoryCard";
export type { HubVisibilityActions } from "./components/settings/privacy/HubVisibilityCard";
export { HelpPage } from "./components/settings/help/HelpPage";
export { loadDeviceAliases, saveDeviceAlias, desktopPlatformName } from "./utils/deviceAliases";
export { NotificationsSettings } from "./components/settings/notifications/NotificationsSettings";
export type { NotificationValues } from "./components/settings/notifications/NotificationsSettings";
export { VoiceSettings } from "./components/settings/voice/VoiceSettings";
export type { DeviceOption, MicTestState, StoredVoiceValues, VoiceSettingsValues } from "./components/settings/voice/voiceSettingsTypes";
export type { ConfirmRequest } from "./components/ConfirmDialog";
export { useHubPing, applyProbeResult, PING_INTERVAL_MS, OFFLINE_AFTER_FAILURES } from "./hooks/useHubPing";
export type { PingByHub, HubPingState } from "./hooks/useHubPing";
export { useWhisper } from "./hooks/useWhisper";
export { useActivity, type ActivityDeps, type ActivityHub } from "./hooks/useActivity";
export type { MentionRole } from "./utils/roleMentions";
export { useAwaySummary, type AwaySummaryDeps } from "./hooks/useAwaySummary";
export { AwaySummaryNotice } from "./components/layout/AwaySummaryNotice";
export { useTypingIndicators, typingKey, typingForScope } from "./hooks/useTypingIndicators";
export type { TypingDeps, TypingMap } from "./hooks/useTypingIndicators";
export type { WhisperDeps, WhisperParams } from "./hooks/useWhisper";
export type { UnreadCounts, UnreadCountsDeps } from "./hooks/useUnreadCounts";
export { usePresenceStatus } from "./hooks/usePresenceStatus";
export type { PresenceStatus } from "./hooks/usePresenceStatus";
export { useHubSetupWizardGate } from "./hooks/useHubSetupWizardGate";
export { useSoundboardChips, parseSoundboardPlayedEvent } from "./hooks/useSoundboardChips";
export type { SoundboardPlayedEvent } from "./hooks/useSoundboardChips";
export { useWhisperKeybinds } from "./hooks/useWhisperKeybinds";
export { useSharedChannel } from "./hooks/useSharedChannel";
export type { AllianceEmoji } from "./hooks/useMessageEmojis";
export { useNameOf } from "./hooks/useNameOf";
export type { SharedChannelDeps, SharedChannelState } from "./hooks/useSharedChannel";
export { CHANNEL_ACCESS_CHANGED, CHANNEL_MEMBERS_CHANGED, visitorHubUrl, withChannelMembers } from "./utils/channelMembers";
export type { ChannelMember } from "./utils/channelMembers";
export { useAlliances } from "./hooks/useAlliances";
export type { AllianceDeps, AlliancesReturn } from "./hooks/useAlliances";
export { applyWhisperLogEvent, pickReplyPubkey } from "./utils/whisperInbox";
export type { InboundWhisperEntry } from "./utils/whisperInbox";
export { ChannelContextMenu } from "./components/channels/ChannelContextMenu";
export { createChannelsReason } from "./components/layout/HubMenuItems";
export type { ChannelContextMenuProps } from "./components/channels/ChannelContextMenu";

export { BackgroundProcessor, loadBgMode, loadBgSource, saveBg } from "./utils/backgroundProcessor";
export type { BackgroundMode } from "./utils/backgroundProcessor";
export { HubTopBar } from "./components/layout/HubTopBar";
export type { HubTopBarProps } from "./components/layout/HubTopBar";
export { parseLayout, pruneLayout, mergeUnknownHubs, folderOf, EMPTY_LAYOUT } from "./utils/hubLayout";
export type { HubLayout, HubFolder } from "./utils/hubLayout";
export type { HubNotice } from "./hooks/useUnreadCounts";
export { UserMenu } from "./components/layout/UserMenu";
export { IdentityModal } from "./components/settings/IdentityModal";
export { ExportIdentityModal } from "./components/settings/ExportIdentityModal";
export type { UserMenuProps, MenuAccount } from "./components/layout/UserMenu";
export { useHubLayout } from "./hooks/useHubLayout";
export { memberActivity } from "./utils/memberActivity";
export type { MemberActivity } from "./utils/memberActivity";
export { OnboardingFrame } from "./components/layout/OnboardingFrame";
export { HubCard } from "./components/HubCard";
export { HubCardContext, type HubCardActions } from "./components/HubCardPopover";
export { loadHubCard, type HubCardData } from "./utils/hubCard";
export { readDisclosures, type MessageDisclosure } from "./utils/messageDisclosure";
export { SettingsModal } from "./components/settings/SettingsModal";
export { voiceTransportFailure, VOICE_UNREACHABLE_AFTER_MS } from "./utils/voiceFailure";
export {
  applyStatusColours,
  DEFAULT_STATUS_COLOURS,
  parseStatusColours,
  serializeStatusColours,
} from "./themes/statusColours";
export type { StatusColours } from "./themes/statusColours";
export { hubErrorText, errorText } from "./utils/hubErrorText";
export { holds } from "./utils/holds";
export { FORUM_CHANGED, forumUnread, type ForumNews } from "./utils/forumChanged";
export { POLL_DELETED, POLL_VOTES, type PollVotes } from "./utils/pollVotes";
export { RECOVERY_QUEUE_CHANGED } from "./utils/recoveryQueueChanged";

export * from "./identityTypes";
