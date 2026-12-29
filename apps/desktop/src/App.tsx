// App.tsx — Root component
//
// React concepts for Blazor devs:
// - useState(initial) returns [value, setter] — private field + setter
// - useEffect(fn, [deps]) runs fn when deps change — like OnParametersSet
// - useRef(initial) persists a value across renders — like a field that doesn't trigger re-render
// - Event handlers use camelCase: onClick, onChange, onSubmit

import type { SettingsTab } from "./components/SettingsPage";
import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { DISCOVERY_URL } from "./constants";
import { invoke } from "@tauri-apps/api/core";
import type { LobbyWelcomeInfo } from "@wavvon/ui";
import type {
  Channel,
  Attachment,
  NotifyMode,
  User,
  Hub,
  MeInfo,
  Conversation,
  LobbyStatus,
  Message,
} from "./types";
import { SavedMessagesModal, hubErrorText, confirmVisit, CHANNEL_ACCESS_CHANGED, CHANNEL_MEMBERS_CHANGED, CHANNEL_RESYNC, FORUM_CHANGED, notifyReminder, type SavedMessage, HubCardContext, type HubCardActions } from "@wavvon/ui";
import { mayCloseSettings, TakenKeysProvider, useKeysInUse } from "@wavvon/ui";
import { useAskBeforeQuit } from "./hooks/useAskBeforeQuit";
import { useKeybindings, formatBinding, KEYBINDS_SETTING, type KeybindStorage } from "@wavvon/ui";
import { useSavedList } from "./hooks/useSavedList";
import { PendingApplication } from "./components/PendingApplication";
import { AppLaunchCard, DiscoverPage, Lobby, type CreateEventPayload, type HubEvent, type Poll, ClockIcon, HubRefusedPanel, HubUnreachablePanel, SettingsModal } from "@wavvon/ui";
import { useConfirm, useNoticeToast, useNameOf, useVoiceKickedUx, NoticeToast, VoiceMoveMenu, VoiceMoveToast, VoiceMovePromptModal, SearchBar, homeHubMissing, identityNeedsAttention, moveChannelOptions } from "@wavvon/ui";
import { visitorHubUrl, useVoiceMoveUx, usePresenceStatus, useHubSetupWizardGate, useSoundboardChips } from "@wavvon/ui";
import { WhisperToasts, ActivityPanel, useActivity, useAwaySummary, AwaySummaryNotice, folderOf, whisperActivity, type HubNotification, type MentionRole, type RoleInfo } from "@wavvon/ui";
import type { GlobalSearchResult } from "@wavvon/ui";
import { useWhisperReply } from "./hooks/useWhisperReply";
import { useCollapsedCategories } from "./hooks/useCollapsedCategories";
import { useIdentityStatus } from "./hooks/useIdentityStatus";
import { IdentityBanners } from "./components/identity/IdentityBanners";
import { FriendApprovals } from "./components/identity/FriendApprovals";
import { startIdentityLayer } from "./identity/status";
import { useSyncedFlag } from "./hooks/useSyncedFlag";
import { useHubTrustSync } from "./hooks/useHubTrust";
import { useStatusColoursSync } from "./hooks/useStatusColours";
import { useSyncedLocal, MENTION_PING_KEY } from "./hooks/useSyncedLocal";
import { resolveLanguage, setLanguage } from "@wavvon/i18n";
import { useBlockedUsers } from "./hooks/useBlockedUsers";
import { useActiveApps } from "./hooks/useActiveApps";
import { useMiniAppVoiceBridge } from "./hooks/useMiniAppVoiceBridge";
import { useDeepLink } from "./hooks/useDeepLink";
import { useMeProfile } from "./hooks/useMeProfile";
import { useChannelDragEnd } from "./hooks/useChannelDragEnd";
import { useAppKeybinds } from "./hooks/useAppKeybinds";
import { useSuppressNativeContextMenu } from "./hooks/useSuppressNativeContextMenu";
import { useVoice } from "./hooks/useVoice";
import { useSoundboard } from "./hooks/useSoundboard";
import { useVideo } from "./hooks/useVideo";
import { useWhisper } from "./hooks/useWhisper";
import { useAddHubFlow } from "./hooks/useAddHubFlow";
import { useChannelCrud } from "./hooks/useChannelCrud";
import {
  formatPubkey,
  buildChannelTree,
} from "@wavvon/core";
import { appSessionKey, canOpenChannel, channelPath, classifyHubRefusal, parseHubInput, pollOptionsOf, type HubRefusal } from "@wavvon/core";
import { useNotificationPrefs } from "./hooks/useNotificationPrefs";
import { useUnreadCounts, useBatchedAnnouncement, withShown } from "@wavvon/ui";
import { unreadPersistence } from "./unreadPersistence";
import { useTypingIndicators } from "./hooks/useTypingIndicators";
import { useHubConnections } from "./hooks/useHubConnections";
import { useHubLifecycle } from "./hooks/useHubLifecycle";
import { useHubAdmin } from "./hooks/useHubAdmin";
import { useFriends } from "./hooks/useFriends";
import { useSettingsProfile } from "./hooks/useSettingsProfile";
import { useActiveHubTheme } from "./hooks/useActiveHubTheme";
import { useHubCapabilities } from "./hooks/useHubCapabilities";
import { useActiveHubLanguages } from "./hooks/useActiveHubLanguages";
import { useDms } from "./hooks/useDms";
import { useChannelMessages } from "./hooks/useChannelMessages";
import { useAlliances } from "./hooks/useAlliances";
import { openVisit, type VisitLease } from "./utils/allianceVisit";
import { PINS_CHANGED } from "./utils/pinsChanged";
import { useWsHandlers } from "./hooks/useWsHandlers";
import { useUpdateBanner } from "./hooks/useUpdateBanner";
import { useFirstNotify } from "./hooks/useFirstNotify";
import { useRemoveHubConfirm } from "./hooks/useRemoveHubConfirm";
import { useSelfState } from "./hooks/useSelfState";
import { useAwayHubs, type AutoConnectResult, type ReinstalledHub } from "./hooks/useAwayHubs";
import { useSharedHubList, type AwayHub } from "./hooks/useSharedHubList";
import { useSlashCommands } from "./hooks/useSlashCommands";
import { SettingsPageContainer } from "./components/SettingsPageContainer";
import { HubAdminContainer } from "./components/HubAdminContainer";
import { AppModals } from "./components/AppModals";
import { countsToShow, HubTopBar } from "@wavvon/ui";
import { useSyncedHubLayout } from "./hooks/useSyncedHubLayout";
import { useUserMenu } from "./hooks/useUserMenu";
import { ChannelSidebarContainer } from "./components/ChannelSidebarContainer";
import { ContentAreaContainer } from "./components/ContentAreaContainer";
import { fetchWithTimeout } from "./utils/fetchWithTimeout";
import { conversationsOrNone } from "./utils/conversationsOrNone";
import { WelcomeScreen, HubSuggestions, hubInterestsOrDefault, APPEARANCE_KEY, LANGUAGE_CHOICE_KEY } from "@wavvon/ui";
import { UpdateBanner } from "./components/UpdateBanner";
import { setSwitchGuard } from "./accounts/store";
import { DisplayNamePrompt } from "@wavvon/ui";
import { useApplySavedCrest } from "./utils/crestActions";
import { readInfo } from "./utils/publicHub";

/** Where first-run onboarding left off: a suggested hub to join, or the directory. */
export interface OnboardingExit {
  join?: { hubUrl: string; inviteCode: string };
  openDirectory?: boolean;
}

// Device-wide like the push-to-talk key: kept locally and in the prefs blob's
// settings map under the key web syncs it by (apps/web syncedSettings.ts).
const KEYBIND_STORAGE: KeybindStorage = {
  read: () => localStorage.getItem(KEYBINDS_SETTING),
  write: (raw) => {
    localStorage.setItem(KEYBINDS_SETTING, raw);
    invoke("synced_setting_set", { key: KEYBINDS_SETTING, value: raw })
      .catch(() => { /* kept locally; the next change tries again */ });
  },
  pull: async () => {
    const raw = await invoke<string | null>("synced_setting_get", { key: KEYBINDS_SETTING });
    if (raw !== null) localStorage.setItem(KEYBINDS_SETTING, raw);
    return raw;
  },
};

