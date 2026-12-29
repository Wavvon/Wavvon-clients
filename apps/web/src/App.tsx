import type { SettingsTab } from "@components/settings/SettingsPage";
import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { confirmVisit, canOpenHubAdmin, countsToShow, withShown, useConfirm, useUnreadCounts, useNoticeToast, NoticeToast, ClockIcon, HubRefusedPanel, HubUnreachablePanel, AdmissionChallenge, ApplicationPanel, ApplicationPreview } from "@wavvon/ui";
import { useNotificationPrefs } from "./hooks/useNotificationPrefs";
import { useRemoveHubConfirm } from "./hooks/useRemoveHubConfirm";
import { useTypingIndicators } from "./hooks/useTypingIndicators";

import { useHubConnection } from "./hooks/useHubConnection";
import { useHubAdmin } from "./hooks/useHubAdmin";
import { useAlliances } from "./hooks/useAlliances";
import { useSettingsProfile } from "./hooks/useSettingsProfile";
import { useActiveHubTheme } from "./hooks/useActiveHubTheme";
import { useActiveHubLanguages } from "./hooks/useActiveHubLanguages";
import { useWhisper } from "./hooks/useWhisper";
import { useScreenShare } from "./hooks/useScreenShare";
import { useDms } from "./hooks/useDms";
import { useVoice } from "./hooks/useVoice";
import type { VoiceExtDeps } from "./hooks/useVoice";
import { useVideo } from "./hooks/useVideo";
import { useWsHandlers } from "./hooks/useWsHandlers";
import { useAddHubFlow } from "./hooks/useAddHubFlow";
import { useChannelCrud } from "./hooks/useChannelCrud";
import { useHubLifecycle } from "./hooks/useHubLifecycle";
import { useChannelMessages } from "./hooks/useChannelMessages";
import { useAppKeybinds } from "./hooks/useAppKeybinds";
import { useIdentityStatus } from "./hooks/useIdentityStatus";
import { FriendApprovals } from "./components/identity/FriendApprovals";
import { homeHubMissing, identityNeedsAttention } from "@wavvon/ui";
import { IdentityBanners } from "@components/identity/IdentityBanners";
import { startIdentityLayer } from "./platform/identityStatus";
import { useBlockedUsers } from "./hooks/useBlockedUsers";
import { useHubErrorToast } from "./hooks/useHubErrorToast";
import { useMeProfile } from "./hooks/useMeProfile";
import { useHubRestore } from "./hooks/useHubRestore";
import { usePathInviteHandoff } from "./hooks/usePathInviteHandoff";
import { usePermissions } from "./hooks/usePermissions";
import { useWhisperReply } from "./hooks/useWhisperReply";
import { useChannelDragEnd } from "./hooks/useChannelDragEnd";
import { appSessionKey, canOpenChannel, channelPath, classifyHubRefusal } from "@wavvon/core";
import { openVisit, setVisitSink, type VisitLease } from "./platform/allianceVisit";
import { getScoped, setScoped } from "./utils/accountScope";
import { useStatusColours } from "./utils/statusColours";
import { DISCOVERY_URL, MULTI_HUB } from "./constants";
import type {
  Channel,
  User,
  Hub,
  MeInfo,
  Conversation,
  Message,
} from "@shared/types";
import { SavedMessagesModal, hubErrorText, identityErrorText, notifyReminder, type SavedMessage } from "@wavvon/ui";
import { useSavedList } from "./hooks/useSavedList";
import type { AppLaunchEvent, AppOpenEvent } from "./types";
import { TakenKeysProvider, useKeysInUse } from "@wavvon/ui";
import { HubTopBar, useHubLayout, useKeybindings, formatBinding, KEYBINDS_SETTING, type KeybindStorage } from "@wavvon/ui";
import { useUserMenu } from "./hooks/useUserMenu";
import { visitorHubUrl, useSoundboardChips } from "@wavvon/ui";
import { WhisperToasts, ActivityPanel, useActivity, useAwaySummary, AwaySummaryNotice, folderOf, whisperActivity, type MentionRole } from "@wavvon/ui";
import { ContentArea } from "@components/layout/ContentArea";
import { ChannelSidebarContainer } from "@components/layout/ChannelSidebarContainer";
import { AppModals } from "@components/layout/AppModals";
import { listRoles, listUserRoles, assignRoleToUser, removeRoleFromUser, createInvite } from "@platform";
import {
  listHubIcons,
  forumListTags, forumCreateTag, forumEditTag, forumDeleteTag,
} from "@platform";
import type { UserContextMenuActions } from "@wavvon/ui";
import { getCurrentSurvey, setChannelVisibility, isLobbyScopeConfined, connectHubWebSocket, fetchAllUsers, setActiveHub } from "@platform";
import { getApplicationForm, getApplicationStatus, submitApplication, activeHubSupports } from "@platform";

// Module-level so the panel's load effect sees one object for the app's life;
// each call goes to whichever hub is active, and the panel is keyed by hub.
const applicationActions = {
  getForm: getApplicationForm,
  getStatus: getApplicationStatus,
  submit: submitApplication,
};
import { fetchAdmissionChallenge, submitAdmissionChallenge } from "@platform";
import { fetchMemberHistory } from "@platform";
import { SurveyModal } from "@components/polls/SurveyModal";
import { HubStreamsPanel, ScreenShareModal } from "@wavvon/ui";
import { AddHubModal, HubCardContext, type HubCardActions } from "@wavvon/ui";
import { QuickInviteModal } from "@wavvon/ui";
import { ChannelSettingsModal } from "@wavvon/ui";
import { EditDescriptionModal } from "@wavvon/ui";
import { AppLaunchCard, EventComposer, PollComposer, FocusTrap, GameModal, KeyboardShortcuts, ChannelPalette, ChannelContextMenu, VoiceMoveMenu, VoiceMoveToast, VoiceMovePromptModal, SearchBar, DiscoverPage, Lobby, HubSetupWizard, HubSuggestions, hubInterestsOrDefault } from "@wavvon/ui";
import { createEvent, createPoll } from "@platform";
import { moveChannelOptions } from "@wavvon/ui";
import { useVoiceMoveUx, useVoiceKickedUx, usePresenceStatus, useHubSetupWizardGate } from "@wavvon/ui";
import { HubAdminContainer } from "@components/admin/HubAdminContainer";
import {
  channelPermissionsTabActions, channelBansTabActions, channelTalkPowerTabActions,
} from "./platform/adminActions";
import { WelcomeScreenContainer } from "@components/layout/WelcomeScreen";
import { SettingsPageContainer } from "@components/settings/SettingsPageContainer";
import { UserContextMenu } from "@wavvon/ui";
import { FriendsModal } from "@wavvon/ui";
import { listFriends, listPendingFriendRequests, sendFriendRequest, acceptFriendRequest, removeFriend } from "@platform";
import { MobileShell } from "@wavvon/ui";
import { buildChannelTree } from "@wavvon/core";
import type { TreeNode } from "@wavvon/core";
import { listAppCommands, getDmBlocks, kickFromVoice, activeSession, sendAppJoin, listConversations } from "@platform";
import { sendSetStatus, searchHub } from "@platform";
import {
  listHubs,
  refreshHubInfo,
  takeReinstalledHubs,
  getMe,
  listChannels,
  listChannelsOn,
  muteUser,
  timeoutMember,
  kickUser,
  banUser,
  HubApiError,
  fetchWithTimeout,
  getLobbyStatus,
  getLobbyWelcome,
  submitLobbyPow,
} from "@platform";
import { getActiveHubId, getSession, notSignedIn, rejoinHub, reauthorizeHub, reconnectHubWebSocket, getUnreadCountsFor, hubSupports, listNotificationsFor, markChannelReadOn } from "@platform";
import {
  getMessages,
  getUnreadCounts,
  fetchPublicProfile,
  subscribeChannel,
} from "@platform";
import { getActiveAccountId, loadIdentity, setSwitchGuard } from "@identity/index";
import { useWebPush } from "./hooks/useWebPush";
import { IdentitySetupScreen, type IdentitySetupCompletion } from "@components/identity/IdentitySetupScreen";
import type { HubInputResult } from "@wavvon/core";

// ---- Types ----
type View = "channels" | "dms";

// ---- App ----

export interface AppProps {
  // Set by AccountRoot right after an in-place account switch initiated from
  // Settings → Account, so the user lands back there on the new account
  // instead of the main view.
  initialView?: "settings-account";
}

// Device-wide like the push-to-talk key, and synced (utils/syncedSettings.ts).
const KEYBIND_STORAGE: KeybindStorage = {
  read: () => { try { return localStorage.getItem(KEYBINDS_SETTING); } catch { return null; } },
  write: (raw) => { try { localStorage.setItem(KEYBINDS_SETTING, raw); } catch { /* storage unavailable */ } },
};

/** A hub that has not answered by now stops showing the one before it. */
const SLOW_HUB_MS = 1500;

export default function App({ initialView }: AppProps = {}) {
  const { t, i18n } = useTranslation();
  const { confirm: confirmReinstalled, dialog: reinstalledDialog } = useConfirm();
  const { hubErrorToast, showHubError } = useHubErrorToast();
  const { notice, showNotice, dismissNotice } = useNoticeToast();
  useStatusColours();

  // A saved hub that came back under a key its old one never endorsed was
  // reinstalled: the platform layer forgot it without signing in. Say so once,
  // and let the member decide whether to join the new hub at that address.
  async function offerReinstalledHubs() {
    const found = takeReinstalledHubs();
    if (found.length === 0) return;
    setHubs(listHubs());
    setActiveHubIdState(getActiveHubId());
    for (const hub of found) {
      const join = await confirmReinstalled({
        title: t("hub.reinstalled.title", { name: hub.hub_name }),
        body: t("hub.reinstalled.body", { url: hub.hub_url }),
        confirmLabel: t("hub.reinstalled.join"),
      });
      if (join) {
        setHubUrl(hub.hub_url);
        setShowAddHub(true);
        return;
      }
    }
  }
  // === Identity ===
  const [ready, setReady] = useState<"checking" | "setup" | "ok">("checking");
  const [publicKey, setPublicKey] = useState<string | null>(null);

  // Captured wholesale (not just destructured) so it can be passed straight
  // through to SettingsPageContainer/ChannelSidebarContainer as one grouped
  // prop (state-access-design.md Phase 1) — App still pulls out the handful
  // of fields it needs directly (useAppKeybinds, the mention-ping ref).
  const settingsProfile = useSettingsProfile(initialView);
  const { showSettings, setShowSettings, mentionPingEnabled } = settingsProfile;
  const identityStatus = useIdentityStatus();

  // === Hubs ===
  const hubLifecycle = useHubLifecycle({ loadHubData, resetChannelSelectionState, goToChannelsView });
  const {
    hubs, setHubs,
    activeHubId, setActiveHubIdState,
    activeHubTimezone, setActiveHubTimezone,
    pingByHub,
    lobbyHubs, setLobbyHubs,
    pendingApprovalHubs, setPendingApprovalHubs,
    refusedHubs, setRefusedHubs,
    unreachableHubId, setUnreachableHubId,
    handleSwitchHub,
    handleRemoveHub,
  } = hubLifecycle;
  // Removing a hub is local and reversible, but a removed *home* hub keeps
  // receiving this user's DMs — so the sidebar asks first rather than acting
  // (decisions.md, "Leave hub does not leave").
  const removeHubConfirm = useRemoveHubConfirm(handleRemoveHub, showHubError);
  const [hubLayout, setHubLayout] = useHubLayout(
    () => getScoped("wavvon.hubLayout"),
    useCallback((raw: string) => setScoped("wavvon.hubLayout", raw), []),
    hubs.map((h) => h.hub_id),
  );
  const hubConnection = useHubConnection();
  const { hubConnected, reconnectingHubs, handleStatusChange } = hubConnection;
  const [assertiveAnnouncement, setAssertiveAnnouncement] = useState("");
  const [showQuickInvite, setShowQuickInvite] = useState(false);
  const [homeHubUrl, setHomeHubUrl] = useState<string | undefined>(undefined);
  const justOnboardedRef = useRef(false);
  const [channelCtxMenu, setChannelCtxMenu] = useState<{ channel: Channel; x: number; y: number } | null>(null);
  // "Create event"/"create poll" from the channel context menu (create-anything
  // task): both composers are self-contained modals that only need a target
  // channel id, so they can be opened without switching to that channel first.
  const [eventComposerChannelId, setEventComposerChannelId] = useState<string | null>(null);
  const [pollComposerChannelId, setPollComposerChannelId] = useState<string | null>(null);

  // === Hub data ===
  const [channels, setChannels] = useState<Channel[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [meInfo, setMeInfo] = useState<MeInfo | null>(null);
  const [slashCommands, setSlashCommands] = useState<Array<{ command: string; description: string; app_name: string }>>([]);
  const alliances = useAlliances(activeHubId);
  const { alliedChannels, loadAlliances, resetAlliances, setAlliedShown } = alliances;
  // Whatever finds, names or counts a channel takes the allies' too; what
  // edits the hub's own tree takes `channels`.
  const allChannels = useMemo(() => [...channels, ...alliedChannels], [channels, alliedChannels]);

  // === View ===
  const [view, setView] = useState<View>("channels");
  const channelsRef = useRef<Channel[]>(allChannels);
  channelsRef.current = allChannels;
  const viewRef = useRef(view);
  viewRef.current = view;

  // === Unread / notifications ===
  const unreadCounts = useUnreadCounts();
  const {
    unreadByChannel, unreadByHub, noticeByHub, unreadDms, setUnreadDms,
    bumpUnread, seedUnreadFromServer,
  } = unreadCounts;
  // A member of two allied hubs has a shared channel in both: read is read.
  function clearUnread(hubId: string, channelId: string) {
    for (const id of new Set([hubId, ...hubs.map((h) => h.hub_id)])) unreadCounts.clearUnread(id, channelId);
  }

  // === Messages ===
  // App-side navigation when a channel is selected — one of
  // the two directions between this hook and useDms has to be a callback
  // defined here, since each needs the other's setter.
  function clearConversationSelection() { setSelectedConversation(null); }
  const channelMessages = useChannelMessages({
    activeHubId,
    setView,
    view,
    clearConversationSelection,
    clearUnread,
    bumpUnread,
    publicKey,
    openAtOwner,
    onError: showHubError,
  });
  const {
    selectedChannel, setSelectedChannel, selectedChannelRef, selectedChannelIdRef,
    messages, setMessages,
    editingMessageId, setEditingMessageId,
    editingDraft, setEditingDraft,
    replyTarget, setReplyTarget,
    stickToBottom, setStickToBottom,
    newWhileScrolledUp, setNewWhileScrolledUp,
    searchOpen, setSearchOpen,
    searchQuery, setSearchQuery,
    searchResults, setSearchResults,
    firstNotifyingMessageId, setFirstNotifyingMessageId,
    messagesEndRef, messagesEndChannelRef, messagesContainerRef, messageInputRef,
    handleScrollToMessage,
    handleSelectChannel,
    refreshOpenChannel,
    handleSend,
    handleSaveEdit,
    handleCancelEdit,
    handleStartEdit,
    handleDeleteMessage,
    handleToggleReaction,
    handleKeyDown,
    handleJumpToBottom,
    handleMessagesScroll,
    handleInputTextChange,
    handleCloseSearch,
  } = channelMessages;
  // On a phone the member list is a sheet over the chat, and on a tablet it
  // would leave the chat a few words wide: start it closed below 1024px.
  const [memberSidebarHidden, setMemberSidebarHidden] = useState(
    () => typeof window !== "undefined" && window.matchMedia?.("(max-width: 1023px)").matches === true,
  );

  // Reset shared by useHubLifecycle's handleSwitchHub (clearMessages=true) and
  // handleRemoveHub (clearMessages=false). Defined as a function declaration
  // (hoisted) so useHubLifecycle can be called before useChannelMessages,
  // useDms, and useAlliances exist — its body only runs later, once all three
  // are initialized.
  function resetChannelSelectionState(clearMessages: boolean) {
    setSelectedChannel(null);
    clearConversationSelection();
    resetAlliances();
    if (clearMessages) setMessages([]);
  }
  function goToChannelsView() { setView("channels"); }

  // === DMs ===
  const dms = useDms({
    view,
    setUnreadDms,
    onConversationSelected: () => { setSelectedChannel(null); setView("dms"); },
    showHubError,
  });
  const {
    conversations, setConversations, dmMessages,
    selectedConversation, setSelectedConversation, selectedConvRef,
    handleSelectConversation, handleStartConversation, handleSendDm,
    onDm, onDmMemberChanged, onDmDeliveryFailed, onDmHubStatus,
  } = dms;
  const notifyPrefs = useNotificationPrefs();
  const saved = useSavedList((due) => {
    for (const s of due) {
      showNotice(t("remind.toast", { excerpt: s.deleted ? t("saved.deleted") : s.excerpt.slice(0, 80) }));
      notifyReminder(s, t("remind.notification_title", { where: s.channel_name ? `#${s.channel_name}` : s.hub_name ?? "" }), (x) => openSavedRef.current(x));
    }
  });
  const openSavedRef = useRef<(s: SavedMessage) => void>(() => {});
  const [showSaved, setShowSaved] = useState(false);
  const webPush = useWebPush({
    accountId: getActiveAccountId(),
    hubs,
    hubNotifyMode: notifyPrefs.hubNotifyMode,
    channelNotifyMode: notifyPrefs.channelNotifyMode,
    muteDeadlines: notifyPrefs.muteDeadlines,
    loaded: channels.length > 0,
    onOpen: ({ kind, hubId, channelId, conversationId }) => {
      // The recovery pushes open where the user acts on them (identity-control-ux.md §5-§6).
      if (kind === "identity_recovery") {
        openRecoverySettings();
      } else if (kind === "recovery_approval") {
        activity.openPanel();
      } else if (kind === "identity_recovery_admin" && hubId) {
        void openRecoveryQueue(hubId);
      } else if (conversationId) {
        const conv = dms.conversations.find((c) => c.id === conversationId);
        if (conv) void dms.handleSelectConversation(conv);
      } else if (hubId && channelId) {
        void applyDeepLinkTarget(hubId, { kind: "channel", channelId });
      }
    },
  });
  const {
    hubNotifyMode, channelNotifyMode, pinnedChannels, collapsedCategories, hideSilenced,
    hideBirthdays, toggleHideBirthdays,
    setCollapsedCategories, toggleHideSilenced, effectiveNotifyMode,
  } = notifyPrefs;
  const silencedChannelIds = useMemo(() => {
    if (!activeHubId) return new Set<string>();
    return new Set(
      allChannels
        .filter((c) => !c.is_category && effectiveNotifyMode(activeHubId, c.id) === "silent")
        .map((c) => c.id),
    );
  }, [allChannels, activeHubId, effectiveNotifyMode]);
  const pubkeyToName = useMemo(() => {
    const m: Record<string, string | null> = {};
    for (const u of users) m[u.public_key] = u.display_name ?? null;
    return m;
  }, [users]);
  const { blockedUsers, setBlockedUsers, toggleBlockUser } = useBlockedUsers(showHubError);
  // Applied while that hub is open: by default in the hub build, after the
  // user opts in on the user build and desktop (useThemes hubThemesDefault).
  useActiveHubTheme(activeHubId, settingsProfile.themes.setHubTheme);
  useActiveHubLanguages(activeHubId);
  // === Hub admin ===
  const hubAdminState = useHubAdmin({
    activeHubId,
    // The sidebar renders the locally-stored hub list, whose hub_name/hub_icon
    // are written at add-time — sync them or a rename/icon change never shows
    // up there.
    onSaved: () => {
      if (!activeHubId) return;
      refreshHubInfo(activeHubId).then((info) => {
        if (info) setHubs(listHubs());
      }).catch(() => {});
    },
    onMemberRemoved: dropMember,
  });
  const {
    showHubAdmin, setShowHubAdmin,
    hubAdminTab, setHubAdminTab,
    maxChannelDepth,
    openHubAdmin,
  } = hubAdminState;

  const [showKeyboardShortcuts, setShowKeyboardShortcuts] = useState(false);

  // === New web-only UI state ===
  const [showDiscover, setShowDiscover] = useState(false);
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Full-screen image overlay, opened by clicking an image attachment. The
  // attachment renders inside a button either way, so without this the button
  // was there and did nothing.
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null);
  const [userContextMenu, setUserContextMenu] = useState<{
    user: User;
    position: { x: number; y: number };
  } | null>(null);

  // === Refs mirrored for WS handlers / voice (created early so the voice
  // cluster below, and useWsHandlers further down, can read them) ===
  const publicKeyRef = useRef<string | null>(publicKey);
  publicKeyRef.current = publicKey;
  const meInfoRef = useRef<MeInfo | null>(null);
  useEffect(() => { meInfoRef.current = meInfo; }, [meInfo]);
  const mentionPingEnabledRef = useRef(mentionPingEnabled);
  mentionPingEnabledRef.current = mentionPingEnabled;
  const effectiveNotifyModeRef = useRef(effectiveNotifyMode);
  effectiveNotifyModeRef.current = effectiveNotifyMode;

  // === Presence (own status, shared across every hub this account is on) ===
  const presence = usePresenceStatus({
    loadRaw: () => getScoped("wavvon.presence"),
    persist: (p) => { try { setScoped("wavvon.presence", JSON.stringify(p)); } catch { /* storage unavailable */ } },
    broadcast: (s, custom) => { try { sendSetStatus(s, custom); } catch { /* ws not ready */ } },
    // Optimistic: the hubs' member_status broadcasts will confirm. Invisible
    // shows the user offline (to everyone, incl. their own roster view); the
    // footer picker still reflects "invisible".
    applyToRoster: (s, custom) => {
      setUsers((prev) => prev.map((u) =>
        u.public_key === publicKey
          ? { ...u, online: s !== "invisible", status: s === "online" || s === "invisible" ? null : s, status_custom: s === "invisible" ? null : custom }
          : u,
      ));
    },
  });
  const { myPresence, myPresenceRef, handleSetStatus } = presence;
  const keybindings = useKeybindings(KEYBIND_STORAGE);
  const userMenu = useUserMenu({
    users,
    publicKey,
    presence,
    onOpenSettings: (tab) => { if (tab) settingsProfile.setSettingsTab(tab as SettingsTab); setShowSettings(true); },
    onOpenShortcuts: () => setShowKeyboardShortcuts(true),
    shortcutsBinding: formatBinding(keybindings.bindings.cheatsheet),
    settingsNeedsAttention: identityNeedsAttention(identityStatus),
  });

  // === Voice / video / whisper / voice-move UX ===
  // The listChannels() -> setChannels resync used when a spawner join
  // lands in a sibling room not yet in the local channel list.
  // Browse channels (channel-browse.md): saved on the hub one channel at a
  // time, then applied locally so the sidebar and the hub's count follow.
  async function handleSetChannelShown(ids: string[], shown: boolean) {
    const hubId = getActiveHubId();
    for (const id of ids) await setChannelVisibility(id, shown);
    setChannels((cs) => withShown(cs, ids, shown));
    setAlliedShown(ids, shown);
    if (hubId) for (const id of ids) unreadCounts.setChannelShown(hubId, id, shown);
  }

  function refetchChannels() {
    listChannels().then(setChannels).catch(() => {});
  }
  // Filled in below once useVideo/useWhisper/useVoiceMoveUx exist. useVoice
  // only ever reads extRef.current at call time (async), so it's safe for
  // this to start out as no-ops and be overwritten later in the same render.
  const voiceExtRef = useRef<VoiceExtDeps>({
    createVideoSession: () => {},
    disposeVideo: () => {},
    stopShare: () => {},
    stopWhisperIfActive: () => {},
    receiveWhisper: () => {},
    whisperOptout: () => false,
    onKicked: () => {},
    setVoiceChannelNameHint: () => {},
  });
  const voice = useVoice({
    publicKey, publicKeyRef, meInfoRef, showHubError, refetchChannels, extRef: voiceExtRef, channelsRef, visitRoom, silencedUsers: blockedUsers,
  });
  const video = useVideo({ showHubError, publicKeyRef });
  const voiceMoveUx = useVoiceMoveUx({ joinVoice: voice.handleVoiceJoin, isInVoice: voice.isInOrJoiningVoice });
  const voiceKickedUx = useVoiceKickedUx({ getVoiceChannelId: voice.getVoiceChannelId, leaveVoice: voice.handleVoiceLeave, onNotice: showNotice });
  const whisper = useWhisper({ activeHubId, voiceChannelId: voice.voiceChannelId });
  const stopShareRef = useRef(() => {});
  voiceExtRef.current = {
    createVideoSession: video.createVideoSession,
    disposeVideo: video.disposeVideo,
    stopShare: () => stopShareRef.current(),
    stopWhisperIfActive: () => { if (whisper.isWhispering) whisper.stopWhisper(); },
    receiveWhisper: whisper.receiveWhisperEvent,
    whisperOptout: () => whisper.whisperOptout,
    onKicked: (channelId) => voiceKickedUx.onVoiceKickedPush({ type: "voice_kicked", channel_id: channelId }),
    setVoiceChannelNameHint: voiceMoveUx.setVoiceChannelNameHint,
  };
  const whisperOptoutRef = useRef(whisper.whisperOptout);
  whisperOptoutRef.current = whisper.whisperOptout;
  const { whisperReplyBind, setWhisperReplyBind } = useWhisperReply(whisper, voice.voiceChannelId, users);
  const keysInUse = useKeysInUse({
    bindings: keybindings.bindings,
    pttKey: voice.pttConfig.enabled ? voice.pttConfig.key : null,
    whisperLists: whisper.whisperLists,
    whisperReply: whisperReplyBind,
  });
  const [surveyToShow, setSurveyToShow] = useState<import("@platform").SurveyAdmin | null>(null);
  const surveyDismissedRef = useRef<Set<string>>(new Set());
  // The active hub's onboarding survey, kept so Browse channels can offer
  // "Change my answers" after the first prompt is dismissed.
  const [activeSurvey, setActiveSurvey] = useState<import("@platform").SurveyAdmin | null>(null);
  // Registered so switchAccount can refuse a mid-voice switch at the source
  // (defense in depth alongside the disabled Switch button in Settings →
  // Account) — switching accounts while joined to a voice channel is blocked
  // outright, not auto-left on the caller's behalf.
  useEffect(() => {
    setSwitchGuard(() => (voice.voiceChannelId ? t("settings.account.accounts.switch_blocked_voice") : null));
    return () => setSwitchGuard(null);
  }, [voice.voiceChannelId, t]);

  const [activeApps, setActiveApps] = useState<Map<string, AppLaunchEvent>>(new Map());
  const [activeOpenApp, setActiveOpenApp] = useState<{ event: AppOpenEvent; hubUrl: string } | null>(null);
  useEffect(() => { if (!activeOpenApp) voice.clearRoomMover(); }, [activeOpenApp]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadingHub = useRef(false);
  // Whose channels are on screen: until the next hub answers they are the last one's.
  const shownHubRef = useRef<string | null>(null);
  const unreachableHubIdRef = useRef(unreachableHubId);
  unreachableHubIdRef.current = unreachableHubId;

  // === Identity init ===

  useEffect(() => {
    loadIdentity().then((rec) => {
      if (rec) {
        setPublicKey(rec.id);
        setReady("ok");
      } else {
        setReady("setup");
      }
    });
  }, []);

  function handleIdentityComplete(result: IdentitySetupCompletion) {
    loadIdentity().then((rec) => {
      if (rec) setPublicKey(rec.id);
      justOnboardedRef.current = true;
      setReady("ok");
      // Onboarding's suggestions end where the directory's own join does.
      if (result.join) {
        setHubUrl(result.join.hubUrl);
        setInviteCode(result.join.inviteCode);
        setShowAddHub(true);
      } else if (result.openDirectory) {
        setShowDiscover(true);
      }
    });
  }

  // === Typing ===
  const selectedConvIdRef = useRef<string | undefined>(undefined);
  const typingIndicators = useTypingIndicators(
    () => selectedChannelIdRef.current,
    () => selectedConvIdRef.current,
    () => publicKeyRef.current,
  );
  const { receiveTyping, pingTyping, pingDmTyping } = typingIndicators;
  const { chipsByChannel: soundboardChipsByChannel, receiveSoundboardPlayed } = useSoundboardChips(voice.selfDeafened, blockedUsers);
  const cameras = useMemo(() => {
    const m = new Map(video.remoteVideoStreams);
    if (publicKey && video.localVideoStream) m.set(publicKey, video.localVideoStream);
    return m;
  }, [video.remoteVideoStreams, video.localVideoStream, publicKey]);

  // === Refs ===
  const [showFriends, setShowFriends] = useState(false);

  // === WS handlers (stable via ref) ===

  const activeHubIdRef = useRef<string | null>(null);
  useEffect(() => { activeHubIdRef.current = activeHubId; }, [activeHubId]);

  // Outbound screen share + cross-channel hub-streams discovery.
  const screenShare = useScreenShare({
    activeHubIdRef, showHubError, visitRoom,
    channelById: (id) => channelsRef.current.find((c) => c.id === id),
    room: voice.voiceChannelId && voice.voiceHubUrl && voice.voiceLinkId
      ? { channelId: voice.voiceChannelId, hubUrl: voice.voiceHubUrl, linkId: voice.voiceLinkId }
      : null,
  });
  stopShareRef.current = screenShare.handleStopShare;
  const {
    screenShareViewerRef, activeScreenShares,
    hubStreams, showHubStreams, setShowHubStreams, openedIds,
    handleStartShare, handleOpenHubStreams, handleWatchStream,
    handleStopWatchStream, onScreenShare, onStreamSocket,
  } = screenShare;
  const onVisitSocket = (linkId: string, open: boolean) => { onStreamSocket(linkId, open); hubConnection.markVisit(linkId, open); };
  const visitSocketRef = useRef(onVisitSocket);
  visitSocketRef.current = onVisitSocket;

  const hubsRef = useRef<Hub[]>([]);
  useEffect(() => { hubsRef.current = hubs; }, [hubs]);

  // Every hub's counts come from that hub, not only the open one's, so each
  // tab shows what it owes after a reload. A hub not yet connected is tried
  // again on the next change to the list.
  const seededHubs = useRef(new Set<string>());
  useEffect(() => {
    for (const h of hubs) {
      if (seededHubs.current.has(h.hub_id) || !getSession(h.hub_id)) continue;
      seededHubs.current.add(h.hub_id);
      getUnreadCountsFor(h.hub_id)
        .then((counts) => seedUnreadFromServer(h.hub_id, countsToShow(counts, (c) => effectiveNotifyModeRef.current(h.hub_id, c))))
        .catch(() => seededHubs.current.delete(h.hub_id));
    }
  }, [hubs, seedUnreadFromServer]);

  useEffect(() => {
    selectedConvIdRef.current = selectedConversation?.id;
  }, [selectedConversation]);

  // A kicked or banned member's row goes at once: the hub only broadcasts
  // MemberOffline, which would leave them listed as merely offline.
  function dropMember(pubkey: string) {
    setUsers((prev) => prev.filter((u) => u.public_key !== pubkey));
    fetchAllUsers().then(setUsers).catch(() => {});
  }

  const { showDisplayNamePrompt, setShowDisplayNamePrompt, handleSaveFirstRunName, handleHubProfileSaved } = useMeProfile({
    meInfo, setMeInfo, setUsers, activeHubId, showHubError,
  });

  const loadHubDataRef = useRef<() => Promise<void>>(async () => {});
  loadHubDataRef.current = loadHubData;
  const loadAlliancesRef = useRef(loadAlliances);
  loadAlliancesRef.current = loadAlliances;
  const refreshOpenChannelRef = useRef(refreshOpenChannel);
  refreshOpenChannelRef.current = refreshOpenChannel;
  const watchViewedRoomRef = useRef(voice.watchViewedRoom);
  watchViewedRoomRef.current = voice.watchViewedRoom;

  const viewedRoom = selectedChannel?.channel_type === "voice" && selectedChannel.id !== voice.voiceChannelId ? selectedChannel.id : null;
  useEffect(() => {
    voice.viewRoom(viewedRoom);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewedRoom, activeHubId]);

  // Renamed or edited by someone else while it is open.
  useEffect(() => {
    if (!selectedChannel || selectedChannel.allied) return;
    const now = channels.find((c) => c.id === selectedChannel.id);
    if (now) setSelectedChannel(now);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channels]);

  // An ally's channel changes without being opened again: its hub goes and
  // comes back, its roles open or close it, it stops being shared.
  useEffect(() => {
    if (!selectedChannel?.allied) return;
    setSelectedChannel(alliedChannels.find((c) => c.id === selectedChannel.id) ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alliedChannels]);

  const { stableHandlers, stableHandlersRef } = useWsHandlers({
    activeHubIdRef, hubsRef, viewRef, selectedChannelRef, meInfoRef, publicKeyRef,
    myPresenceRef, effectiveNotifyModeRef, mentionPingEnabledRef, whisperOptoutRef,
    setMessages, setStickToBottom, setNewWhileScrolledUp, bumpUnread,
    setUsers, setChannels, setHubs, setActiveHubTimezone,
    onRolesChanged: () => { getMe().then(setMeInfo).catch(() => {}); },
    loadVoiceRoster: voice.loadRoster,
    onDm, onDmMemberChanged, onDmDeliveryFailed, onDmHubStatus, receiveTyping,
    onScreenShare, onStreamSocket, receiveSoundboardPlayed,
    handleStatusChange, setAssertiveAnnouncement, showHubError,
    onAnyMessageDeleted: saved.markDeleted,
    unreachableHubIdRef, loadHubDataRef, loadAlliancesRef, refreshOpenChannelRef, watchViewedRoomRef,
    voiceOnVoiceState: voice.onVoiceState,
    voiceOnVoiceZoneState: voice.onVoiceZoneState,
    voiceOnVoiceZoneCreated: voice.onVoiceZoneCreated,
    voiceOnVoiceZoneDestroyed: voice.onVoiceZoneDestroyed,
    voiceOnVoicePositionUpdated: voice.onVoicePositionUpdated,
    voiceOnVoicePositionRefused: voice.onVoicePositionRefused,
    handleVideoMessage: video.handleVideoMessage,
    receiveWhisperEvent: whisper.receiveWhisperEvent,
    onVoiceMovePush: voiceMoveUx.onVoiceMovePush,
    onVoiceKickedPush: voiceKickedUx.onVoiceKickedPush,
    setActiveApps, setActiveOpenApp,
  });

  // A visit's socket speaks for one room: its cameras, its shares, refusals.
  // Who is in it and what they do is read by the room itself.
  useEffect(() => {
    setVisitSink({
      onEvent: (raw) => {
        const h = stableHandlersRef.current;
        const type = String(raw.type);
        if (type.startsWith("video_") || type === "voice_joined" || type === "voice_participant_left") h.onVideo?.(raw);
        else if (type.startsWith("screen_share_") || type.startsWith("stream_")) h.onScreenShare?.(raw);
        else if (type === "error") h.onError?.(raw);
      },
      onState: (linkId, open) => visitSocketRef.current(linkId, open),
    });
  }, [stableHandlersRef]);

  const hubsRestored = useHubRestore({
    ready, stableHandlers, setHubs, setActiveHubIdState, loadHubData, offerReinstalledHubs, setHomeHubUrl,
    hubCount: hubs.length,
  });

  // === Hub data loading ===

  async function loadHubData() {
    if (loadingHub.current) return;
    loadingHub.current = true;
    const loading = getActiveHubId();
    const clearShown = () => {
      if (shownHubRef.current === loading || getActiveHubId() !== loading) return;
      setChannels([]);
      setUsers([]);
    };
    const slow = setTimeout(clearShown, SLOW_HUB_MS);
    // Self-heal the locally-cached hub name+icon (stored at add-time): a
    // rename or icon change done in hub admin — possibly on another device —
    // otherwise never reaches the sidebar, not even across reloads.
    // Fire-and-forget.
    {
      const hubId = getActiveHubId();
      if (hubId) {
        refreshHubInfo(hubId).then((info) => {
          if (info) {
            setHubs(listHubs());
            setActiveHubTimezone(info.timezone);
          } else {
            void offerReinstalledHubs();
          }
        }).catch(() => { /* cosmetic sync only */ });
      }
    }
    try {
      const sessionRefusal = getActiveHubId() ? getSession(getActiveHubId()!)?.refusal : undefined;
      if (sessionRefusal) {
        setRefusedHubs((prev) => new Map(prev).set(getActiveHubId()!, sessionRefusal));
        setChannels([]);
        setUsers([]);
        resetAlliances();
        // Not the conversations: they live on the home hubs and follow the
        // person to every hub, including one that refuses them (#912).
        void listConversations().then(setConversations).catch(() => {});
        setSelectedChannel(null);
        return;
      }
      if (loading && notSignedIn(loading)) {
        clearShown();
        setUnreachableHubId(loading);
        void listConversations().then(setConversations).catch(() => {});
        return;
      }
      const [ch, usr, me, convs, cmds, , dmBlocks] = await Promise.allSettled([
        listChannels(),
        fetchAllUsers(),
        getMe(),
        listConversations(),
        listAppCommands().catch(() => [] as Array<{ command: string; description: string; app_name: string }>),
        voice.loadRoster().catch(() => voice.setVoicePartByChannel({})),
        getDmBlocks().catch(() => null),
      ]);
      // Another hub was opened meanwhile: its turn comes in `finally`.
      if (getActiveHubId() !== loading) return;
      // A lobby-scoped session (lobby-survey.md Feature 1) 403s every
      // route outside the lobby allowlist — /channels is always in that
      // batch, so its rejection reason is the signal. Checked before
      // touching any other settled promise; the others 403 the same way and
      // there's nothing useful to salvage from them for a lobby hub.
      const hubIdForLobbyCheck = getActiveHubId();
      if (ch.status === "rejected" && isLobbyScopeConfined(ch.reason)) {
        if (hubIdForLobbyCheck) {
          setLobbyHubs((prev) => new Set([...prev, hubIdForLobbyCheck]));
        }
        // Drop whatever channel and user data is left over from a
        // previously active member hub — the lobby screen replaces the main
        // content area, but the persistent hub sidebar renders straight off
        // this state and would otherwise show a stale, unrelated hub's data.
        setChannels([]);
        setUsers([]);
        resetAlliances();
        if (convs.status === "fulfilled") setConversations(convs.value);
        setSelectedChannel(null);
        return;
      }
      // /me is the one route a pending-approval session may still reach, so a
      // 403 there (or on /channels, /users) that is not pending/lobby is the
      // hub refusing the session outright.
      const refusal = [me, ch, usr]
        .map((r) => (r.status === "rejected" && r.reason instanceof HubApiError ? classifyHubRefusal(r.reason.status, r.reason.message) : null))
        .find((x) => x !== null) ?? null;
      if (hubIdForLobbyCheck) {
        setRefusedHubs((prev) => {
          if (!refusal && !prev.has(hubIdForLobbyCheck)) return prev;
          const next = new Map(prev);
          if (refusal) next.set(hubIdForLobbyCheck, refusal);
          else next.delete(hubIdForLobbyCheck);
          return next;
        });
      }
      if (refusal) {
        setChannels([]);
        setUsers([]);
        resetAlliances();
        if (convs.status === "fulfilled") setConversations(convs.value);
        setSelectedChannel(null);
        return;
      }
      if (hubIdForLobbyCheck) {
        setLobbyHubs((prev) => {
          if (!prev.has(hubIdForLobbyCheck)) return prev;
          const next = new Set(prev);
          next.delete(hubIdForLobbyCheck);
          return next;
        });
      }
      if (ch.status === "rejected") {
        clearShown();
        const silent = !(ch.reason instanceof HubApiError) && shownHubRef.current !== loading;
        setUnreachableHubId(silent ? loading : null);
        if (silent) {
          if (convs.status === "fulfilled") setConversations(convs.value);
          return;
        }
      }
      void loadAlliances();
      if (ch.status === "fulfilled") {
        shownHubRef.current = loading;
        setUnreachableHubId(null);
        setChannels(ch.value);
        if (!selectedChannelRef.current) {
          const first = ch.value.find((c) => !c.is_category && c.channel_type !== "banner" && c.channel_type !== "spawner");
          if (first) {
            setSelectedChannel(first);
            // Opened, so read, like a channel that is clicked.
            const openedHub = getActiveHubId();
            if (openedHub) {
              clearUnread(openedHub, first.id);
              markChannelReadOn(openedHub, first.id).catch(() => {});
            }
            // Load the auto-selected channel's history + subscribe. Without
            // this the message pane stays empty after a hub switch (only
            // handleSelectChannel fetched messages, and switching bypasses it).
            subscribeChannel(first.id).catch(() => {});
            getMessages(first.id)
              .then((msgs) => {
                // Guard against a racing manual selection while we awaited.
                if (selectedChannelRef.current?.id === first.id) {
                  setMessages(msgs);
                  setStickToBottom(true);
                }
              })
              .catch(() => {});
          }
        }
      }
      if (usr.status === "fulfilled") {
        // The list can be read before the hub counts this socket, and the
        // event that corrects it may have come already.
        const own = me.status === "fulfilled" ? me.value.public_key : null;
        const visible = myPresenceRef.current.status !== "invisible";
        setUsers(visible ? usr.value.map((u) => u.public_key === own ? { ...u, online: true } : u) : usr.value);
      }
      if (me.status === "fulfilled") {
        const meVal = me.value;
        setMeInfo(meVal);
        // Self-identify as this hub knows us: the seat differs between hubs
        // (device key on a pre-certificate hub, master on a newer one), so an
        // account-wide key would find nobody in this hub's member list.
        if (meVal.public_key) setPublicKey(meVal.public_key);
        const hubId = getActiveHubId();
        if (meVal.approval_status === "pending" && hubId) {
          setPendingApprovalHubs((prev) => new Set([...prev, hubId]));
          return;
        }
        if (hubId) {
          setPendingApprovalHubs((prev) => {
            if (!prev.has(hubId)) return prev;
            const next = new Set(prev);
            next.delete(hubId);
            return next;
          });
        }
      }
      if (convs.status === "fulfilled") setConversations(convs.value);
      if (cmds.status === "fulfilled") setSlashCommands(cmds.value);
      // The hub is the source of truth for DM blocks; without this seed the
      // list silently reset to empty on every reload.
      if (dmBlocks.status === "fulfilled" && dmBlocks.value) setBlockedUsers(new Set(dmBlocks.value));
      const hubId = getActiveHubId();
      if (hubId) {
        getUnreadCounts().then((counts) => seedUnreadFromServer(hubId, countsToShow(counts, (c) => effectiveNotifyModeRef.current(hubId, c)))).catch(() => {});
      }
      if (typeof Notification !== "undefined" && Notification.permission === "default") {
        Notification.requestPermission().catch(() => {});
      }
      // Show the onboarding survey if this hub has an active one we haven't
      // answered (hubs with `survey.answered` say so; an older hub cannot, and
      // is asked once a session) and haven't dismissed this session.
      // GET /survey/current only returns a survey when one is enabled (no
      // `enabled` field on the public shape), so its presence is the signal.
      setActiveSurvey(null);
      getCurrentSurvey().then((s) => {
        setActiveSurvey(s && s.questions.length > 0 ? s : null);
        if (s && s.questions.length > 0 && s.answered !== true && !surveyDismissedRef.current.has(s.id)) {
          setSurveyToShow(s);
        }
      }).catch(() => {});
    } finally {
      clearTimeout(slow);
      loadingHub.current = false;
      if (getActiveHubId() && getActiveHubId() !== loading) void loadHubDataRef.current();
    }
  }

  // Lobby -> member transition in place (lobby-survey.md Feature 1):
  // /lobby/submit-pow already flipped the session's scope server-side on the
  // same token, so there's no re-auth here — just open the WS the hub had
  // been rejecting, drop the lobby screen, and pull the now-unlocked hub
  // data.
  async function handleLobbyPromoted(hubId: string) {
    setLobbyHubs((prev) => {
      if (!prev.has(hubId)) return prev;
      const next = new Set(prev);
      next.delete(hubId);
      return next;
    });
    connectHubWebSocket(hubId, stableHandlersRef.current);
    if (hubId === activeHubIdRef.current) {
      await loadHubData();
      void startIdentityLayer();
    }
    const hubName = hubsRef.current.find((h) => h.hub_id === hubId)?.hub_name ?? t("app.the_hub");
    showNotice(t("lobby.welcome", { hub: hubName }));
  }

  // === Hub management ===

  function markHubRead(hubId: string) {
    for (const channelId of Object.keys(unreadByChannel[hubId] ?? {})) {
      clearUnread(hubId, channelId);
      markChannelReadOn(hubId, channelId).catch(() => {});
    }
    unreadCounts.clearHubUnread(hubId);
  }
  // handleSwitchHub/handleRemoveHub now live in
  // useHubLifecycle; applyDeepLinkTarget stays here since it also drives
  // handleSelectChannel/handleScrollToMessage (from useChannelMessages).

  // Applies a parsed channel/message permalink target once its hub is the
  // active one: selects the channel and, for a message target, queues the
  // scroll-to-message once that channel's history has loaded.
  function openRecoverySettings() {
    settingsProfile.setSettingsTab("recovery");
    setShowSettings(true);
  }

  /** A hub's recovery requests waiting for its admins, in its admin page. */
  async function openRecoveryQueue(hubId: string) {
    if (getActiveHubId() !== hubId) await handleSwitchHub(hubId);
    await openHubAdmin();
    setHubAdminTab("requests");
  }

  /** The member is in the owning hub too, and may open the channel there:
   *  there they are themselves, not somebody's visitor. */
  async function openAtOwner(ch: Channel): Promise<boolean> {
    const owner = ch.allied?.hub_public_key;
    if (!owner || !getSession(owner)) return false;
    const theirs = await listChannelsOn(owner).catch(() => null);
    if (!theirs?.some((c) => c.id === ch.id)) return false;
    await applyDeepLinkTarget(owner, { kind: "channel", channelId: ch.id });
    return true;
  }

  async function visitRoom(ch: Channel): Promise<VisitLease | "here" | null> {
    if (await openAtOwner(ch)) return "here";
    const allied = ch.allied!;
    return openVisit(allied.alliance_id, ch.id, () => confirmVisit(
      { get: () => getScoped("wavvon.visitedHubs"), set: (raw) => setScoped("wavvon.visitedHubs", raw) },
      { publicKey: allied.hub_public_key, name: allied.hub_name },
      ch.name,
    ));
  }

  async function applyDeepLinkTarget(hubId: string, target: NonNullable<HubInputResult["target"]>) {
    if (getActiveHubId() !== hubId) {
      await handleSwitchHub(hubId);
    }
    let list = channelsRef.current;
    try {
      list = await listChannels();
    } catch { /* fall back to whatever is already loaded */ }
    const ch = list.find((c) => c.id === target.channelId)
      ?? (await loadAlliances())?.find((c) => c.id === target.channelId && c.allied?.hub_public_key !== hubId);
    if (!ch) {
      showHubError(t("hub.permalink.channel_not_found"));
      return;
    }
    await handleSelectChannel(ch);
    if (target.kind === "message") handleScrollToMessage(target.messageId);
  }

  function toggleSaveMessage(m: Message) {
    const e = savedEntryFor(m);
    if (e) saved.toggle(e);
  }

  function savedEntryFor(m: Message): SavedMessage | null {
    const hub = hubs.find((h) => h.hub_id === activeHubId);
    if (!hub) return null;
    return {
      hub_id: hub.hub_id,
      hub_url: hub.hub_url,
      hub_name: hub.hub_name,
      channel_id: m.channel_id,
      channel_name: allChannels.find((c) => c.id === m.channel_id)?.name,
      message_id: m.id,
      author: m.sender_name ?? undefined,
      excerpt: m.content,
      message_at: m.created_at,
      saved_at: Date.now(),
    };
  }

  function openSavedMessage(s: SavedMessage) {
    if (!hubs.some((h) => h.hub_id === s.hub_id)) {
      showHubError(t("saved.hub_gone", { hub: s.hub_name ?? s.hub_url }));
      return;
    }
    setView("channels");
    void applyDeepLinkTarget(s.hub_id, { kind: "message", channelId: s.channel_id, messageId: s.message_id });
  }
  openSavedRef.current = openSavedMessage;

  const activity = useActivity({
    hubs,
    supports: (hubId) => hubSupports(hubId, "notifications.inbox"),
    folderOf: (hubId) => folderOf(hubLayout, hubId)?.name,
    fetchNotifications: listNotificationsFor,
    markChannelRead: markChannelReadOn,
    onChannelsRead: (hubId, channelIds) => channelIds.forEach((c) => clearUnread(hubId, c)),
  });
  const away = useAwaySummary({
    hubs,
    supports: (hubId) => hubSupports(hubId, "notifications.inbox"),
    fetchNotifications: listNotificationsFor,
    storageKey: publicKey ? `wavvon:acct:${publicKey}:last_run` : null,
    describe: (s) => ({ title: t("activity.away.title"), body: t("activity.away.body", { ...s }) }),
    onOpenActivity: activity.openPanel,
  });
  // A room of an ally holds people who are no members of ours.
  const whisperName = (pk: string) => users.find((u) => u.public_key === pk)?.display_name
    || Object.values(voice.voicePartByChannel).flat().find((p) => p.public_key === pk)?.display_name
    || pk.slice(0, 8);
  // An ally's room is entered from a hub of ours: that one shows we are in voice.
  const voiceHub = hubs.find((h) => (voice.voiceVisitFrom ? h.hub_id === voice.voiceVisitFrom : h.hub_url === voice.voiceHubUrl)) ?? null;

  // addHub only points the session's active hub at the new one when there was
  // none, so for a second hub the React state said "new hub" while every
  // hub call kept answering from the old one (the new header over the old
  // hub's channels and messages). The selection reset is the same as a switch:
  // loadHubData only auto-selects a channel when nothing is selected.
  function activateJoinedHub(hubId: string) {
    setActiveHub(hubId);
    setActiveHubIdState(hubId);
    resetChannelSelectionState(true);
    goToChannelsView();
  }

  const {
    hubUrl, setHubUrl, hubInput,
    inviteCode, setInviteCode,
    hubPreview, setHubPreview,
    addingHub,
    addHubError, setAddHubError,
    showAddHub, setShowAddHub,
    admissionChallenge, setAdmissionChallenge,
    applicationPreview, setApplicationPreview,
    handleHubUrlInput,
    handlePreviewHub,
    handleAddHub,
  } = useAddHubFlow({
    publicKey, stableHandlers, hubsRef, setHubs, activateJoinedHub, loadHubData,
    applyDeepLinkTarget, t,
  });

  usePathInviteHandoff({
    publicKey, hubsRestored, handleHubUrlInput, setShowAddHub, loadHubData, showHubError, setHomeHubUrl,
  });

  // === Channel / messages ===
  // handleSelectChannel and the composer/edit/reaction handlers now live in
  // useChannelMessages.

  // Expands whatever ancestor categories are collapsed so a breadcrumb
  // category crumb (nested-channels-ux.md §1.4) becomes visible, then
  // scrolls the sidebar to it.
  function handleBreadcrumbCategoryClick(categoryId: string) {
    const hubId = activeHubId;
    if (!hubId) return;
    const ancestorsAbove = channelPath(allChannels, categoryId).slice(0, -1);
    if (ancestorsAbove.length > 0) {
      setCollapsedCategories((prev) => {
        const m = { ...(prev[hubId] ?? {}) };
        let changed = false;
        for (const anc of ancestorsAbove) {
          if (m[anc.id]) { delete m[anc.id]; changed = true; }
        }
        return changed ? { ...prev, [hubId]: m } : prev;
      });
    }
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        document.getElementById(`sidebar-node-${categoryId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    });
  }

  // Mover's side: right-click "Move to channel…" (events.md §7.1) and the
  // event staging panel (§7.5, eventId set) both funnel through here.
  function handleMoveMember(targetPubkey: string, targetChannelId: string, eventId?: string) {
    const ws = activeSession().ws;
    if (!ws) { showHubError("Not connected"); return; }
    ws.sendVoiceMove(targetPubkey, targetChannelId, eventId);
  }

  const {
    isAdmin, can, canManageRoles, canEditChannelPermissions, canMoveMembers, canCreateInvites,
    canSendMessages, canUseSoundboard, canScreenShare, canUseCamera, canManageSoundboard,
    canManageHubAlliances, myRoles, myMaxPriority,
  } = usePermissions(meInfo, voice.myVoicePerms, voice.voiceChannelId);
  const canKickVoice = can("voice.kick") && activeHubSupports("voice.kick");

  // First-run hub setup wizard (decisions.md 2026-07-25): shown once per hub
  // when an admin lands on an empty channel list. "Done" covers both
  // "picked a template" and "started blank" — never re-nag either way.
  const { showHubSetupWizard, setShowHubSetupWizard, closeHubSetupWizard } = useHubSetupWizardGate({
    storageGet: () => getScoped("wavvon.hubSetupWizardDone"),
    storageSet: (raw) => { try { setScoped("wavvon.hubSetupWizardDone", raw); } catch { /* storage unavailable */ } },
    activeHubId,
    isAdmin,
    channelCount: channels.length,
  });

  const channelCrud = useChannelCrud({
    setChannels, selectedChannel, setSelectedChannel, showHubError, handleSelectChannel,
    activeHubId, closeHubSetupWizard,
  });
  const {
    bannerEditChannel, setBannerEditChannel,
    handleSaveBannerUrl,
    createChannelCtx, setCreateChannelCtx,
    createChannelLoading,
    createChannelError, setCreateChannelError,
    channelSettingsCtx, setChannelSettingsCtx,
    channelSettingsSaving,
    channelSettingsDeleting,
    channelSettingsError, setChannelSettingsError,
    editDescChannel, setEditDescChannel,
    editDescValue, setEditDescValue,
    renameRoomCtx, setRenameRoomCtx,
    renameRoomName, setRenameRoomName,
    renameRoomSaving,
    renameRoomError, setRenameRoomError,
    handleCreateChannel,
    createChannelForWizard,
    handleSaveChannelSettings,
    handleDeleteChannel,
    handleSaveDescription,
    handleRenameRoom,
    handleHubSetupWizardComplete,
  } = channelCrud;

  const voiceMoveChannelOptions = useMemo(
    () => moveChannelOptions(channels).filter((c) => c.id !== voiceMoveUx.voiceMoveMenu?.currentChannelId),
    [channels, voiceMoveUx.voiceMoveMenu],
  );

  const userContextMenuActions: UserContextMenuActions = {
    listRoles,
    listUserRoles,
    assignRole: assignRoleToUser,
    removeRole: removeRoleFromUser,
    muteUser: (pubkey) => muteUser(pubkey),
    kickUser: (pubkey) => kickUser(pubkey).then(() => dropMember(pubkey)),
    banUser: (pubkey, seconds) => banUser(pubkey, seconds).then(() => dropMember(pubkey)),
    timeoutUser: (pubkey, seconds) => timeoutMember(pubkey, seconds, null),
    dm: (user) => {
      const hubUrl = visitorHubUrl(user, activeHubId) ?? hubs.find((h) => h.hub_id === activeHubId)?.hub_url;
      return handleStartConversation(user.public_key, hubUrl ? { hubUrl, displayName: user.display_name } : undefined);
    },
    homeHubReason: homeHubMissing(identityStatus) ? t("identity.needs_home_hub") : undefined,
    addFriend: (user) => {
      void sendFriendRequest(user.public_key, visitorHubUrl(user, activeHubId), user.display_name ?? undefined)
        .then(() => showNotice(t("toast.friend_request_sent", { name: user.display_name ?? user.public_key.slice(0, 8) })))
        .catch((e) => showHubError(identityErrorText(e)));
    },
    toggleBlock: toggleBlockUser,
    fetchMemberHistory,
    fetchPublicProfile,
    joinHub: (url) => hubCardActions.join(url.replace(/\/+$/, "")),
  };

  const knownDisplayNames = useMemo(
    () => new Set(users.map((u) => u.display_name).filter(Boolean) as string[]),
    [users],
  );

  // Every role of the open hub, for `@role` in the composer and the messages
  // (`mentions.roles`). Read again when the member's own roles change.
  const [hubRoles, setHubRoles] = useState<Awaited<ReturnType<typeof listRoles>>>([]);
  useEffect(() => {
    setHubRoles([]);
    if (!activeHubId || !activeHubSupports("mentions.roles")) return;
    let cancelled = false;
    listRoles().then((rs) => { if (!cancelled) setHubRoles(rs); }).catch(() => {});
    return () => { cancelled = true; };
  }, [activeHubId, myRoles]);
  const mentionRoles = useMemo<MentionRole[]>(
    () => hubRoles
      .filter((r) => r.id !== "builtin-everyone")
      .map((r) => ({ name: r.name, color: r.color, mentionable: !!r.mentionable, mine: myRoles.some((m) => m.id === r.id) })),
    [hubRoles, myRoles],
  );
  const canMentionEveryone = isAdmin || myRoles.some((r) => r.permissions?.includes("messages.mention_everyone"));

  const channelTree = useMemo<TreeNode[]>(
    () => buildChannelTree(channels),
    [channels],
  );
  const handleChannelDragEnd = useChannelDragEnd(channels, channelTree, maxChannelDepth, setChannels);

  useAppKeybinds({
    bindings: keybindings.bindings,
    hubs, channels: allChannels.filter(canOpenChannel), selectedChannel, messageInputRef, unreadByChannel, activeHubIdRef,
    switchHub: handleSwitchHub, handleSelectChannel,
    showKeyboardShortcuts, setShowKeyboardShortcuts,
    setShowSettings,
    showAddHub, setShowAddHub,
    showQuickInvite, setShowQuickInvite,
    showSearchBar, setShowSearchBar,
    searchOpen, setSearchOpen,
    paletteOpen, setPaletteOpen,
    inVoice: voice.isInOrJoiningVoice,
    toggleMute: voice.handleToggleMute,
    toggleDeafen: voice.handleToggleDeafen,
    joinVoice: (id) => void voice.handleVoiceJoin(id),
    leaveVoice: voice.handleVoiceLeave,
  });

  // === Render ===

  if (ready === "checking") {
    return <div style={{ padding: 32 }}>{t("app.loading")}</div>;
  }

  if (ready === "setup") {
    return <IdentitySetupScreen onComplete={handleIdentityComplete} />;
  }

  // With zero hubs joined, "channels" view has nothing to show — force the
  // rail into the DM/friends view so the shell chrome (footer identity,
  // friends button, +add-hub) stays meaningful instead of showing an empty
  // hub header.
  const hasNoHubs = hubs.length === 0;
  const sidebarView = hasNoHubs ? "dms" : view;

  const hubCardActions: HubCardActions = {
    isJoined: (url) => hubs.some((h) => h.hub_url.replace(/\/+$/, "") === url),
    open: (url) => {
      const hub = hubs.find((h) => h.hub_url.replace(/\/+$/, "") === url);
      if (hub) handleSwitchHub(hub.hub_id);
    },
    // The hub build has no Add-hub flow: the other hub serves its own client.
    join: (url) => {
      if (!MULTI_HUB) return void window.open(url, "_blank", "noopener");
      // What the user typed goes through the same reading as the Add-hub
      // field: a bare host gets its scheme, an invite link its code.
      setInviteCode("");
      handleHubUrlInput(url);
      setShowAddHub(true);
    },
  };

  return (
    <TakenKeysProvider value={keysInUse}>
    <HubCardContext.Provider value={hubCardActions}>
    <div className="main-layout">
      {reinstalledDialog}
      <IdentityBanners onOpenIdentitySettings={openRecoverySettings} onOpenRecoveryQueue={(hubId) => void openRecoveryQueue(hubId)} />
      <div
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        className="sr-only"
      >
        {assertiveAnnouncement}
      </div>
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {voice.voicePoliteAnnouncement}
      </div>
      <WhisperToasts log={whisper.inboundWhisperLog} nameOf={whisperName} />
      {away.notice && (
        <AwaySummaryNotice summary={away.notice} onOpenActivity={activity.openPanel} onDismiss={away.dismiss} />
      )}
      {activity.open && (
        <ActivityPanel
          items={[
            ...activity.items,
            ...whisperActivity(
              whisper.inboundWhisperLog,
              voiceHub && { hubId: voiceHub.hub_id, hubName: voiceHub.hub_name, hubIcon: voiceHub.hub_icon },
              whisperName,
            ),
          ]}
          failures={activity.failures}
          loading={activity.loading}
          onOpen={(item) => {
            if (!item.channelId || !item.messageId) return;
            activity.markOpened(item);
            activity.close();
            setView("channels");
            void applyDeepLinkTarget(item.hubId, { kind: "message", channelId: item.channelId, messageId: item.messageId });
          }}
          onMarkAllRead={activity.markAllRead}
          onRetry={activity.retry}
          onClose={activity.close}
          pinned={identityStatus?.approvals.length ? (
            <FriendApprovals approvals={identityStatus.approvals} nameOf={whisperName} />
          ) : undefined}
        />
      )}

      {hubErrorToast && (
        <div className="hub-error-toast" role="alert">{hubErrorText(hubErrorToast)}</div>
      )}

      {notice && <NoticeToast notice={notice} onDismiss={dismissNotice} />}

      {voiceMoveUx.voiceMoveToast && (
        <VoiceMoveToast
          channelName={voiceMoveUx.voiceMoveToast.channelName}
          canRejoin={voiceMoveUx.voiceMoveToast.sourceChannelId !== null}
          onRejoin={voiceMoveUx.handleRejoinPreviousVoiceChannel}
          onDismiss={voiceMoveUx.dismissVoiceMoveToast}
        />
      )}

      {voiceMoveUx.voiceMovePrompt && (
        <VoiceMovePromptModal
          channelName={voiceMoveUx.voiceMovePrompt.targetChannelName}
          onAccept={voiceMoveUx.handleAcceptVoiceMove}
          onDecline={voiceMoveUx.handleDeclineVoiceMove}
        />
      )}

      {voiceMoveUx.voiceMoveMenu && (
        <VoiceMoveMenu
          displayName={voiceMoveUx.voiceMoveMenu.displayName}
          position={voiceMoveUx.voiceMoveMenu.position}
          channels={voiceMoveChannelOptions}
          onMove={canMoveMembers ? (channelId) => { handleMoveMember(voiceMoveUx.voiceMoveMenu!.pubkey, channelId); voiceMoveUx.setVoiceMoveMenu(null); } : undefined}
          onKick={canKickVoice ? () => {
            const { pubkey, currentChannelId } = voiceMoveUx.voiceMoveMenu!;
            kickFromVoice(currentChannelId, pubkey).catch((e) => showHubError(e instanceof HubApiError && e.status === 409 ? t("voice.kick.not_in_room") : t("voice.kick.failed")));
          } : undefined}
          onClose={() => voiceMoveUx.setVoiceMoveMenu(null)}
        />
      )}

      {showKeyboardShortcuts && (
        <KeyboardShortcuts bindings={keybindings.bindings} onClose={() => setShowKeyboardShortcuts(false)} />
      )}
      {paletteOpen && (
        <ChannelPalette
          channels={allChannels.filter((c) => !c.is_category && canOpenChannel(c))}
          onClose={() => setPaletteOpen(false)}
          onSelect={(c) => { setPaletteOpen(false); void handleSelectChannel(c); }}
        />
      )}

      {showDiscover && DISCOVERY_URL && (
        <div style={{ position: "fixed", inset: 0, zIndex: 9000, background: "var(--bg)", overflow: "auto" }}>
          <DiscoverPage
            onClose={() => setShowDiscover(false)}
            onJoinHub={(hubUrl, inviteCode) => {
              setHubUrl(hubUrl);
              setInviteCode(inviteCode);
              setShowDiscover(false);
              setShowAddHub(true);
            }}
            fetchUrl={fetchWithTimeout}
            directoryUrl={DISCOVERY_URL}
          />
        </div>
      )}

      {showSaved && (
        <SavedMessagesModal
          items={saved.list}
          onJump={openSavedMessage}
          onRemove={saved.remove}
          onDismissReminder={saved.dismissReminder}
          onClose={() => setShowSaved(false)}
        />
      )}

      {showSearchBar && (
        <SearchBar
          onSearch={searchHub}
          onClose={() => setShowSearchBar(false)}
          onNavigate={(channelId, messageId) => {
            const ch = allChannels.find((c) => c.id === channelId);
            if (ch) void handleSelectChannel(ch).then(() => handleScrollToMessage(messageId));
            setShowSearchBar(false);
          }}
        />
      )}

      {showFriends && (
        <FriendsModal
          actions={{ listFriends, listPendingFriendRequests, sendFriendRequest, acceptFriendRequest, removeFriend }}
          onClose={() => setShowFriends(false)}
          onToast={(msg) => showNotice(msg)}
          onMessage={(pubkey, hubUrl, displayName) => {
            setShowFriends(false);
            void handleStartConversation(pubkey, hubUrl ? { hubUrl, displayName } : undefined);
          }}
        />
      )}

      {screenShare.shareDialogOpen && (
        <ScreenShareModal
          loadLimits={screenShare.loadStreamLimits}
          audienceChoice={activeHubSupports("screenshare.audience")}
          onStart={(opts) => void screenShare.handleShareChosen(opts)}
          onCancel={() => screenShare.setShareDialogOpen(false)}
        />
      )}

      {showHubStreams && (
        <HubStreamsPanel
          streams={hubStreams}
          subscribedIds={openedIds}
          currentChannelId={selectedChannel?.id ?? null}
          channels={allChannels}
          nameFor={(pk) => users.find((u) => u.public_key === pk)?.display_name
            || Object.values(voice.voicePartByChannel).flat().find((p) => p.public_key === pk)?.display_name
            || pk.slice(0, 8)}
          onWatch={(channelId, streamId) => void handleWatchStream(channelId, streamId)}
          onStopWatch={handleStopWatchStream}
          onClose={() => setShowHubStreams(false)}
        />
      )}

      {surveyToShow && (
        <SurveyModal
          survey={surveyToShow}
          onDone={() => { surveyDismissedRef.current.add(surveyToShow.id); setSurveyToShow(null); }}
          onSkip={() => { surveyDismissedRef.current.add(surveyToShow.id); setSurveyToShow(null); }}
        />
      )}

      <SettingsPageContainer
        webPush={webPush}
        keybindings={keybindings}
        settingsProfile={settingsProfile}
        notifyPrefs={notifyPrefs}
        hubs={hubs}
        hubsReady={hubsRestored || hubs.length > 0}
        publicKey={publicKey}
        blockedUsers={blockedUsers}
        knownNames={pubkeyToName}
        inVoice={voice.voiceChannelId !== null}
        onHubProfileSaved={handleHubProfileSaved}
        onUnblock={toggleBlockUser}
      />

      {userContextMenu && (
        <UserContextMenu
          user={userContextMenu.user}
          activeHubId={activeHubId}
          publicKey={publicKey}
          can={can}
          canManageRoles={canManageRoles}
          myMaxPriority={myMaxPriority}
          blockedUsers={blockedUsers}
          position={userContextMenu.position}
          actions={userContextMenuActions}
          onClose={() => setUserContextMenu(null)}
          onToast={showNotice}
          onError={showHubError}
          onRolesChanged={() => {
            fetchAllUsers().then(setUsers).catch(() => {});
          }}
        />
      )}

      <MobileShell
        showHubSidebar
        showChannelSidebar
        showContent
        onBack={() => {}}
        // No hub yet: the join screen is in the content panel. The hub build
        // has a single hub, so start on its channels rather than on a list
        // of one.
        initialPanel={!activeHubId ? "content" : MULTI_HUB ? "hub" : "channel"}
        hubKey={activeHubId}
        contentKey={sidebarView === "dms" ? selectedConversation?.id ?? null : selectedChannel?.id ?? null}
      >
      <HubTopBar
        hubs={hubs}
        activeHubId={activeHubId}
        view={sidebarView as "channels" | "dms"}
        multiHub={MULTI_HUB}
        layout={hubLayout}
        onLayoutChange={setHubLayout}
        unreadByHub={unreadByHub}
        noticeByHub={noticeByHub}
        mentionsByChannel={unreadCounts.mentionsByChannel}
        unreadDmCount={view === "dms" ? 0 : Object.keys(unreadDms).length}
        pingByHub={{ ...pingByHub, ...Object.fromEntries(hubs.filter((h) => notSignedIn(h.hub_id)).map((h) => [h.hub_id, null])) }}
        hubNotifyMode={hubNotifyMode}
        lobbyHubIds={lobbyHubs}
        voiceHubId={voiceHub?.hub_id ?? null}
        onSwitchToDms={() => { if (activeHubId) setView("dms"); }}
        onOpenActivity={() => (activity.open ? activity.close() : activity.openPanel())}
        activityOpen={activity.open}
        activityAttention={!!identityStatus?.approvals.some((a) => !a.over)}
        onBackToChannels={goToChannelsView}
        onSwitchHub={handleSwitchHub}
        onRemoveHub={(hubId: string) => removeHubConfirm.requestRemoveHub(hubId, hubs)}
        hubMuteUntil={notifyPrefs.muteDeadlines.hubs}
        onSetHubNotifyMode={(hubId, mode) => notifyPrefs.setHubMode(hubId, mode)}
        onMuteHubUntil={(hubId, until) => notifyPrefs.setHubMode(hubId, "silent", until)}
        onOpenSearch={() => setShowSearchBar(true)}
        onOpenSaved={() => setShowSaved(true)}
        savedDueCount={saved.dueCount}
        onAddHub={MULTI_HUB ? () => setShowAddHub(true) : undefined}
        onDiscover={DISCOVERY_URL ? () => setShowDiscover(true) : undefined}
        directoryUnavailable={MULTI_HUB && !DISCOVERY_URL}
        userMenu={userMenu}
      />

      <ChannelSidebarContainer
        hubConnected={hubConnected}
        voice={voice}
        video={video}
        whisper={whisper}
        voiceMoveUx={voiceMoveUx}
        notifyPrefs={notifyPrefs}
        hubLifecycle={hubLifecycle}
        onRequestRemoveHub={(hubId: string) => removeHubConfirm.requestRemoveHub(hubId, hubs)}
        unreadCounts={unreadCounts}
        dms={dms}
        alliances={alliances}
        screenShare={screenShare}
        channelCrud={channelCrud}
        channelMessages={channelMessages}
        hubAdmin={hubAdminState}
        view={sidebarView as "channels" | "dms"}
        channels={channels}
        channelTree={channelTree}
        users={users}
        publicKey={publicKey}
        isAdmin={isAdmin}
        canCreateInvites={canCreateInvites}
        canOpenHubAdmin={canOpenHubAdmin(can)}
        canOpenHubAdminInvites={can("invites.manage")}
        canEditChannelPermissions={canEditChannelPermissions}
        canManageRoles={canManageRoles}
        canMoveMembers={canMoveMembers || canKickVoice}
        canUseSoundboard={canUseSoundboard}
        canScreenShare={canScreenShare}
        canUseCamera={canUseCamera}
        silencedChannelIds={silencedChannelIds}
        soundboardChipsByChannel={soundboardChipsByChannel}
        whisperReplyBind={whisperReplyBind}
        onSetWhisperReplyBind={setWhisperReplyBind}
        onOpenQuickInvite={() => setShowQuickInvite(true)}
        onOpenSetupTemplates={() => setShowHubSetupWizard(true)}
        onChannelContextMenu={(e, channel) => { e.preventDefault(); setChannelCtxMenu({ channel, x: e.clientX, y: e.clientY }); }}
        onMarkHubRead={markHubRead}
        onOpenFriends={() => setShowFriends(true)}
        onOpenVoiceSettings={() => { settingsProfile.setSettingsTab("voice"); setShowSettings(true); }}
        onChooseHomeHub={homeHubMissing(identityStatus) ? () => { settingsProfile.setSettingsTab("recovery"); setShowSettings(true); } : undefined}
        onDragEnd={handleChannelDragEnd}
        onSetChannelShown={activeHubSupports("channels.browse") ? handleSetChannelShown : undefined}
        onChangeSurveyAnswers={activeSurvey ? () => setSurveyToShow(activeSurvey) : undefined}
      />

      {activeOpenApp && (
        <GameModal
          miniAppUrl={activeOpenApp.event.mini_app_url}
          sessionToken={activeOpenApp.event.session_token}
          channelId={activeOpenApp.event.channel_id}
          appId={activeOpenApp.event.app_id}
          hubUrl={activeOpenApp.hubUrl}
          title={activeApps.get(appSessionKey(activeOpenApp.event.app_id, activeOpenApp.event.channel_id))?.title ?? t("app.default_title")}
          requiresCamera={activeOpenApp.event.requires_camera}
          voice={{
            state: {
              inVoice: voice.voiceChannelId === activeOpenApp.event.channel_id,
              zones: voice.roomZone ? [{ zone_id: voice.roomZone.zoneId, coordinate_system: "2d" }] : [],
            },
            refusals: voice.roomMover ? voice.positionRefusals : undefined,
            onSetPosition: (zoneId, position) => voice.moveInRoomForApp(
              activeApps.get(appSessionKey(activeOpenApp.event.app_id, activeOpenApp.event.channel_id))?.title ?? t("app.default_title"),
              zoneId,
              position,
            ),
          }}
          onClose={() => setActiveOpenApp(null)}
        />
      )}

      {hasNoHubs ? (
        <main className="content" style={{ overflow: "auto" }}>
          <WelcomeScreenContainer
            wsHandlers={stableHandlers}
            onHubAdded={(hub, target) => {
              setHubs(listHubs());
              setActiveHubIdState(hub.hub_id);
              // Same post-join publish as the Add-hub modal paths — without
              // it a first-run user has no DH key on their first hub until
              // the next reload, so DMs to them fall back to plaintext and
              // their encrypted sends can't be decrypted by the peer.
              void startIdentityLayer();
              void loadHubData().then(() => {
                if (target) return applyDeepLinkTarget(hub.hub_id, target);
              });
            }}
            initialHubUrl={homeHubUrl}
            joinNow={justOnboardedRef.current}
            onBrowse={DISCOVERY_URL ? () => setShowDiscover(true) : undefined}
            directoryUnavailable={MULTI_HUB && !DISCOVERY_URL}
            suggestions={DISCOVERY_URL ? (
              <HubSuggestions
                directoryUrl={DISCOVERY_URL}
                fetchUrl={fetchWithTimeout}
                interests={hubInterestsOrDefault(i18n.language)}
                onJoinHub={(url, code) => { setHubUrl(url); setInviteCode(code); setShowAddHub(true); }}
                onSeeAll={() => setShowDiscover(true)}
              />
            ) : undefined}
          />
        </main>
      ) : activeHubId && refusedHubs.has(activeHubId) ? (
        <main className="content" style={{ overflow: "auto" }}>
          <HubRefusedPanel
            key={activeHubId}
            hubName={hubs.find((h) => h.hub_id === activeHubId)?.hub_name ?? ""}
            refusal={refusedHubs.get(activeHubId)!}
            onRedeemInvite={async (code) => {
              await rejoinHub(activeHubId, code, stableHandlersRef.current);
              await loadHubData();
            }}
            onRemoveHub={() => removeHubConfirm.requestRemoveHub(activeHubId, hubs)}
          />
        </main>
      ) : activeHubId && unreachableHubId === activeHubId && view !== "dms" ? (
        <main className="content" style={{ overflow: "auto" }}>
          <HubUnreachablePanel
            key={activeHubId}
            hubName={hubs.find((h) => h.hub_id === activeHubId)?.hub_name ?? ""}
            onRetry={async () => {
              if (!getSession(activeHubId)?.token) await reauthorizeHub(activeHubId, stableHandlersRef.current).catch(() => {});
              else reconnectHubWebSocket(activeHubId);
              await loadHubData();
            }}
            onRemoveHub={() => removeHubConfirm.requestRemoveHub(activeHubId, hubs)}
          />
        </main>
      ) : activeHubId && lobbyHubs.has(activeHubId) && publicKey ? (
        <main className="content" style={{ overflow: "auto" }}>
          <Lobby
            key={activeHubId}
            hubId={activeHubId}
            hubName={hubs.find((h) => h.hub_id === activeHubId)?.hub_name ?? ""}
            pubkeyHex={publicKey}
            actions={{
              getStatus: getLobbyStatus,
              getWelcome: getLobbyWelcome,
              submitProof: submitLobbyPow,
            }}
            onPromoted={() => void handleLobbyPromoted(activeHubId)}
          />
        </main>
      ) : activeHubId && pendingApprovalHubs.has(activeHubId) ? (
        <main className="content" style={{ display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 12 }}>
          <div className="pending-approval-icon"><ClockIcon size={32} /></div>
          <h2 style={{ margin: 0 }}>{t("app.approval.title")}</h2>
          <p className="muted" style={{ margin: 0, textAlign: "center", maxWidth: 320 }}>
            {t("app.approval.body")}
          </p>
          {activeHubSupports("admission.application") && (
            <ApplicationPanel key={activeHubId} actions={applicationActions} refreshToken={meInfo} />
          )}
          <button className="btn-secondary" onClick={() => loadHubData()}>{t("app.approval.check_again")}</button>
        </main>
      ) : <>
        {(() => {
          if (!selectedChannel) return null;
          const cards = Array.from(activeApps.values()).filter(
            (ev) => ev.channel_id === selectedChannel.id,
          );
          if (cards.length === 0) return null;
          return (
            <div className="app-launch-cards">
              {cards.map((ev) => (
                <AppLaunchCard
                  key={ev.app_id}
                  event={ev}
                  onJoin={sendAppJoin}
                />
              ))}
            </div>
          );
        })()}
        <ContentArea
          messageUnavailable={homeHubMissing(identityStatus) ? t("identity.needs_home_hub") : undefined}
          onShowChannel={activeHubSupports("channels.browse")
            ? (ch) => void handleSetChannelShown([ch.id], true).catch((e) => showNotice(String(e)))
            : undefined}
          cameras={cameras}
          soundboardChipsByChannel={soundboardChipsByChannel}
          savedActions={{
            isSaved: (messageId) => !!activeHubId && saved.isSaved(activeHubId, messageId),
            toggleSaved: toggleSaveMessage,
            remind: (m, at) => { const e = savedEntryFor(m); if (e) saved.remind(e, at); },
          }}
          channelMessages={channelMessages}
          dms={dms}
          alliances={alliances}
          hubLifecycle={hubLifecycle}
          hubConnection={hubConnection}
          voice={voice}
          screenShare={screenShare}
          notifyPrefs={notifyPrefs}
          channelCrud={channelCrud}
          typing={typingIndicators}
          view={view as "channels" | "dms"}
          channels={allChannels}
          video={video}
          onBreadcrumbCategoryClick={handleBreadcrumbCategoryClick}
          onOpenImage={(src, alt) => setLightbox({ src, alt })}
          users={users}
          publicKey={publicKey}
          blockedUsers={blockedUsers}
          knownDisplayNames={knownDisplayNames}
          mentionRoles={mentionRoles}
          canMentionEveryone={canMentionEveryone}
          myDisplayName={meInfo?.display_name ?? null}
          isAdmin={isAdmin}
          myRoles={myRoles}
          memberSidebarHidden={memberSidebarHidden}
          onSetMemberSidebarHidden={setMemberSidebarHidden}
          selfInvisible={myPresence.status === "invisible"}
          onSetUserContextMenu={(menu) => {
            if (!menu) { setUserContextMenu(null); return; }
            setUserContextMenu({ user: menu.user, position: { x: menu.x, y: menu.y } });
          }}
          onToast={showHubError}
          onNotice={showNotice}
          slashCommands={slashCommands}
          canMoveMembers={canMoveMembers}
          onMoveMember={handleMoveMember}
        /></>}
      </MobileShell>

      <AppModals
        lightbox={lightbox}
        onCloseLightbox={() => setLightbox(null)}
        removeHub={removeHubConfirm}
        encryptionWarning={dms.encryptionWarning}
        onOpenHomeHubSettings={() => {
          removeHubConfirm.cancel();
          settingsProfile.setSettingsTab("recovery");
          setShowSettings(true);
        }}
        activeHubId={activeHubId}
        addHubError={addHubError}
        addingHub={addingHub}
        canEditChannelPermissions={canEditChannelPermissions}
        canManageRoles={canManageRoles}
        canDo={can}
        canManageSoundboard={canManageSoundboard}
        canManageHubAlliances={canManageHubAlliances}
        canSendMessages={canSendMessages}
        channelBansTabActions={channelBansTabActions}
        channelCtxMenu={channelCtxMenu}
        channelPermissionsTabActions={channelPermissionsTabActions}
        channelSettingsCtx={channelSettingsCtx}
        channelSettingsDeleting={channelSettingsDeleting}
        channelSettingsError={channelSettingsError}
        channelSettingsSaving={channelSettingsSaving}
        channelTalkPowerTabActions={channelTalkPowerTabActions}
        channels={channels}
        closeHubSetupWizard={closeHubSetupWizard}
        bannerEditChannel={bannerEditChannel}
        setBannerEditChannel={setBannerEditChannel}
        handleSaveBannerUrl={handleSaveBannerUrl}
        createChannelCtx={createChannelCtx}
        createChannelError={createChannelError}
        createChannelForWizard={createChannelForWizard}
        createChannelLoading={createChannelLoading}
        editDescChannel={editDescChannel}
        editDescValue={editDescValue}
        effectiveNotifyMode={effectiveNotifyMode}
        eventComposerChannelId={eventComposerChannelId}
        handleAddHub={handleAddHub}
        handleCreateChannel={handleCreateChannel}
        handleDeleteChannel={handleDeleteChannel}
        handleHubSetupWizardComplete={handleHubSetupWizardComplete}
        handleHubUrlInput={handleHubUrlInput}
        handleRenameRoom={handleRenameRoom}
        handleSaveChannelSettings={handleSaveChannelSettings}
        handleSaveDescription={handleSaveDescription}
        handleSaveFirstRunName={handleSaveFirstRunName}
        hubAdminState={hubAdminState}
        hubPreview={hubPreview}
        hubInput={hubInput}
        hubs={hubs}
        inviteCode={inviteCode}
        isAdmin={isAdmin}
        myMaxPriority={myMaxPriority}
        pollComposerChannelId={pollComposerChannelId}
        publicKey={publicKey}
        renameRoomCtx={renameRoomCtx}
        renameRoomError={renameRoomError}
        renameRoomName={renameRoomName}
        renameRoomSaving={renameRoomSaving}
        setAddHubError={setAddHubError}
        setChannelCtxMenu={setChannelCtxMenu}
        setChannelMode={notifyPrefs.setChannelMode}
        muteUntil={notifyPrefs.muteUntil}
        setChannelSettingsCtx={setChannelSettingsCtx}
        setChannelSettingsError={setChannelSettingsError}
        setCreateChannelCtx={setCreateChannelCtx}
        setCreateChannelError={setCreateChannelError}
        setEditDescChannel={setEditDescChannel}
        setEditDescValue={setEditDescValue}
        setEventComposerChannelId={setEventComposerChannelId}
        setHubPreview={setHubPreview}
        setInviteCode={setInviteCode}
        setPollComposerChannelId={setPollComposerChannelId}
        setRenameRoomCtx={setRenameRoomCtx}
        setRenameRoomError={setRenameRoomError}
        setRenameRoomName={setRenameRoomName}
        setShowAddHub={setShowAddHub}
        setShowDiscover={setShowDiscover}
        setShowDisplayNamePrompt={setShowDisplayNamePrompt}
        setShowHubAdmin={setShowHubAdmin}
        setShowQuickInvite={setShowQuickInvite}
        showAddHub={showAddHub}
        showDisplayNamePrompt={showDisplayNamePrompt}
        showHubAdmin={showHubAdmin}
        showHubError={showHubError}
        showHubSetupWizard={showHubSetupWizard}
        showQuickInvite={showQuickInvite}
        users={users}
      />
      {/* After AppModals, so it stacks above the Add hub modal it came from. */}
      {admissionChallenge && (
        <AdmissionChallenge
          fetchPrompt={() => fetchAdmissionChallenge(admissionChallenge.hubUrl, admissionChallenge.pubkey)}
          submit={(id, answer) => submitAdmissionChallenge(admissionChallenge.hubUrl, id, admissionChallenge.pubkey, answer)}
          onPassed={(token) => {
            setAdmissionChallenge(null);
            void handleAddHub(token);
          }}
          onCancel={() => setAdmissionChallenge(null)}
        />
      )}
      {applicationPreview && (
        <ApplicationPreview
          hubName={applicationPreview.hubName}
          form={applicationPreview.form}
          onJoin={() => {
            setApplicationPreview(null);
            void handleAddHub(undefined, true);
          }}
          onCancel={() => setApplicationPreview(null)}
        />
      )}
    </div>
    </HubCardContext.Provider>
    </TakenKeysProvider>
  );
}