function App({ accountId, onboardingExit }: { accountId: string | null; onboardingExit?: OnboardingExit }) {
  const { t, i18n } = useTranslation();
  useAskBeforeQuit(t);
  const { confirm: confirmReinstalled, dialog: reinstalledDialog } = useConfirm();
  const [showQuickInvite, setShowQuickInvite] = useState(false);
  // Bumped by the pending screen's "check again", so the join application
  // panel reads its status again too.
  const [approvalChecks, setApprovalChecks] = useState(0);
  const [pendingSurveyHubId, setPendingSurveyHubId] = useState<string | null>(null);
  // Hubs whose answer to /me was a refusal (banned, invite required, ...),
  // shown as such rather than as an empty hub.
  const [refusedHubs, setRefusedHubs] = useState<Map<string, HubRefusal>>(new Map());
  const unreadCounts = useUnreadCounts(unreadPersistence);
  const {
    unreadByChannel,
    unreadByHub,
    noticeByHub,
    unreadDms,
    setUnreadDms,
    bumpUnread,
    clearUnread: clearUnreadOn,
    clearHubUnread,
    seedUnreadFromServer,
  } = unreadCounts;

  const notifyPrefs = useNotificationPrefs();
  const saved = useSavedList(accountId, (due) => {
    for (const s of due) {
      showNotice(t("remind.toast", { excerpt: s.deleted ? t("saved.deleted") : s.excerpt.slice(0, 80) }));
      notifyReminder(s, t("remind.notification_title", { where: s.channel_name ? `#${s.channel_name}` : s.hub_name ?? "" }), (x) => openSavedRef.current(x));
    }
  });
  const openSavedRef = useRef<(s: SavedMessage) => void>(() => {});
  const [showSaved, setShowSaved] = useState(false);
  const {
    hubNotifyMode,
    channelNotifyMode,
    setHubMode,
    setChannelMode,
  } = notifyPrefs;


  // Own presence — global across hubs, not per-hub. The device is the
  // source of truth: the picker broadcasts to every session and each hub
  // gets it re-applied on (re)connect. Distinct from hub mute (notify modes).
  // Four states + "clear after" TTL, and a custom status line (the 2026-11
  // layout decision brought it back from the 2026-07-12 removal).
  const { myPresence, myPresenceRef, handleSetStatus, handleSetCustomStatus } = usePresenceStatus({
    loadRaw: () => localStorage.getItem("wavvon.presence"),
    persist: (p) => { localStorage.setItem("wavvon.presence", JSON.stringify(p)); },
    broadcast: (s, custom) => {
      invoke("send_all_hubs_ws_raw", {
        payload: JSON.stringify({ type: "set_status", status: s, custom }),
      }).catch(() => { /* no hub connected */ });
    },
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


  const hubConnections = useHubConnections();
  const {
    hubConnected,
    setHubConnected,
    scheduleReconnect,
    clearReconnectTimer,
    setReconnecting,
    resetAttempts,
    onHubReconnected,
    onHubRemoved: onHubRemovedReconnect,
    cancelAllReconnectTimers,
  } = hubConnections;

  function effectiveNotifyMode(hubId: string, channelId: string): NotifyMode {
    let id: string | null = channelId;
    while (id !== null) {
      const mode = channelNotifyMode[hubId]?.[id];
      if (mode !== undefined) return mode;
      const ch = allChannels.find((c) => c.id === id);
      id = ch?.parent_id ?? null;
    }
    return hubNotifyMode[hubId] ?? "all";
  }

  const notifyModeRef = useRef(effectiveNotifyMode);
  notifyModeRef.current = effectiveNotifyMode;

  /** Deadline of the timed mute deciding this channel's mode, if any: the
   *  level effectiveNotifyMode stopped at. */
  function muteUntil(hubId: string, channelId: string): number | undefined {
    const { muteDeadlines } = notifyPrefs;
    let id: string | null = channelId;
    while (id !== null) {
      const mode = channelNotifyMode[hubId]?.[id];
      if (mode !== undefined) return mode === "silent" ? muteDeadlines.channels[hubId]?.[id] : undefined;
      const ch = allChannels.find((c) => c.id === id);
      id = ch?.parent_id ?? null;
    }
    return hubNotifyMode[hubId] === "silent" ? muteDeadlines.hubs[hubId] : undefined;
  }

  const { collapsedCategories, toggleCategoryCollapsed, expandCategories } = useCollapsedCategories();

  // A breadcrumb crumb unfolds the categories above it and scrolls the
  // sidebar to it; two frames so the unfolded rows exist before scrolling.
  function handleBreadcrumbCategoryClick(categoryId: string) {
    if (!activeHubId) return;
    expandCategories(activeHubId, channelPath(allChannels, categoryId).slice(0, -1).map((c) => c.id));
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        document.getElementById(`sidebar-node-${categoryId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    });
  }
  const { blockedUsers, toggleBlockUser } = useBlockedUsers();
  const { notice, showNotice, dismissNotice } = useNoticeToast();

  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const hubLifecycle = useHubLifecycle({
    setError,
    clearReconnectTimer,
    resetAttempts,
    setReconnecting,
    scheduleReconnect,
    clearHubUnread,
    onHubRemovedReconnect,
  });
  const {
    hubs, setHubs, hubsRef,
    activeHubId, setActiveHubId, activeHubIdRef,
    setActiveHubTimezone,
    hubScope, setHubScope, lobbyHubIds,
    pingByHub,
    handleSwitchHub: switchHub,
    handleRemoveHub,
    hubSwitches,
  } = hubLifecycle;
  useApplySavedCrest(hubs, publicKey);

  // `hubs` holds the connected ones only.
  const awayHubs = useAwayHubs(hubs, (hubId, result) => {
    setHubs(result.hubs);
    void offerReinstalled(result.reinstalled);
    if (!result.hubs.some((h) => h.hub_id === hubId)) return;
    if (activeHubIdRef.current && awayHubs.opened?.hub_id !== hubId) return;
    void handleSwitchHub(hubId);
  });
  /** Whatever leads to a hub closes the panel of one that is away: once
   *  there, or the channel left under it would show, and count as read. */
  async function handleSwitchHub(hubId: string) {
    const from = awayHubs.opened?.hub_id;
    await switchHub(hubId);
    if (from) awayHubs.close(from);
  }
  const listedHubs = useMemo<Hub[]>(
    () => [...hubs, ...awayHubs.away.map((u) => ({ hub_id: u.hub_id, hub_name: u.hub_name, hub_url: u.hub_url, hub_icon: null, is_active: false }))],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hubs, awayHubs.away.map((u) => u.hub_id).join()],
  );

  // Every hub's counts come from that hub, not only the open one's, so each
  // tab shows its mentions after a restart. A failure is tried again on the
  // next change to the list.
  const seededHubs = useRef(new Set<string>());
  useEffect(() => {
    for (const h of hubs) {
      if (seededHubs.current.has(h.hub_id)) continue;
      seededHubs.current.add(h.hub_id);
      invoke<{ channel_id: string; unread_count: number; mention_count?: number; shown?: boolean }[]>("get_unread_counts", { hubUrl: h.hub_url })
        .then((counts) => seedUnreadFromServer(h.hub_id, countsToShow(counts, (c) => notifyModeRef.current(h.hub_id, c))))
        .catch(() => seededHubs.current.delete(h.hub_id));
    }
  }, [hubs, seedUnreadFromServer]);

  const {
    showHubAdmin,
    setShowHubAdmin,
    hubAdminTab,
    setHubAdminTab,
    myRoles,
    setMyRoles,
    myApprovalStatus,
    setMyApprovalStatus,
    adminHubName,
    setAdminHubName,
    adminHubDescription,
    setAdminHubDescription,
    adminHubIcon,
    setAdminHubIcon,
    adminMembers,
    adminBans,
    adminInvites,
    requireApproval,
    setRequireApproval,
    minSecurityLevel,
    setMinSecurityLevel,
    maxChannelDepth,
    setMaxChannelDepth,
    maxAttachmentBytes,
    setMaxAttachmentBytes,
    hubTimezone,
    setHubTimezone,
    birthdaysEnabled,
    setBirthdaysEnabled,
    nameColorMode,
    setNameColorMode,
    afkChannelId,
    setAfkChannelId,
    afkTimeoutSecs,
    setAfkTimeoutSecs,
    pendingMembers,
    hubListed,
    onHubListedChange,
    isAdmin,
    openHubAdmin,
    openHubAdminInvites,
    handleSaveHubBranding,
    handleApproveMember,
    handleRejectMember,
    loadApplication,
    refreshMembers,
    handleKickMember,
    handleBanMember,
    handleMuteMember,
    handleUnmuteMember,
    adminMutes,
    handleTimeoutMember,
    handleUnban,
    handleCreateInvite,
    handleRevokeInvite,
    loadAdminTabData,
  } = useHubAdmin({
    activeHubId,
    hubs,
    setHubs: (updater) => setHubs(updater),
    setError,
    setToast,
    // The hub only broadcasts MemberOffline on a kick or ban, which would
    // leave the member listed as merely offline.
    onMemberRemoved: (pk) => setUsers((prev) => prev.filter((u) => u.public_key !== pk)),
  });

  const [assertiveAnnouncement, setAssertiveAnnouncement] = useState("");
  const { announcement: voicePoliteAnnouncement, announce: announceVoice } = useBatchedAnnouncement();

  const publicKeyRef = useRef<string | null>(null);
  useEffect(() => {
    publicKeyRef.current = publicKey;
  }, [publicKey]);

  const hasActiveHub = hubs.length > 0 && activeHubId !== null;

  // Keep channels in a ref so the WS event handler can check visibility
  // without capturing stale state. Used as the permission gate: messages for
  // channel_ids absent from this list are silently dropped.
  const channelsRef = useRef<Channel[]>([]);

  const firstNotify = useFirstNotify();
  const { setFirstNotify, clearFirstNotify, clearHubFirstNotify } = firstNotify;

  // Chat state
  const [channels, setChannels] = useState<Channel[]>([]);
  const alliances = useAlliances(activeHubId, hubs.find((h) => h.hub_id === activeHubId)?.hub_url ?? null);
  const { alliedChannels, loadAlliances, resetAlliances, setAlliedShown } = alliances;
  // Whatever finds, names or counts a channel takes the allies' too; what
  // edits the hub's own tree takes `channels`.
  const allChannels = useMemo(() => [...channels, ...alliedChannels], [channels, alliedChannels]);
  channelsRef.current = allChannels;
  // A member of two allied hubs has a shared channel in both: read is read.
  function clearUnread(hubId: string, channelId: string) {
    for (const id of new Set([hubId, ...hubs.map((h) => h.hub_id)])) clearUnreadOn(id, channelId);
  }

  // First-run hub setup wizard (decisions.md 2026-07-25): shown once per hub
  // when an admin lands on an empty channel list. localStorage is fine here —
  // purely cosmetic, same posture as memberSidebarHidden
  // below, not worth a dedicated per-account local_store file+command. The
  // "isAdmin" gate matches the sidebar's own "create channel" entry;
  // loadHubData sets myRoles and channels in one synchronous step, so there
  // is no admin-with-no-channels-yet render.
  const { showHubSetupWizard, setShowHubSetupWizard, closeHubSetupWizard } = useHubSetupWizardGate({
    storageGet: () => localStorage.getItem("wavvon.hubSetupWizardDone"),
    storageSet: (raw) => { localStorage.setItem("wavvon.hubSetupWizardDone", raw); },
    activeHubId,
    isAdmin,
    channelCount: channels.length,
  });

  // Refs kept in App so useTypingIndicators and useChannelMessages can share them.
  const selectedChannelForTypingRef = useRef<Channel | null>(null);
  const selectedConversationForTypingRef = useRef<Conversation | null>(null);

  const typing = useTypingIndicators(selectedChannelForTypingRef, selectedConversationForTypingRef);
  const {
    setTyping,
    clearTyping,
    setDmTyping,
    clearDmTyping,
    clearAllTyping,
    clearAllDmTyping,
  } = typing;

  // Refs that useChannelMessages needs, declared here so they exist before both
  // useDms and useChannelMessages are called.
  const myDisplayNameRef = useRef<string | null>(null);
  const selectedChannelIdRef = useRef<string | null>(null);

  const dms = useDms({
    accountId,
    publicKeyRef,
    selectedConversationForTypingRef,
    setError,
    clearAllDmTyping,
    unreadDms,
    setUnreadDms,
  });
  const {
    view,
    setView,
    setConversations,
    selectedConversationIdRef,
    encryptionWarning,
    loadConversations,
    selectConversation,
    startDmWith,
    onDmEvent,
    onDmHubStatus,
    onDmMemberChanged,
    onDmDeliveryFailed,
  } = dms;

  // Ctrl+K quick-switcher palette.
  const [paletteOpen, setPaletteOpen] = useState(false);
  const removeHubConfirm = useRemoveHubConfirm(async (hubId, leave) => {
    await handleRemoveHub(hubId, leave);
    awayHubs.forget(hubId);
  });
  // Per account: App is remounted on a switch, and every account has its own hubs.
  const [hubLayout, setHubLayout] = useSyncedHubLayout(accountId, listedHubs.map((h) => h.hub_id));
  const [showKeyboardShortcuts, setShowKeyboardShortcuts] = useState(false);

  const myMentionRolesRef = useRef<string[]>([]);
  myMentionRolesRef.current = myRoles.filter((r) => r.mentionable).map((r) => r.name);
  const channelMessages = useChannelMessages({
    activeHubIdRef,
    publicKeyRef,
    myDisplayNameRef,
    myMentionRolesRef,
    channelsRef,
    hubsRef,
    selectedChannelIdRef,
    myPresenceRef,
    view: awayHubs.opened ? "away" : view,
    effectiveNotifyMode,
    bumpUnread,
    clearUnread,
    setFirstNotify,
    clearFirstNotify,
    clearAllTyping,
    setError,
    setToast,
    openAtOwner,
  });

  // Keep refs in sync so useTypingIndicators sees the current channel/conv.
  useEffect(() => {
    selectedChannelForTypingRef.current = channelMessages.selectedChannel;
  }, [channelMessages.selectedChannel]);

  // Keep selectedChannelIdRef in sync (used by WS handlers).
  useEffect(() => {
    selectedChannelIdRef.current = channelMessages.selectedChannel?.id ?? null;
  }, [channelMessages.selectedChannel]);

  // Whether the right-side member list is collapsed. Local-only preference;
  // localStorage is fine since it's purely cosmetic + per-device.
  const [memberSidebarHidden, setMemberSidebarHiddenState] = useState<boolean>(
    () => {
      // Below 1024px the list is a sheet over the chat: start it closed
      // whatever was chosen in a wider window, as web does.
      if (window.matchMedia?.("(max-width: 1023px)").matches) return true;
      try {
        return localStorage.getItem("wavvon.memberSidebarHidden") === "1";
      } catch {
        return false;
      }
    },
  );
  function setMemberSidebarHidden(v: boolean) {
    setMemberSidebarHiddenState(v);
    try {
      localStorage.setItem("wavvon.memberSidebarHidden", v ? "1" : "0");
    } catch {}
  }

  // Lightbox: when set, renders a full-screen image overlay. Used by image
  // attachments so clicking opens a zoom view instead of a new browser tab.
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null);
  const openImage = (src: string, alt: string) => setLightbox({ src, alt });

  // Right-click on a user: small popover with quick actions.
  const [userContextMenu, setUserContextMenu] = useState<{
    x: number;
    y: number;
    user: User;
  } | null>(null);

  async function handleUserDm(u: User) {
    setUserContextMenu(null);
    if (u.public_key === publicKey) return;
    // Our home hub may never have heard of them: say where they were met.
    const hubUrl = visitorHubUrl(u, activeHubId) ?? hubs.find((h) => h.hub_id === activeHubId)?.hub_url;
    await dms.handleStartConversation(
      u.public_key,
      hubUrl ? { hubUrl, identityId: u.public_key, displayName: u.display_name } : undefined,
    );
  }

  async function handleUserAddFriend(u: User) {
    setUserContextMenu(null);
    await handleUserAddFriendFromHook(
      u.public_key,
      publicKey,
      u.display_name || formatPubkey(u.public_key),
      visitorHubUrl(u, activeHubId),
    );
  }

  const [hubDropdownOpen, setHubDropdownOpen] = useState(false);
  const [showHubStreams, setShowHubStreams] = useState(false);

  // Context menu
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; channel: Channel } | null>(null);
  const [eventComposerChannelId, setEventComposerChannelId] = useState<string | null>(null);
  const [pollComposerChannelId, setPollComposerChannelId] = useState<string | null>(null);

  const channelCrud = useChannelCrud({
    hubs,
    activeHubId,
    selectedChannel: channelMessages.selectedChannel,
    selectChannel: channelMessages.selectChannel,
    clearSelectedChannel: channelMessages.clearSelectedChannel,
    closeContextMenu: () => setContextMenu(null),
    setChannels,
    setError,
  });

  const {
    setShowCreateChannel,
    setChannelSettingsModal,
    openEditDescription,
    openCreateChannelUnder,
  } = channelCrud;


  // Hub users
  const [users, setUsers] = useState<User[]>([]);

  const { slashCommands, loadSlashCommands, clearSlashCommands } = useSlashCommands();

  const { activeApps, sendAppJoin, onBotAppLaunch, onBotAppOpen, onBotAppClose } = useActiveApps(activeHubId);

  const pubkeyToName = useMemo(() => {
    const m: Record<string, string | null> = {};
    for (const u of users) m[u.public_key] = u.display_name;
    return m;
  }, [users]);

  // Indexes for mention rendering. knownDisplayNames is the lower-cased set
  // of all display names on this hub so MessageContent can decide which
  // @tokens are real mentions vs just text.
  const knownDisplayNames = useMemo(() => {
    const s = new Set<string>();
    for (const u of users) {
      if (u.display_name) s.add(u.display_name.toLowerCase());
    }
    return s;
  }, [users]);
  const myDisplayName = useMemo(
    () => users.find((u) => u.public_key === publicKey)?.display_name ?? null,
    [users, publicKey]
  );
  useEffect(() => {
    myDisplayNameRef.current = myDisplayName;
  }, [myDisplayName]);

  const voice = useVoice({ activeHubId, selectedChannel: channelMessages.selectedChannel, setError, setToast, publicKey, ownName: myDisplayName, silencedUsers: blockedUsers, channelsRef, visitRoom });
  const voiceLinkIdRef = useRef(voice.voiceHubId);
  voiceLinkIdRef.current = voice.voiceHubId;

  useMiniAppVoiceBridge({
    voiceChannelId: voice.voiceChannelId,
    roomZone: voice.roomZone,
    titleFor: (appId, channelId) => activeApps.get(appSessionKey(appId, channelId))?.title ?? t("app.default_title"),
    moveInRoomForApp: voice.moveInRoomForApp,
    clearRoomMover: voice.clearRoomMover,
    positionRefusals: voice.positionRefusals,
  });

  // Registered so switchAccountGuarded can refuse a mid-voice account switch
  // at the source (defense in depth alongside a disabled Switch button in
  // Settings → Account) — switching while joined to a voice channel is
  // blocked outright, not auto-left on the caller's behalf (mirrors web's
  // App.tsx switch guard, decisions.md "Account switching is an in-place
  // key-remount, guarded, not a reload").
  useEffect(() => {
    setSwitchGuard(() =>
      voice.voiceChannelId ? t("settings.account.accounts.switch_blocked_voice") : null,
    );
    return () => setSwitchGuard(null);
  }, [voice.voiceChannelId, t]);

  const video = useVideo({
    linkId: voice.voiceHubId,
    voiceChannelId: voice.voiceChannelId,
    publicKey,
  });

  const whisper = useWhisper({ activeHubId, voiceChannelId: voice.voiceChannelId, voiceLinkId: voice.voiceHubId });
  const soundboard = useSoundboard(voice.voiceChannelId);
  const { chipsByChannel: soundboardChipsByChannel, receiveSoundboardPlayed } = useSoundboardChips(voice.selfDeafened, blockedUsers);
  const cameras = useMemo(() => {
    const m = new Map<string, MediaStream>();
    for (const [pk, stream] of video.remoteStreams) m.set(pk, stream);
    if (publicKey && video.processedStream) m.set(publicKey, video.processedStream);
    return m;
  }, [video.remoteStreams, video.processedStream, publicKey]);
  const whisperOptoutRef = useRef(whisper.whisperOptout);
  whisperOptoutRef.current = whisper.whisperOptout;
  const { whisperReplyBind, setWhisperReplyBind } = useWhisperReply(whisper, voice.voiceChannelId, users);
  const [showWhisperPanel, setShowWhisperPanel] = useState(false);
  const [showSearchBar, setShowSearchBar] = useState(false);

  // === Voice move (events.md §7.1/§7.2) ===
  const {
    voiceMoveMenu,
    setVoiceMoveMenu,
    voiceChannelNameHint,
    setVoiceChannelNameHint,
    voiceMovePrompt,
    voiceMoveToast,
    dismissVoiceMoveToast,
    handleRejoinPreviousVoiceChannel,
    handleAcceptVoiceMove,
    handleDeclineVoiceMove,
    onVoiceMovePush,
  } = useVoiceMoveUx({ joinVoice: (id) => void voice.handleVoiceJoin(id), isInVoice: voice.isInOrJoiningVoice });

  const voiceKickedUx = useVoiceKickedUx({
    getVoiceChannelId: voice.getVoiceChannelId,
    leaveVoice: leaveVoiceChannel,
    onNotice: showNotice,
  });

  // Web's useVoice clears this on voice-leave (extRef.clearVoiceChannelNameHint);
  // desktop's hook has no ext-callback hook, so the call site clears it directly.
  function leaveVoiceChannel() {
    voice.handleVoiceLeave();
    setVoiceChannelNameHint(null);
  }

  const canMoveMembers = isAdmin || myRoles.some((r) => r.permissions?.includes("voice.move_members"));
  const activeHubCaps = useHubCapabilities(hubs.find((h) => h.hub_id === activeHubId)?.hub_url ?? null);

  // Browse channels (channel-browse.md): saved on the hub one channel at a
  // time, then applied locally so the sidebar and the hub's count follow.
  const channelBrowse = activeHubCaps.includes("channels.browse");
  const { setChannelShown: setUnreadChannelShown } = unreadCounts;
  const handleSetChannelShown = useCallback(async (ids: string[], shown: boolean) => {
    const hubId = activeHubId;
    for (const id of ids) await invoke("set_channel_visibility", { channelId: id, shown });
    setChannels((cs) => withShown(cs, ids, shown));
    setAlliedShown(ids, shown);
    if (hubId) for (const id of ids) setUnreadChannelShown(hubId, id, shown);
  }, [activeHubId, setUnreadChannelShown, setAlliedShown]);

  // Whether the open hub has an onboarding survey, so Browse channels can
  // offer "Change my answers".
  const activeHubUrlForSurvey = hubs.find((h) => h.hub_id === activeHubId)?.hub_url ?? null;
  const [activeHubHasSurvey, setActiveHubHasSurvey] = useState(false);
  useEffect(() => {
    setActiveHubHasSurvey(false);
    if (!activeHubUrlForSurvey || !channelBrowse) return;
    let cancelled = false;
    invoke<{ questions: unknown[] } | null>("survey_current", { hubUrl: activeHubUrlForSurvey })
      .then((s) => { if (!cancelled) setActiveHubHasSurvey(!!s && s.questions.length > 0); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [activeHubUrlForSurvey, channelBrowse]);

  // Every role of the open hub, for `@role` in the composer and the messages
  // (`mentions.roles`). Read again when the member's own roles change.
  const mentionsRoles = activeHubCaps.includes("mentions.roles");
  const [hubRoles, setHubRoles] = useState<RoleInfo[]>([]);
  useEffect(() => {
    setHubRoles([]);
    if (!activeHubId || !mentionsRoles) return;
    let cancelled = false;
    invoke<RoleInfo[]>("list_roles").then((rs) => { if (!cancelled) setHubRoles(rs); }).catch(() => {});
    return () => { cancelled = true; };
  }, [activeHubId, mentionsRoles, myRoles]);
  const mentionRoles = useMemo<MentionRole[]>(
    () => hubRoles
      .filter((r) => r.id !== "builtin-everyone")
      .map((r) => ({ name: r.name, color: r.color, mentionable: !!r.mentionable, mine: myRoles.some((m) => m.id === r.id) })),
    [hubRoles, myRoles],
  );
  const canMentionEveryone = isAdmin || myRoles.some((r) => r.permissions?.includes("messages.mention_everyone"));
  const canKickVoice = activeHubCaps.includes("voice.kick")
    && (isAdmin || myRoles.some((r) => r.permissions?.includes("voice.kick")));

  function handleKickFromVoice(channelId: string, targetPubkey: string) {
    invoke("voice_kick_cmd", { channelId, targetPublicKey: targetPubkey })
      .catch((e) => setToast(String(e).includes("409") ? t("voice.kick.not_in_room") : t("voice.kick.failed")));
  }
  const voiceMoveChannelOptions = useMemo(
    () => moveChannelOptions(channels).filter((c) => c.id !== voiceMoveMenu?.currentChannelId),
    [channels, voiceMoveMenu],
  );

  // Mover's side: right-click "Move to channel…" (events.md §7.1).
  function handleMoveMember(targetPubkey: string, targetChannelId: string, eventId?: string) {
    invoke("send_hub_ws_raw", {
      payload: JSON.stringify({
        type: "voice_move",
        target_pubkey: targetPubkey,
        target_channel_id: targetChannelId,
        ...(eventId ? { event_id: eventId } : {}),
      }),
    }).catch(() => setToast("Not connected"));
  }

  
  const settingsProfile = useSettingsProfile({
    setError,
    setToast,
  });
  const {
    showSettings,
    setShowSettings,
  } = settingsProfile;
  const identityStatus = useIdentityStatus();
  useActiveHubTheme(hubs.find((h) => h.hub_id === activeHubId)?.hub_url ?? null, settingsProfile.themes.setHubTheme);
  useActiveHubLanguages(hubs.find((h) => h.hub_id === activeHubId)?.hub_url ?? null);

  const [showDiscover, setShowDiscover] = useState(false);
  // No dismiss, as on web: with no hub there is nothing else to show. Not
  // before the saved hubs are restored, and not when they were saved but
  // unreachable: that is not "no hub".
  const [startup, setStartup] = useState<"loading" | "done">("loading");
  const showWelcome = startup === "done" && hubs.length === 0 && awayHubs.away.length === 0;
  // The panel of a hub this device has no session with: the one opened, or
  // with no other hub the first of them.
  const shownAway = view === "dms" && hasActiveHub
    ? undefined
    : awayHubs.opened ?? (hasActiveHub ? undefined : awayHubs.away.find((u) => u.refused) ?? awayHubs.away[0]);
  const hubListReady = useSharedHubList({
    started: startup !== "loading",
    hubs,
    noHomeHub: homeHubMissing(identityStatus),
    onHubs: (list, away) => {
      setHubs(list);
      awayHubs.add(away);
      if (list.some((h) => h.hub_id === activeHubIdRef.current)) return;
      const next = list[0]?.hub_id ?? null;
      if (next) void invoke("set_active_hub", { hubId: next }).catch(() => {});
      setActiveHubId(next);
    },
  });

  const addHubFlow = useAddHubFlow({
    showWelcome,
    publicKey,
    activeHubId,
    setHubs,
    setActiveHubId,
    setPublicKey,
    setHubScope,
    setPendingSurveyHubId,
    setError,
  });

  const {
    setShowAddHub,
    loading,
    hubUrl,
    setHubUrl,
    setInviteCode,
    hubPreview,
    handleHubUrlChange,
    handleAddHub,
  } = addHubFlow;

  // The welcome screen and the add-hub modal render `error` in place. Inside a
  // hub nothing did, so every failure the hooks report through setError (a
  // voice join, a send, an admin action) vanished without a word. There it is
  // the hub error toast, as on web, and it clears itself.
  const errorShownInPlace = showWelcome || addHubFlow.showAddHub;
  useEffect(() => {
    if (!error || errorShownInPlace) return;
    const timer = setTimeout(() => setError(null), 5000);
    return () => clearTimeout(timer);
  }, [error, errorShownInPlace]);

  const { routeDeepLinkRef, openTarget, pendingLinkTarget } = useDeepLink({
    hubsRef,
    activeHubId,
    channels: allChannels,
    channelMessages,
    setView,
    handleSwitchHub,
    setHubUrl,
    setInviteCode,
    setShowAddHub,
  });

  /** The member is in the owning hub too, and may open the channel there:
   *  there they are themselves, not somebody's visitor. */
  async function openAtOwner(ch: Channel): Promise<boolean> {
    const owner = hubs.find((h) => h.hub_id === ch.allied?.hub_public_key);
    if (!owner) return false;
    const theirs = await invoke<Channel[]>("list_channels", { hubUrl: owner.hub_url }).catch(() => null);
    if (!theirs?.some((c) => c.id === ch.id)) return false;
    await handleSwitchHub(owner.hub_id);
    openTarget({ hubId: owner.hub_id, channelId: ch.id });
    return true;
  }

  async function visitRoom(ch: Channel): Promise<VisitLease | "here" | null> {
    if (await openAtOwner(ch)) return "here";
    const allied = ch.allied!;
    const asked = `wavvon:acct:${accountId}:wavvon.visitedHubs`;
    return openVisit(allied.alliance_id, ch.id, () => confirmVisit(
      { get: () => localStorage.getItem(asked), set: (raw) => localStorage.setItem(asked, raw) },
      { publicKey: allied.hub_public_key, name: allied.hub_name },
      ch.name,
    ));
  }

  // Renamed or edited by someone else while it is open.
  useEffect(() => {
    const open = channelMessages.selectedChannel;
    if (!open || open.allied) return;
    const now = channels.find((c) => c.id === open.id);
    if (now) channelMessages.setSelectedChannel(now);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channels]);

  // An ally's channel changes without being opened again: its hub goes and
  // comes back, its roles open or close it, it stops being shared.
  useEffect(() => {
    const open = channelMessages.selectedChannel;
    if (!open?.allied) return;
    const now = alliedChannels.find((c) => c.id === open.id);
    if (now) channelMessages.setSelectedChannel(now);
    else channelMessages.clearSelectedChannel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alliedChannels]);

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
      setError(t("saved.hub_gone", { hub: s.hub_name ?? s.hub_url }));
      return;
    }
    openTarget({ hubId: s.hub_id, channelId: s.channel_id, messageId: s.message_id });
  }
  openSavedRef.current = openSavedMessage;

  // The shell keeps no hub's /info, so Activity asks each hub once whether it
  // keeps notifications; one that does not lists nothing rather than failing.
  const inboxByUrl = useRef(new Map<string, boolean>());
  async function hubHasInbox(hubUrl: string): Promise<boolean> {
    const known = inboxByUrl.current.get(hubUrl);
    if (known !== undefined) return known;
    const info = await readInfo<{ capabilities?: string[] }>(hubUrl);
    const has = (info.capabilities ?? []).includes("notifications.inbox");
    inboxByUrl.current.set(hubUrl, has);
    return has;
  }
  const fetchHubNotifications = async (hubId: string) => {
    const hub = hubs.find((h) => h.hub_id === hubId);
    if (!hub) return [];
    if (!(await hubHasInbox(hub.hub_url))) return [];
    return invoke<HubNotification[]>("list_notifications", { hubUrl: hub.hub_url });
  };
  const activity = useActivity({
    hubs,
    supports: () => true,
    folderOf: (hubId) => folderOf(hubLayout, hubId)?.name,
    fetchNotifications: fetchHubNotifications,
    markChannelRead: (hubId, channelId) => {
      const hub = hubs.find((h) => h.hub_id === hubId);
      return hub ? invoke("mark_channel_read", { channelId, hubUrl: hub.hub_url }) : Promise.resolve();
    },
    onChannelsRead: (hubId, channelIds) => channelIds.forEach((c) => clearUnread(hubId, c)),
  });
  const away = useAwaySummary({
    hubs,
    supports: () => true,
    fetchNotifications: fetchHubNotifications,
    storageKey: accountId ? `wavvon:acct:${accountId}:last_run` : null,
    describe: (s) => ({ title: t("activity.away.title"), body: t("activity.away.body", { ...s }) }),
    onOpenActivity: activity.openPanel,
  });
  useSelfState(voice, hubs);
  const whisperName = useNameOf(users, voice.voicePartByChannel);
  // An ally's room is entered from a hub of ours: that one shows we are in voice.
  const voiceHub = hubs.find((h) => h.hub_id === (voice.voiceVisitFrom ?? voice.voiceHubId)) ?? null;

  const {
    showFriends,
    setShowFriends,
    openFriends,
    handleUserAddFriend: handleUserAddFriendFromHook,
  } = useFriends({ setError, setToast });

  useHubTrustSync(accountId);
  useStatusColoursSync(accountId);
  useSyncedLocal(accountId, (key) => {
    const raw = localStorage.getItem(key);
    if (key === APPEARANCE_KEY) settingsProfile.themes.reload();
    else if (key === LANGUAGE_CHOICE_KEY) void setLanguage(resolveLanguage(raw, navigator.language.slice(0, 2)));
    else if (key === MENTION_PING_KEY) channelMessages.setMentionPingEnabled(raw !== "0");
  });
  const [hideSilenced, setHideSilenced] = useSyncedFlag(accountId, "wavvon.hideSilenced");
  const [hideBirthdays, setHideBirthdays] = useSyncedFlag(accountId, "wavvon.hideBirthdays");

  // Auto-dismiss toast after 5 seconds
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (voice.shareError) setToast(voice.shareError);
  }, [voice.shareError]);

  useEffect(() => {
    if (!showHubAdmin) return;
    loadAdminTabData(hubAdminTab, voice.refreshVoiceMutes);
  }, [showHubAdmin, hubAdminTab]);

  useWsHandlers({
    activeHubIdRef,
    publicKeyRef,
    selectedChannelIdRef,
    selectedConversationIdRef,
    users,
    setUsers,
    myPresenceRef,
    whisperOptoutRef,
    setHubConnected,
    setAssertiveAnnouncement,
    setToast,
    setTyping,
    clearTyping,
    setDmTyping,
    clearDmTyping,
    onDmEvent,
    onDmMemberChanged,
    onDmDeliveryFailed,
    onHubReconnected: (hubId) => {
      onHubReconnected(hubId);
      onDmHubStatus(hubId, true);
      if (hubId !== activeHubIdRef.current) return;
      void latestRef.current.loadAlliances();
      window.dispatchEvent(new CustomEvent(CHANNEL_ACCESS_CHANGED));
      // What happened while the socket was down never comes over it.
      if (selectedChannelIdRef.current) latestRef.current.resyncChannel(selectedChannelIdRef.current);
    },
    scheduleReconnect: (hubId) => {
      onDmHubStatus(hubId, false);
      scheduleReconnect(hubId);
    },
    cancelAllReconnectTimers,
    onVoiceJoined: voice.onVoiceJoined,
    onParticipantJoined: voice.onParticipantJoined,
    onParticipantLeft: voice.onParticipantLeft,
    onMicLevel: voice.onMicLevel,
    onHubErrorVoiceJoin: voice.onHubErrorVoiceJoin,
    voiceLinkIdRef,
    onVoiceVisitLost: () => latestRef.current.leaveVoiceChannel(),
    onChannelMembersChanged: (channelId) => {
      window.dispatchEvent(new CustomEvent(CHANNEL_MEMBERS_CHANGED, { detail: channelId }));
    },
    onChannelResync: (channelId) => latestRef.current.resyncChannel(channelId),
    announceVoice,
    hubs,
    channelsRef,
    onBotAppLaunch,
    onBotAppOpen,
    onBotAppClose,
    onVoiceMove: onVoiceMovePush,
    onVoiceKicked: voiceKickedUx.onVoiceKickedPush,
    onChannelsChanged: () => {
      window.dispatchEvent(new CustomEvent(CHANNEL_ACCESS_CHANGED));
      invoke<Channel[]>("list_channels").then(setChannels).catch(() => {});
      void latestRef.current.loadAlliances();
    },
    onRolesChanged: () => {
      void invoke<MeInfo>("get_me").then((me) => setMyRoles(me.roles)).catch(() => {});
    },
    onHubBrandingChanged: (hubId) => {
      invoke<{ timezone?: string | null }>("get_hub_branding", { hubId })
        .then((b) => {
          if (hubId === activeHubIdRef.current) setActiveHubTimezone(b.timezone ?? null);
          // The shell has taken the hub's new name and icon from that answer.
          return invoke<Hub[]>("list_hubs").then(setHubs);
        })
        .catch(() => {});
    },
    onSoundboardPlayed: receiveSoundboardPlayed,
    onSessionLost: (hubId) => {
      if (hubId === activeHubIdRef.current) void loadHubDataRef.current();
    },
  });

  // get_me reports a hub's answer as {"status","message"}; anything else is a
  // failure to ask, which must not read as a refusal.
  function refusalFrom(e: unknown): HubRefusal | null {
    try {
      const { status, message } = JSON.parse(String(e)) as { status: number; message: string };
      return classifyHubRefusal(status, message);
    } catch {
      return null;
    }
  }

  // Only the latest load may write: one still running for the hub just left
  // would put that hub's channels under the new one.
  const loadSeqRef = useRef(0);
  // For the socket handlers, which are bound once.
  const loadHubDataRef = useRef<() => Promise<void>>(async () => {});
  loadHubDataRef.current = loadHubData;
  const latestRef = useRef({ loadAlliances, resyncChannel, leaveVoiceChannel });
  latestRef.current = { loadAlliances, resyncChannel, leaveVoiceChannel };

  /** Reads all a channel shows again, whatever kind it is. */
  function resyncChannel(channelId: string) {
    if (selectedChannelIdRef.current === channelId) void channelMessages.refreshOpenChannel();
    for (const type of [CHANNEL_RESYNC, FORUM_CHANGED, PINS_CHANGED, CHANNEL_MEMBERS_CHANGED]) {
      window.dispatchEvent(new CustomEvent(type, { detail: channelId }));
    }
  }

  async function loadHubData() {
    const seq = ++loadSeqRef.current;
    const superseded = () => seq !== loadSeqRef.current;
    try {
      const activeHub = hubs.find((h) => h.hub_id === activeHubId) ?? hubs.find((h) => h.is_active);

      // Check lobby scope first — if we're in the lobby, skip loading full hub data.
      if (activeHub) {
        try {
          const lobbyStatus = await invoke<LobbyStatus>("lobby_status", { hubUrl: activeHub.hub_url });
          if (superseded()) return;
          if (lobbyStatus.status === "lobby") {
            setHubScope((prev) => ({ ...prev, [activeHub.hub_id]: "lobby" }));
            return;
          } else {
            setHubScope((prev) => {
              if (prev[activeHub.hub_id] === "lobby") {
                return { ...prev, [activeHub.hub_id]: "member" };
              }
              return prev;
            });
          }
        } catch {
          // lobby endpoint absent means not a lobby hub; continue normally
        }
      }

      // Pull /me FIRST. If we're pending approval, the rest of the calls
      // would just 403 and bury the user under a wall of error toasts.
      let me: MeInfo | null = null;
      let refusal: HubRefusal | null = null;
      try {
        me = await invoke<MeInfo>("get_me");
        if (superseded()) return;
        // Roles are set with the channel list below, not here: in between,
        // an admin with no channels yet read as an empty hub and the setup
        // wizard opened over one already set up (Wavvon-clients#554).
        setMyApprovalStatus(me.approval_status);
      } catch (e) {
        if (superseded()) return;
        setMyRoles([]);
        setMyApprovalStatus("unknown");
        refusal = refusalFrom(e);
      }
      if (activeHub) {
        const hubId = activeHub.hub_id;
        setRefusedHubs((prev) => {
          if (!refusal && !prev.has(hubId)) return prev;
          const next = new Map(prev);
          if (refusal) next.set(hubId, refusal);
          else next.delete(hubId);
          return next;
        });
      }
      if (refusal) {
        // After a reload nothing else is retrying.
        if (activeHub && !hubConnected[activeHub.hub_id]) scheduleReconnect(activeHub.hub_id);
        channelMessages.clearSelectedChannel();
        setChannels([]);
        resetAlliances();
        setUsers([]);
        // Not the conversations: they live on the home hubs and follow the
        // person to every hub, including one that refuses them (#912).
        void invoke<Conversation[]>("list_conversations").then(setConversations).catch(() => {});
        return;
      }

      if (me?.approval_status === "pending") {
        // Reset everything else; show the landing screen.
        setMyRoles(me.roles);
        setChannels([]);
        setUsers([]);
        void invoke<Conversation[]>("list_conversations").then(setConversations).catch(() => {});
        channelMessages.clearSelectedChannel();
        resetAlliances();
        return;
      }

      // Past the lobby and the pending screen: a session the hub refused a
      // socket while it was in either gets one now (no-op otherwise).
      if (activeHub) invoke("open_parked_socket", { hubId: activeHub.hub_id }).catch(() => {});

      invoke<{ timezone?: string | null }>("get_hub_branding")
        .then(async (b) => {
          // Renamed while another hub was open.
          setHubs(await invoke<Hub[]>("list_hubs"));
          if (!superseded()) setActiveHubTimezone(b.timezone ?? null);
        })
        .catch(() => { if (!superseded()) setActiveHubTimezone(null); });

      const ch = await invoke<Channel[]>("list_channels");
      if (superseded()) return;
      setChannels(ch);
      setMyRoles(me?.roles ?? []);
      const u = await invoke<User[]>("list_users");
      if (superseded()) return;
      setUsers(u);
      const c = await conversationsOrNone(
        () => invoke<Conversation[]>("list_conversations"),
        (m) => { if (!superseded()) setError(m); },
      );
      if (superseded()) return;
      setConversations(c);
      if (activeHub) {
        const hubId = activeHub.hub_id;
        invoke<{ channel_id: string; unread_count: number; mention_count?: number; shown?: boolean }[]>("get_unread_counts")
          .then((counts) => seedUnreadFromServer(hubId, countsToShow(counts, (c) => notifyModeRef.current(hubId, c))))
          .catch(() => {});
      }
      await loadAlliances();
    } catch (e) {
      if (!superseded()) setError(String(e));
    }
  }

  const { updateStatus, dismissUpdate } = useUpdateBanner();

  // Said once, and joining is the member's explicit act: adopting an
  // unendorsed key is exactly what the Rust side refused to do.
  async function offerReinstalled(reinstalled: ReinstalledHub[]) {
    for (const h of reinstalled) {
      const join = await confirmReinstalled({
        title: t("hub.reinstalled.title", { name: h.hub_name }),
        body: t("hub.reinstalled.body", { url: h.hub_url }),
        confirmLabel: t("hub.reinstalled.join"),
      });
      if (join) {
        setHubUrl(h.hub_url);
        setShowAddHub(true);
        break;
      }
    }
  }

  // Auto-connect saved hubs on app start + load our own public key once
  useEffect(() => {
    (async () => {
      try {
        const key = await invoke<string>("get_my_public_key");
        setPublicKey(key);
      } catch (e) {
        console.error("Failed to load identity:", e);
      }
      // Ask for notification permission once on launch. The browser
      // Notification API works inside Tauri 2 webviews; we silently fall
      // back to no notifications if the user denies.
      if (
        typeof Notification !== "undefined" &&
        Notification.permission === "default"
      ) {
        try {
          await Notification.requestPermission();
        } catch {}
      }
      try {
        const { hubs: allHubs, unreachable, reinstalled } = await invoke<AutoConnectResult>("auto_connect_saved");
        await offerReinstalled(reinstalled);
        // A hub that could not be reached is still saved; say so rather than
        // let it vanish, and never fall back to the welcome screen for it.
        for (const h of unreachable) console.warn("Saved hub unreachable at startup:", h.hub_url, h.error);
        const names = (list: AwayHub[]) => list.map((h) => h.hub_name || h.hub_url).join(", ");
        const silent = unreachable.filter((h) => !h.refused);
        if (silent.length > 0) setToast(t("app.hub_unreachable_at_start", { hub: names(silent) }));
        // With no other hub its panel shows instead.
        else if (unreachable.length > 0 && allHubs.length > 0) setToast(t("hub.refused.body", { hub: names(unreachable) }));
        awayHubs.add(unreachable);
        setStartup("done");
        if (allHubs.length > 0) {
          setHubs(allHubs);
          const active = allHubs.find((h) => h.is_active) ?? allHubs[0];
          if (!active.is_active) await invoke("set_active_hub", { hubId: active.hub_id });
          setActiveHubId(active.hub_id);
        }
      } catch (e) {
        console.error("Auto-connect failed:", e);
        setStartup("done");
      }
      // Read after auto-connect, so a channel link that launched the app
      // can be matched against the hubs this account has joined.
      try {
        const link = await invoke<string | null>("get_pending_deep_link");
        if (link) void routeDeepLinkRef.current(link, hubsRef.current);
      } catch { /* no launch link */ }
      // The device layer runs on a home hub, once one is connected.
      void startIdentityLayer();
    })();
  }, []);

  // Who we are is a per-hub answer, and the first read happens before any hub
  // is connected. A hub that met this identity through its self-signed cert
  // seats the master rather than this device's key (see the Rust
  // HubSession::canonical_pubkey), and every "is this mine" in the UI —
  // message authorship, the other member of a DM, the roster row that is us —
  // compares against this value.
  useEffect(() => {
    if (!activeHubId) return;
    invoke<string>("get_my_public_key")
      .then(setPublicKey)
      .catch(() => {});
  }, [activeHubId]);

  const { showDisplayNamePrompt, setShowDisplayNamePrompt, nameSkipKey, saveDisplayName } = useMeProfile({
    hubs,
    activeHubId,
    users,
    setUsers,
    publicKey,
    setError,
  });

  useSuppressNativeContextMenu();

  // Auto-select the first text-channel-style room when a hub loads, so
  // the user lands on something readable instead of an empty content
  // pane. Only fires when nothing's selected; user-driven channel
  // changes don't re-trigger because selectedChannel is set.
  useEffect(() => {
    if (channelMessages.selectedChannel) return;
    if (channels.length === 0) return;
    // A link is opening its own channel.
    if (pendingLinkTarget?.hubId === activeHubId && allChannels.some((c) => c.id === pendingLinkTarget?.channelId)) return;
    // Skip categories and banner channels — pick the first interactive leaf.
    const firstLeaf = channels.find((c) => !c.is_category && c.channel_type !== "banner");
    if (firstLeaf) {
      channelMessages.selectChannel(firstLeaf);
    }
    // selectChannel is stable in scope but eslint can't prove that;
    // listing it would re-trigger every render. Channels is the real
    // signal we want to watch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channels, channelMessages.selectedChannel, pendingLinkTarget]);

  // Reload data when switching hubs
  useEffect(() => {
    // Nothing of the previous hub stays on screen while this one loads. The
    // roles go with the channels: an admin with no channels reads as a new hub.
    setMyRoles([]);
    setChannels([]);
    channelMessages.clearSelectedChannel();
    resetAlliances();
    if (activeHubId) {
      loadHubData();
      const hub = hubs.find((h) => h.hub_id === activeHubId);
      if (hub) loadSlashCommands(hub.hub_url);
      else clearSlashCommands();
    } else {
      loadSeqRef.current++;
      // No active hub — clear approval state so the next switch starts fresh.
      setMyApprovalStatus("unknown");
      clearSlashCommands();
    }
  }, [activeHubId, hubSwitches]);

  // A hub that refused us lets us in again (an unban): its data was never loaded.
  const refusedHubIsBack = !!activeHubId && refusedHubs.has(activeHubId) && hubConnected[activeHubId] === true;
  useEffect(() => {
    if (refusedHubIsBack) void loadHubData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refusedHubIsBack]);

  async function startDmWithAndClose(targetKey: string, targetHubUrl?: string | null, name?: string | null) {
    await startDmWith(targetKey, targetHubUrl, name);
    setShowFriends(false);
  }

  /** A hub's recovery requests waiting for its admins, in its admin page. */
  async function openRecoveryQueue(hubId: string) {
    await handleSwitchHub(hubId);
    await openHubAdmin();
    setHubAdminTab("requests");
  }

  async function openSettings() {
    setShowSettings(true);
    await voice.loadVoiceSettings();
  }

  function handleDiscoverJoin(url: string, code: string) {
    setHubUrl(url);
    setInviteCode(code);
    setShowAddHub(true);
    setShowDiscover(false);
  }

  useEffect(() => {
    if (onboardingExit?.join) handleDiscoverJoin(onboardingExit.join.hubUrl, onboardingExit.join.inviteCode);
    else if (onboardingExit?.openDirectory) setShowDiscover(true);
    // Once, on the mount that follows onboarding.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function closeSettings() {
    if (!(await mayCloseSettings(t))) return;
    if (voice.micTesting) await voice.toggleMicTest();
    setShowSettings(false);
  }

  const channelTree = useMemo(() => {
    return buildChannelTree(channels);
  }, [channels]);

  const silencedChannelIds = useMemo(() => {
    if (!activeHubId || !hideSilenced) return new Set<string>();
    return new Set(
      allChannels
        .filter((c) => !c.is_category && effectiveNotifyMode(activeHubId, c.id) === "silent")
        .map((c) => c.id)
    );
  }, [activeHubId, hideSilenced, allChannels, channelNotifyMode, hubNotifyMode]);

  const handleDragEnd = useChannelDragEnd(channels, channelTree, maxChannelDepth, setChannels, setError);

  async function handleHubSetupWizardComplete(firstChannelId: string | null) {
    if (!activeHubId) return;
    closeHubSetupWizard(activeHubId);
    try {
      const list = await invoke<Channel[]>("list_channels");
      setChannels(list);
      const first = firstChannelId ? list.find((c) => c.id === firstChannelId) : undefined;
      if (first) channelMessages.selectChannel(first);
    } catch { /* cosmetic refresh only */ }
  }

  function openContextMenu(e: React.MouseEvent, channel: Channel) {
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY, channel });
  }

  // Mirrors ContentArea.tsx's createEvent/onCreatePoll wrappers (same
  // create_event_hub / create_poll commands) — App-level composer instances
  // need their own copies since ContentArea's are private to that component.
  function createEventForComposer(payload: CreateEventPayload): Promise<HubEvent> {
    const hubUrl = hubs.find((h) => h.hub_id === activeHubId)?.hub_url ?? "";
    return invoke<HubEvent>("create_event_hub", {
      id: payload.id,
      hubUrl,
      title: payload.title,
      description: payload.description ?? "",
      startsAt: payload.starts_at,
      endsAt: payload.ends_at ?? null,
      channelId: payload.channel_id,
      location: payload.location ?? null,
      reminderMinutes: payload.reminder_minutes ?? null,
      slots: payload.slots ?? [],
      hubWide: payload.hub_wide ?? false,
      propagateToChildren: payload.propagate_to_children ?? false,
    });
  }

  async function createPollForComposer(channelId: string, question: string, options: string[], id: string): Promise<Poll> {
    const hubUrl = hubs.find((h) => h.hub_id === activeHubId)?.hub_url ?? "";
    const raw = await invoke<{
      id: string; channel_id: string; creator_pubkey: string; question: string;
      options: unknown; ends_at: number | null; created_at: number;
    }>("create_poll", { id, hubUrl, channelId, question, options, closesAt: null });
    const rawOptions: Array<{ id: string; text: string }> = pollOptionsOf(raw.options);
    return {
      id: raw.id,
      channel_id: raw.channel_id,
      question: raw.question,
      options: rawOptions.map((o) => ({ id: o.id, text: o.text, vote_count: 0, voted: false })),
      total_votes: 0,
      created_by: raw.creator_pubkey,
      created_at: raw.created_at,
      ends_at: raw.ends_at,
      is_deleted: false,
    };
  }

  const keybindings = useKeybindings(KEYBIND_STORAGE);
  const keysInUse = useKeysInUse({
    bindings: keybindings.bindings,
    pttKey: voice.voiceMode === "ptt" ? voice.pttKey : null,
    whisperLists: whisper.whisperLists,
    whisperReply: whisperReplyBind,
  });
  function openListedHub(hubId: string) {
    if (awayHubs.away.some((u) => u.hub_id === hubId)) awayHubs.open(hubId);
    else void handleSwitchHub(hubId);
    setView("channels");
  }
  useAppKeybinds({
    bindings: keybindings.bindings,
    hubs: listedHubs,
    activeHubId: shownAway?.hub_id ?? activeHubId,
    onAwayPage: !!shownAway,
    channels: shownAway ? [] : allChannels.filter(canOpenChannel),
    view,
    voice,
    channelMessages,
    unreadByChannel,
    contextMenu,
    setContextMenu,
    paletteOpen,
    setPaletteOpen,
    setShowSearchBar,
    setShowKeyboardShortcuts,
    openHub: openListedHub,
    openSettings,
    leaveVoiceChannel,
  });

  const userMenu = useUserMenu({
    users,
    publicKey,
    presence: myPresence,
    onSetStatus: handleSetStatus,
    onSetCustomStatus: handleSetCustomStatus,
    onOpenSettings: (tab) => { if (tab) settingsProfile.setSettingsTab(tab as SettingsTab); void openSettings(); },
    onOpenShortcuts: () => setShowKeyboardShortcuts(true),
    shortcutsBinding: formatBinding(keybindings.bindings.cheatsheet),
    settingsNeedsAttention: identityNeedsAttention(identityStatus),
  });

  const hubCardActions: HubCardActions = {
    isJoined: (url) => hubs.some((h) => h.hub_url.replace(/\/+$/, "") === url),
    open: (url) => {
      const hub = hubs.find((h) => h.hub_url.replace(/\/+$/, "") === url);
      if (hub) { handleSwitchHub(hub.hub_id); setView("channels"); }
    },
    // What the user typed is read like the Add-hub field: a bare host gets
    // its scheme, an invite link its code.
    join: (url) => {
      const p = parseHubInput(url);
      handleDiscoverJoin(p?.hubUrl ?? url, p?.inviteCode ?? "");
    },
  };

  // A hub that refuses or holds this person back shows its panel in
  // place of the messages, never in place of the direct messages,
  // which follow the person to every hub (Wavvon-clients#912).
  const hubPanel = shownAway?.refused ? (
    <HubRefusedPanel
      key={shownAway.hub_id}
      hubName={shownAway.hub_name}
      refusal={classifyHubRefusal(403, shownAway.error) ?? { kind: "other", reason: shownAway.error }}
      onRedeemInvite={async (code) => {
        const joined = await invoke<Hub>("add_hub", { hubUrl: shownAway.hub_url, inviteCode: code });
        setHubs(await invoke<Hub[]>("list_hubs"));
        // The shell too: it still has the hub that was open before.
        await handleSwitchHub(joined.hub_id);
      }}
      onRemoveHub={() => removeHubConfirm.requestRemoveHub(shownAway.hub_id, listedHubs)}
    />
  ) : shownAway ? (
    <HubUnreachablePanel
      key={shownAway.hub_id}
      hubName={shownAway.hub_name || shownAway.hub_url}
      onRetry={() => awayHubs.retryNow(shownAway.hub_id)}
      onRemoveHub={() => removeHubConfirm.requestRemoveHub(shownAway.hub_id, listedHubs)}
    />
  ) : !hasActiveHub || view === "dms" ? null : activeHubId && hubScope[activeHubId] === "lobby" && publicKey ? (
    <Lobby
      hubId={activeHubId}
      hubName={hubs.find((h) => h.hub_id === activeHubId)?.hub_name ?? ""}
      pubkeyHex={publicKey}
      actions={{
        getStatus: () => invoke<LobbyStatus>("lobby_status", { hubUrl: hubs.find((h) => h.hub_id === activeHubId)?.hub_url ?? "" }),
        getWelcome: () => invoke<LobbyWelcomeInfo>("lobby_get_welcome", { hubUrl: hubs.find((h) => h.hub_id === activeHubId)?.hub_url ?? "" }),
        submitProof: (powProof) => invoke<{ promoted: boolean; new_level: number }>("lobby_submit_proof", { hubUrl: hubs.find((h) => h.hub_id === activeHubId)?.hub_url ?? "", powProof }),
      }}
      onPromoted={() => {
        setHubScope((prev) => ({ ...prev, [activeHubId]: "member" }));
        loadHubData();
        setToast(t("app.welcome_toast", {
          hub: hubs.find((h) => h.hub_id === activeHubId)?.hub_name ?? t("app.the_hub"),
        }));
        const resolvedUrl = hubs.find((h) => h.hub_id === activeHubId)?.hub_url ?? "";
        invoke<{ id: string } | null>("survey_current", { hubUrl: resolvedUrl })
          .then((survey) => { if (survey) setPendingSurveyHubId(activeHubId); })
          .catch(() => {});
      }}
    />
  ) : activeHubId && refusedHubs.has(activeHubId) ? (
    <HubRefusedPanel
      key={activeHubId}
      hubName={hubs.find((h) => h.hub_id === activeHubId)?.hub_name ?? ""}
      refusal={refusedHubs.get(activeHubId)!}
      onRedeemInvite={async (code) => {
        // Authenticating again with the code is the redemption; the
        // new session replaces the refused one.
        const hubUrl = hubs.find((h) => h.hub_id === activeHubId)?.hub_url;
        if (!hubUrl) return;
        await invoke("add_hub", { hubUrl, inviteCode: code });
        await loadHubData();
      }}
      onRemoveHub={() => removeHubConfirm.requestRemoveHub(activeHubId, hubs)}
    />
  ) : myApprovalStatus === "pending" ? (
    <div className="empty-state pending-approval">
      <div className="pending-approval-icon"><ClockIcon size={32} /></div>
      <h1>{t("app.approval.title")}</h1>
      <p>
        {t("app.approval.hub_requires", {
          hub: hubs.find((h) => h.hub_id === activeHubId)?.hub_name
            ?? t("app.approval.this_hub"),
        })}
      </p>
      <p className="muted">{t("app.approval.wait_hint")}</p>
      <PendingApplication
        hubUrl={hubs.find((h) => h.hub_id === activeHubId)?.hub_url ?? null}
        refreshToken={approvalChecks}
      />
      <button onClick={() => { setApprovalChecks((n) => n + 1); void loadHubData(); }} className="primary">
        {t("app.approval.check_again")}
      </button>
      {hubs.length > 1 && (
        <p className="muted" style={{ marginTop: "var(--space-4)" }}>
          {t("app.approval.switch_hint")}
        </p>
      )}
    </div>
  ) : null;

  return (
    <TakenKeysProvider value={keysInUse}>
    <HubCardContext.Provider value={hubCardActions}>
    <div className="app">
      {reinstalledDialog}
      <IdentityBanners
        onOpenIdentitySettings={() => { settingsProfile.setSettingsTab("recovery"); void openSettings(); }}
        onOpenRecoveryQueue={(hubId) => void openRecoveryQueue(hubId)}
      />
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
        {voicePoliteAnnouncement}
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
            openTarget({ hubId: item.hubId, channelId: item.channelId, messageId: item.messageId });
          }}
          onMarkAllRead={activity.markAllRead}
          onRetry={activity.retry}
          onClose={activity.close}
          pinned={identityStatus?.approvals.length ? (
            <FriendApprovals approvals={identityStatus.approvals} nameOf={whisperName} />
          ) : undefined}
        />
      )}
      {notice && <NoticeToast notice={notice} onDismiss={dismissNotice} />}
      {error && !errorShownInPlace && (
        <div className="hub-error-toast" role="alert" onClick={() => setError(null)}>{hubErrorText(error)}</div>
      )}
      {toast && (
        <div className="toast" onClick={() => setToast(null)}>
          {toast}
        </div>
      )}
      {updateStatus && (
        <UpdateBanner
          status={updateStatus}
          isInVoice={voice.isInOrJoiningVoice}
          onDismiss={dismissUpdate}
        />
      )}
      <>
        {showHubAdmin && (
          <SettingsModal onClose={() => setShowHubAdmin(false)}>
          <HubAdminContainer
            tab={hubAdminTab}
            onTab={setHubAdminTab}
            onClose={() => setShowHubAdmin(false)}
            hubName={adminHubName}
            onHubNameChange={setAdminHubName}
            hubDescription={adminHubDescription}
            onHubDescriptionChange={setAdminHubDescription}
            hubIcon={adminHubIcon}
            onHubIconChange={setAdminHubIcon}
            requireApproval={requireApproval}
            onRequireApprovalChange={setRequireApproval}
            minSecurityLevel={minSecurityLevel}
            onMinSecurityLevelChange={setMinSecurityLevel}
            maxChannelDepth={maxChannelDepth}
            maxAttachmentBytes={maxAttachmentBytes}
            onMaxAttachmentBytesChange={setMaxAttachmentBytes}
            onMaxChannelDepthChange={setMaxChannelDepth}
            timezone={hubTimezone}
            onTimezoneChange={setHubTimezone}
            birthdaysEnabled={birthdaysEnabled}
            onBirthdaysEnabledChange={setBirthdaysEnabled}
            nameColorMode={nameColorMode}
            onNameColorModeChange={setNameColorMode}
            afkChannelId={afkChannelId}
            onAfkChannelIdChange={setAfkChannelId}
            afkTimeoutSecs={afkTimeoutSecs}
            onAfkTimeoutSecsChange={setAfkTimeoutSecs}
            onSave={handleSaveHubBranding}
            hubListed={hubListed}
            onHubListedChange={onHubListedChange}
            pendingMembers={pendingMembers}
            onApproveMember={handleApproveMember}
            loadApplication={loadApplication}
            onRejectMember={handleRejectMember}
            members={adminMembers}
            memberProfiles={users}
            onSearchMembers={(q) => invoke<string[]>("search_member_keys", { q })}
            onKickMember={handleKickMember}
            onBanMember={handleBanMember}
            onMuteMember={handleMuteMember}
            onUnmuteMember={handleUnmuteMember}
            mutes={adminMutes}
            onTimeoutMember={handleTimeoutMember}
            onVoiceMuteMember={voice.handleVoiceMuteMember}
            onVoiceUnmuteMember={voice.handleVoiceUnmuteMember}
            voiceMutedKeys={voice.voiceMutedKeys}
            onMemberRolesChanged={() => refreshMembers()}
            bans={adminBans}
            onUnban={handleUnban}
            invites={adminInvites}
            hubs={hubs}
            activeHubId={activeHubId}
            publicKey={publicKey}
            myRoles={myRoles}
            isAdmin={isAdmin}
            soundboardActions={soundboard.soundboardActions}
            onCreateInvite={handleCreateInvite}
            onRevokeInvite={handleRevokeInvite}
            channels={channels}
          />
          </SettingsModal>
        )}
        {showSettings && (
          <SettingsModal onClose={closeSettings}>
          <SettingsPageContainer
            onClose={closeSettings}
            keybindings={keybindings}
            onHubProfileSaved={(hubId) => {
              // The hub keeps its own copy of the profile, so what it reports
              // about me and about the member list both go stale on save.
              if (hubId !== activeHubId) return;
              void invoke<MeInfo>("get_me").then((me) => setMyRoles(me.roles)).catch(() => {});
              void invoke<User[]>("list_users").then(setUsers).catch(() => {});
            }}
            hubs={hubs}
            hubsReady={startup !== "loading" && hubListReady}
            awayHubs={awayHubs.away.map((u) => u.hub_name || u.hub_url)}
            activeHubId={activeHubId}
            publicKey={publicKey}
            blockedUsers={blockedUsers}
            onUnblock={toggleBlockUser}
            knownNames={pubkeyToName}
            hideBirthdays={hideBirthdays}
            onToggleHideBirthdays={() => setHideBirthdays((v) => !v)}
            voice={voice}
            channelMessages={channelMessages}
            settingsProfile={settingsProfile}
          />
          </SettingsModal>
        )}
          <div className="main-layout">
            <HubTopBar
              hubs={listedHubs}
              activeHubId={shownAway?.hub_id ?? activeHubId}
              view={view}
              multiHub
              layout={hubLayout}
              onLayoutChange={setHubLayout}
              unreadByHub={unreadByHub}
              noticeByHub={noticeByHub}
              mentionsByChannel={unreadCounts.mentionsByChannel}
              unreadDmCount={view === "dms" ? 0 : Object.keys(unreadDms).length}
              pingByHub={{ ...pingByHub, ...Object.fromEntries(awayHubs.away.filter((u) => !u.refused).map((u) => [u.hub_id, null])) }}
              hubNotifyMode={hubNotifyMode}
              lobbyHubIds={lobbyHubIds}
              voiceHubId={voiceHub?.hub_id ?? null}
              onSwitchToDms={() => {
                // While the hubs are still connecting the list comes with the home hubs.
                if (hasActiveHub) loadConversations();
                else if (startup !== "loading") return;
                setView("dms");
              }}
              onOpenActivity={() => (activity.open ? activity.close() : activity.openPanel())}
              activityOpen={activity.open}
              activityAttention={!!identityStatus?.approvals.some((a) => !a.over)}
              onBackToChannels={() => setView("channels")}
              onSwitchHub={(hubId) => {
                openListedHub(hubId);
                setShowDiscover(false);
              }}
              onRemoveHub={(hubId: string) => removeHubConfirm.requestRemoveHub(hubId, listedHubs)}
              onSetHubNotifyMode={setHubMode}
              hubMuteUntil={notifyPrefs.muteDeadlines.hubs}
              onMuteHubUntil={(hubId, until) => setHubMode(hubId, "silent", until)}
              onOpenSearch={() => setShowSearchBar(true)}
              onOpenSaved={() => setShowSaved(true)}
              savedDueCount={saved.dueCount}
              onAddHub={() => setShowAddHub(true)}
              onDiscover={DISCOVERY_URL ? () => setShowDiscover((v) => !v) : undefined}
              directoryUnavailable={!DISCOVERY_URL}
              userMenu={userMenu}
            />
            {showDiscover && DISCOVERY_URL ? (
              <DiscoverPage
                onClose={() => setShowDiscover(false)}
                onJoinHub={handleDiscoverJoin}
                fetchUrl={(url) => fetchWithTimeout(url)}
                directoryUrl={DISCOVERY_URL}
              />
            ) : showWelcome ? (
              <WelcomeScreen
                hubUrl={hubUrl}
                onHubUrlChange={handleHubUrlChange}
                hubPreview={hubPreview}
                loading={loading}
                error={error}
                onJoin={() => handleAddHub()}
                onBrowse={DISCOVERY_URL ? () => setShowDiscover(true) : undefined}
                directoryUnavailable={!DISCOVERY_URL}
                suggestions={DISCOVERY_URL ? (
                  <HubSuggestions
                    directoryUrl={DISCOVERY_URL}
                    fetchUrl={fetchWithTimeout}
                    interests={hubInterestsOrDefault(i18n.language)}
                    onJoinHub={handleDiscoverJoin}
                    onSeeAll={() => setShowDiscover(true)}
                  />
                ) : undefined}
              />
            ) : !hasActiveHub ? (
              hubPanel ?? (startup === "loading" ? null : <div className="empty-state">
                <p className="muted">{t("app.no_hubs")}</p>
                <button className="primary" onClick={() => setShowAddHub(true)}>
                  {t("app.add_hub")}
                </button>
              </div>)
            ) : (
              <>
                <ChannelSidebarContainer
                  hubConnected={hubConnected}
                  onRequestRemoveHub={(hubId) => removeHubConfirm.requestRemoveHub(hubId, listedHubs)}
                  onOpenSetupTemplates={() => setShowHubSetupWizard(true)}
                  view={view}
                  soundboardChipsByChannel={soundboardChipsByChannel}
                  whisperReplyBind={whisperReplyBind}
                  onSetWhisperReplyBind={setWhisperReplyBind}
                  channels={shownAway ? [] : channels}
                  users={shownAway ? [] : users}
                  publicKey={publicKey}
                  isAdmin={!shownAway && isAdmin}
                  myRoles={shownAway ? [] : myRoles}
                  collapsedCategories={collapsedCategories}
                  onToggleCategoryCollapsed={toggleCategoryCollapsed}
                  voiceChannelNameHint={voiceChannelNameHint}
                  setVoiceMoveMenu={setVoiceMoveMenu}
                  hubDropdownOpen={hubDropdownOpen}
                  setHubDropdownOpen={setHubDropdownOpen}
                  hideSilenced={hideSilenced}
                  setHideSilenced={setHideSilenced}
                  silencedChannelIds={silencedChannelIds}
                  alliedChannels={shownAway ? [] : alliedChannels}
                  channelTree={shownAway ? [] : channelTree}
                  effectiveNotifyMode={effectiveNotifyMode}
                  clearHubFirstNotify={clearHubFirstNotify}
                  onMarkHubRead={(hubId) => {
                    const hubUrl = hubs.find((h) => h.hub_id === hubId)?.hub_url;
                    for (const channelId of Object.keys(unreadCounts.unreadByChannel[hubId] ?? {})) {
                      clearUnread(hubId, channelId);
                      if (hubUrl) invoke("mark_channel_read", { channelId, hubUrl }).catch(() => {});
                    }
                    clearHubUnread(hubId);
                  }}
                  openHubAdmin={openHubAdmin}
                  openHubAdminInvites={openHubAdminInvites}
                  setShowQuickInvite={setShowQuickInvite}
                  openCreateChannelUnder={openCreateChannelUnder}
                  onChannelContextMenu={openContextMenu}
                  setShowCreateChannel={setShowCreateChannel}
                  setChannelSettingsModal={setChannelSettingsModal}
                  leaveVoiceChannel={leaveVoiceChannel}
                  canMoveMembers={canMoveMembers || canKickVoice}
                  openFriends={openFriends}
                  openVoiceSettings={() => { settingsProfile.setSettingsTab("voice"); void openSettings(); }}
                  onChooseHomeHub={homeHubMissing(identityStatus) ? () => { settingsProfile.setSettingsTab("recovery"); void openSettings(); } : undefined}
                  onDragEnd={handleDragEnd}
                  onSetChannelShown={channelBrowse && !shownAway ? handleSetChannelShown : undefined}
                  onChangeSurveyAnswers={activeHubHasSurvey && activeHubId && !shownAway ? () => setPendingSurveyHubId(activeHubId) : undefined}
                  showWhisperPanel={showWhisperPanel}
                  setShowWhisperPanel={setShowWhisperPanel}
                  voice={voice}
                  video={video}
                  whisper={whisper}
                  soundboard={soundboard}
                  notifyPrefs={notifyPrefs}
                  hubLifecycle={shownAway ? { ...hubLifecycle, activeHubId: shownAway.hub_id, hubs: listedHubs } : hubLifecycle}
                  channelMessages={channelMessages}
                  unreadCounts={unreadCounts}
                  dms={dms}
                />
                {voiceMoveToast && (
                  <VoiceMoveToast
                    channelName={voiceMoveToast.channelName}
                    canRejoin={voiceMoveToast.sourceChannelId !== null}
                    onRejoin={handleRejoinPreviousVoiceChannel}
                    onDismiss={dismissVoiceMoveToast}
                  />
                )}
                {voiceMovePrompt && (
                  <VoiceMovePromptModal
                    channelName={voiceMovePrompt.targetChannelName}
                    onAccept={handleAcceptVoiceMove}
                    onDecline={handleDeclineVoiceMove}
                  />
                )}
                {voiceMoveMenu && (
                  <VoiceMoveMenu
                    displayName={voiceMoveMenu.displayName}
                    position={voiceMoveMenu.position}
                    channels={voiceMoveChannelOptions}
                    onMove={canMoveMembers ? (channelId) => { handleMoveMember(voiceMoveMenu.pubkey, channelId); setVoiceMoveMenu(null); } : undefined}
                    onKick={canKickVoice ? () => handleKickFromVoice(voiceMoveMenu.currentChannelId, voiceMoveMenu.pubkey) : undefined}
                    onClose={() => setVoiceMoveMenu(null)}
                  />
                )}
                {!hubPanel && channelMessages.selectedChannel && (() => {
                  const channelId = channelMessages.selectedChannel.id;
                  const cards = Array.from(activeApps.values()).filter(
                    (e) => e.channel_id === channelId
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
                {hubPanel ? (
                  <main className="content" style={{ overflow: "auto" }}>{hubPanel}</main>
                ) : (
                <ContentAreaContainer
                  messageUnavailable={homeHubMissing(identityStatus) ? t("identity.needs_home_hub") : undefined}
                  cameras={cameras}
                  soundboardChipsByChannel={soundboardChipsByChannel}
                  allianceChannels={alliances.allianceChannels}
                  video={video}
                  view={view}
                  channels={allChannels}
                  users={users}
                  publicKey={publicKey}
                  onBreadcrumbCategoryClick={handleBreadcrumbCategoryClick}
                  selfInvisible={myPresence.status === "invisible"}
                  blockedUsers={blockedUsers}
                  knownDisplayNames={knownDisplayNames}
                  mentionRoles={mentionRoles}
                  canMentionEveryone={canMentionEveryone}
                  myDisplayName={myDisplayName}
                  isAdmin={isAdmin}
                  myRoles={myRoles}
                  memberSidebarHidden={memberSidebarHidden}
                  setMemberSidebarHidden={setMemberSidebarHidden}
                  hideBirthdays={hideBirthdays}
                  openEditDescription={openEditDescription}
                  setUserContextMenu={setUserContextMenu}
                  slashCommands={slashCommands}
                  openImage={openImage}
                  showNotice={showNotice}
                  setError={setError}
                  showHubStreams={showHubStreams}
                  setShowHubStreams={setShowHubStreams}
                  canMoveMembers={canMoveMembers}
                  handleMoveMember={handleMoveMember}
                  voice={voice}
                  hubLifecycle={hubLifecycle}
                  hubConnections={hubConnections}
                  typing={typing}
                  channelMessages={channelMessages}
                  dms={dms}
                  firstNotify={firstNotify}
                  onShowChannel={channelBrowse
                    ? (ch) => void handleSetChannelShown([ch.id], true).catch((e) => showNotice(String(e)))
                    : undefined}
                  savedActions={{
                    isSaved: (messageId) => !!activeHubId && saved.isSaved(activeHubId, messageId),
                    toggleSaved: toggleSaveMessage,
                    remind: (m, at) => { const e = savedEntryFor(m); if (e) saved.remind(e, at); },
                  }}
                />
                )}
              </>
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
                onSearch={(q) => invoke<GlobalSearchResult[]>("search_messages_global", { q })}
                onClose={() => setShowSearchBar(false)}
                onNavigate={(channelId, messageId) => {
                  if (activeHubId) openTarget({ hubId: activeHubId, channelId, messageId });
                  setShowSearchBar(false);
                }}
              />
            )}
          </div>

        {showDisplayNamePrompt && (
          <DisplayNamePrompt
            onSave={saveDisplayName}
            onSkip={() => {
              localStorage.setItem(nameSkipKey, "1");
              setShowDisplayNamePrompt(false);
            }}
          />
        )}

        <AppModals
          removeHubConfirm={removeHubConfirm}
          onOpenHomeHubSettings={() => {
            removeHubConfirm.cancel();
            settingsProfile.setSettingsTab("recovery");
            setShowSettings(true);
          }}
          addHub={{
            ...addHubFlow,
            // A link to a channel is opened, on whichever joined hub shows it.
            handleHubUrlChange: (v) => {
              addHubFlow.handleHubUrlChange(v);
              if (parseHubInput(v)?.target) void routeDeepLinkRef.current(v, hubsRef.current);
            },
          }}
          channelCrud={channelCrud}
          voice={voice}
          hubs={hubs}
          activeHubId={activeHubId}
          channels={channels}
          users={users}
          publicKey={publicKey}
          isAdmin={isAdmin}
          myRoles={myRoles}
          error={error}
          setToast={setToast}
          showNotice={showNotice}
          setShowDiscover={setShowDiscover}
          pendingSurveyHubId={pendingSurveyHubId}
          setPendingSurveyHubId={setPendingSurveyHubId}
          setMyApprovalStatus={setMyApprovalStatus}
          showQuickInvite={showQuickInvite}
          setShowQuickInvite={setShowQuickInvite}
          showFriends={showFriends}
          setShowFriends={setShowFriends}
          startDmWithAndClose={startDmWithAndClose}
          eventComposerChannelId={eventComposerChannelId}
          setEventComposerChannelId={setEventComposerChannelId}
          pollComposerChannelId={pollComposerChannelId}
          setPollComposerChannelId={setPollComposerChannelId}
          createEventForComposer={createEventForComposer}
          createPollForComposer={createPollForComposer}
          contextMenu={contextMenu}
          setContextMenu={setContextMenu}
          effectiveNotifyMode={effectiveNotifyMode}
          setChannelMode={setChannelMode}
          muteUntil={muteUntil}
          showHubSetupWizard={showHubSetupWizard}
          closeHubSetupWizard={closeHubSetupWizard}
          handleHubSetupWizardComplete={handleHubSetupWizardComplete}
          paletteOpen={paletteOpen}
          paletteChannels={allChannels.filter((c) => !c.is_category && canOpenChannel(c))}
          setPaletteOpen={setPaletteOpen}
          onSelectChannel={(channel) => {
            awayHubs.open(null);
            return channelMessages.selectChannel(channel);
          }}
          userContextMenu={userContextMenu}
          setUserContextMenu={setUserContextMenu}
          blockedUsers={blockedUsers}
          refreshMembers={refreshMembers}
          handleUserDm={handleUserDm}
          handleUserAddFriend={handleUserAddFriend}
          toggleBlockUser={toggleBlockUser}
          handleDiscoverJoin={handleDiscoverJoin}
          lightbox={lightbox}
          setLightbox={setLightbox}
          encryptionWarning={encryptionWarning}
          showKeyboardShortcuts={showKeyboardShortcuts}
          keybindings={keybindings.bindings}
          setShowKeyboardShortcuts={setShowKeyboardShortcuts}
        />

      </>
    </div>
    </HubCardContext.Provider>
    </TakenKeysProvider>
  );
}

export default App;
