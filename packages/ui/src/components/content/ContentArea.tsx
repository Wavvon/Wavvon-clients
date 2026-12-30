import type { MemberActivity } from "../../utils/memberActivity";
import React, { useContext, useState, useCallback, useRef, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { HubCardContext } from "../HubCardPopover";
import { WritingOff } from "./WritingOff";
import { canOpenChannel, type Channel } from "@wavvon/core";
import type {
  Hub,
  Message,
  DmMessage,
  Attachment,
  User,
  RoleInfo,
  Conversation,
  ActiveStream,
  Poll,
  HubEmoji,
  RsvpStatus,
  HubEvent,
} from "../../types";
import { UserListGrouped } from "../users/UserListGrouped";
import { UserProfileCard, type UserProfileCardActions } from "../users/UserProfileCard";
import { ScreenShareViewer, type ScreenShareViewerRef } from "../ScreenShareViewer";
import { ErrorBoundary } from "../ErrorBoundary";
import type { PendingFilesState } from "../../hooks/usePendingFiles";
import { ReconnectBanner } from "./ReconnectBanner";
import { ForumView, type ForumActions } from "../forum/ForumView";
import { PollComposer } from "../polls/PollComposer";
import { holds } from "../../utils/holds";
import { withChannelMembers } from "../../utils/channelMembers";
import { pollCardQuestion } from "../../utils/pollCard";
import { POLL_DELETED, POLL_VOTES, withVotes, type PollVotes } from "../../utils/pollVotes";
import { CHANNEL_RESYNC } from "../../utils/resyncMessages";
import { EventsPanel } from "../events/EventsPanel";
import type { CreateEventPayload } from "../events/EventComposer";
import type { EventStagingCapability } from "../events/EventCard";
import { mentionSuggestions as suggestMentions, type MentionRole } from "../../utils/roleMentions";
import { ChannelHeader } from "./ChannelHeader";
import { ChannelComposer } from "./ChannelComposer";
import { ChannelMessageList } from "./ChannelMessageList";
import { VoiceStage, type VoiceStageInfo } from "./VoiceStage";
import type { MessageRowActions } from "./MessageRow";
import type { StickerActions } from "../stickers/stickerActions";
import type { StickerToSend } from "../stickers/chatStickerActions";
import { DmView, type DmItemMessage } from "./DmView";
import { CloseIcon } from "../Icons";
import { FocusTrap } from "../FocusTrap";
import { useCloseOnEscape } from "../../hooks/useCloseOnEscape";
import { useMessageEmojis, type AllianceEmoji } from "../../hooks/useMessageEmojis";
import { useFormerMembersState, FormerMembersContext } from "../../hooks/useFormerMembers";
import { markdownToPlain } from "../../utils/plainText";

interface TypingEntry { name: string; ts: number }

interface SlashCommandEntry {
  command: string;
  description: string;
  app_name: string;
}

interface Props {
  view: "channels" | "dms";
  activeHubId: string | null;
  hubs: Hub[];
  channels: Channel[];
  onBreadcrumbCategoryClick: (categoryId: string) => void;
  selectedChannel: Channel | null;
  selectedConversation: Conversation | null;
  messages: Message[];
  searchResults: Message[] | null;
  searchOpen: boolean;
  searchQuery: string;
  dmMessages: Record<string, DmMessage[]>;
  users: User[];
  /** Everyone who can read the open channel when it is shared in an alliance:
   *  the member list then, and names for people of other hubs. */
  channelMembers?: User[] | null;
  /** What the reader may do in the open channel when it is an ally's; null
   *  when the hub's own roles decide. */
  channelPermissions?: ReadonlySet<string> | null;
  /** What the reader may do in the open channel with its overrides applied;
   *  null while unknown, which takes nothing away. */
  effectivePermissions?: ReadonlySet<string> | null;
  /** The reader is a member of the hub that owns the open channel, and may
   *  write in it only there. */
  memberOfOwner?: boolean;
  /** Why no private message can be sent now (no home hub yet). */
  messageUnavailable?: string;
  publicKey: string | null;
  blockedUsers: Set<string>;
  knownDisplayNames: Set<string>;
  /** Hub roles (`mentions.roles`): offered after `@` and highlighted in messages. */
  mentionRoles?: MentionRole[];
  /** Holds `messages.mention_everyone`: every role and `@everyone` are offered. */
  canMentionEveryone?: boolean;
  myDisplayName: string | null;
  isAdmin: boolean;
  myRoles: RoleInfo[];
  editingMessageId: string | null;
  editingDraft: string;
  replyTarget: Message | null;
  pendingAttachments: Attachment[];
  /** Channel (not DM) attachments, uploaded when the message is sent. Absent without `attachments.stored`. */
  channelFiles?: PendingFilesState;
  stickToBottom: boolean;
  newWhileScrolledUp: number;
  hubConnected: Record<string, boolean>;
  reconnectingHubs: Record<string, boolean>;
  memberSidebarHidden: boolean;
  voiceActiveUsers: Set<string>;
  /** Live connection readout for the channel header, rendered by the app. */
  connectionStatus?: React.ReactNode;
  selfInvisible?: boolean;
  /** Output device for screen-share audio; the system default when unset. */
  mediaOutputDeviceId?: string;
  /** Viewer opt-out from the 🎂 badge (member list + message author rows). */
  hideBirthdays?: boolean;
  inputText: string;
  typingByKey: Record<string, TypingEntry>;
  dmTypingByKey: Record<string, TypingEntry>;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
  messagesEndChannelRef: React.RefObject<HTMLLIElement | null>;
  messagesContainerRef: React.RefObject<HTMLOListElement | null>;
  messageInputRef: React.RefObject<HTMLInputElement | null>;
  onReconnect: () => void | Promise<void>;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onSetReplyTarget: (message: Message | null) => void;
  onSaveEdit: () => void;
  onCancelEdit: () => void;
  onStartEdit: (message: Message) => void;
  onDeleteMessage: (messageId: string) => void;
  onSend: () => void;
  onSendDm: () => void;
  sendingDm?: boolean;
  /** What the open conversation shows about devices; see DmView. */
  dmSecurity?: import("../../identityTypes").DmSecurityState | null;
  onAcceptDmIdentity?: (identityId: string) => void;
  onAcceptDmDevice?: (identityId: string, deviceId: string) => void;
  dmGuardianAnswers?: Record<string, import("../../identityTypes").GuardianAnswer[]>;
  onDmGuardianAnswer?: (inviterId: string, accept: boolean, invitedAt: number) => Promise<void>;
  /** Polls and events in a DM; absent, a DM offers neither. */
  onSendDmItem?: (conversationId: string, item: DmItemMessage) => Promise<void>;
  onSendDmVoice?: (file: File) => Promise<void>;
  onPingTyping: () => void;
  onPingDmTyping: () => void;
  onSetPendingAttachments: (items: Attachment[]) => void;
  onAttachFiles: (files: ArrayLike<File> | null) => void;
  onOpenEditDescription: (channel: Channel) => void;
  /** Shows a channel the member hid (`channels.browse`), offered in its header
   *  when they reach it from a link, a search result or a notification. */
  onShowChannel?: (channel: Channel) => void;
  firstNotifyingMessageId: string | null;
  onClearFirstNotify: () => void;
  /** Where the new-messages divider goes; fixed while the channel is open. */
  firstUnreadId?: string | null;
  /** Mark the open channel read and drop the divider (Esc, or the bar's button). */
  onMarkRead?: () => void;
  onScrollToMessage: (id: string) => void;
  onSetMemberSidebarHidden: (v: boolean) => void;
  onSetSearchOpen: (v: boolean) => void;
  onSetSearchQuery: (v: string) => void;
  onCloseSearch: () => void;
  onJumpToBottom: () => void;
  onMessagesScroll: () => void;
  onSetUserContextMenu: (menu: { x: number; y: number; user: User } | null) => void;
  onSetEditingDraft: (v: string) => void;
  onInputTextChange: (v: string) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onOpenImage: (src: string, alt: string) => void;
  onToast: (msg: string) => void;
  onError: (msg: string) => void;
  slashCommands?: SlashCommandEntry[];
  /** Present only on platforms with an in-chat-column live viewer (web).
   *  Desktop surfaces screen shares through its own always-mounted overlay
   *  instead, so it omits both. */
  activeScreenShares?: ActiveStream[];
  screenShareViewerRef?: React.RefObject<ScreenShareViewerRef | null>;
  onOpenHubStreams: () => void;
  /** Screen shares live on the hub, for the count on the header icon. */
  liveShareCount?: number;
  pinnedMessageIds?: Set<string>;
  onPinToggle?: (messageId: string, isPinned: boolean) => void;
  onStartConversation?: (pubkey: string, name?: string | null) => void;
  /** See dmPeerLabel. */
  dmPeerNames?: Record<string, string>;
  onShowPinned: () => void;
  profileCardActions: UserProfileCardActions;
  /** Hub advertises `members.former`: mark and handle senders who left. */
  formerMembersEnabled?: boolean;

  // Per-app platform wiring (built by the caller; see forumActions/messageRowActions
  // precedent -- packages/ui never imports @platform or Tauri's invoke directly).
  forumActions: ForumActions;
  messageRowActions: MessageRowActions;
  /** Stickers (picker, save, add to a pack). Omitted on a hub that does not
   *  advertise `stickers`, which hides every sticker control. */
  stickerActions?: StickerActions;
  /** Send a recorded voice message to the selected channel. */
  onSendVoice?: (file: File) => Promise<void>;
  loadHubEmojis: () => Promise<HubEmoji[]>;
  /** The alliance the open channel is shared in, whoever owns it. */
  sharedIn: string | null;
  loadAllianceEmojis: (allianceId: string) => Promise<AllianceEmoji[]>;
  loadChannelPolls: (channelId: string) => Promise<Poll[]>;
  loadThreadReplies: (channelId: string, messageId: string) => Promise<Message[]>;
  loadExpandedThreads: (channelId: string) => Set<string>;
  saveExpandedThreads: (channelId: string, ids: Set<string>) => void;
  onComponentInteract: (messageId: string, customId: string, values: string[]) => void;
  onCreatePoll: (channelId: string, question: string, options: string[], id: string) => Promise<Poll>;

  getEvents: (params?: { upcoming?: boolean; limit?: number; channelId?: string }) => Promise<HubEvent[]>;
  deleteEvent: (eventId: string, channelId: string) => Promise<void>;
  rsvpEvent: (eventId: string, status: RsvpStatus, slotId: string | undefined, channelId: string) => Promise<void>;
  createEvent: (payload: CreateEventPayload) => Promise<HubEvent>;
  eventStaging?: EventStagingCapability;
  /** The room a selected voice channel opens to (decisions.md, "Voice lives
   *  in voice channels"), drawn above its chat. */
  voiceStage?: VoiceStageInfo;
  /** Who is in voice or live where, for the member list's status line. */
  memberActivity?: Map<string, MemberActivity>;
}

const NOBODY: User[] = [];

export function ContentArea({
  view, activeHubId, hubs, channels, onBreadcrumbCategoryClick,
  selectedChannel, selectedConversation,
  messages, searchResults, searchOpen, searchQuery,
  dmMessages,
  users: hubUsers, channelMembers, channelPermissions, effectivePermissions, memberOfOwner, messageUnavailable, publicKey, blockedUsers, knownDisplayNames: hubNames, mentionRoles, canMentionEveryone, myDisplayName,
  isAdmin, myRoles, editingMessageId, editingDraft, replyTarget,
  pendingAttachments, channelFiles, stickToBottom, newWhileScrolledUp,
  hubConnected, reconnectingHubs, memberSidebarHidden, voiceActiveUsers, connectionStatus, voiceStage, memberActivity,
  selfInvisible,
  mediaOutputDeviceId,
  hideBirthdays,
  inputText, typingByKey, dmTypingByKey,
  messagesEndRef, messagesEndChannelRef, messagesContainerRef, messageInputRef,
  onReconnect, onToggleReaction, onSetReplyTarget,
  onSaveEdit, onCancelEdit, onStartEdit, onDeleteMessage,
  onSend, onSendDm, sendingDm, dmSecurity, onAcceptDmIdentity, onAcceptDmDevice, dmGuardianAnswers, onDmGuardianAnswer, onSendDmItem, onSendDmVoice,
  onPingTyping, onPingDmTyping,
  onSetPendingAttachments, onAttachFiles,
  onOpenEditDescription, onShowChannel, firstNotifyingMessageId, onClearFirstNotify, firstUnreadId, onMarkRead, onScrollToMessage,
  onSetMemberSidebarHidden, onSetSearchOpen, onSetSearchQuery, onCloseSearch,
  onJumpToBottom, onMessagesScroll,
  onSetUserContextMenu, onSetEditingDraft, onInputTextChange, onKeyDown,
  onOpenImage, onToast, onError,
  slashCommands = [],
  activeScreenShares = [], screenShareViewerRef,
  onOpenHubStreams,
  liveShareCount,
  pinnedMessageIds = new Set<string>(),
  onPinToggle,
  onStartConversation,
  dmPeerNames,
  onShowPinned,
  profileCardActions, formerMembersEnabled,
  forumActions, messageRowActions, stickerActions, onSendVoice,
  loadHubEmojis, sharedIn, loadAllianceEmojis, loadChannelPolls, loadThreadReplies,
  loadExpandedThreads, saveExpandedThreads,
  onComponentInteract, onCreatePoll,
  getEvents, deleteEvent, rsvpEvent, createEvent, eventStaging,
}: Props) {
  const { t } = useTranslation();
  const users = useMemo(() => withChannelMembers(hubUsers, channelMembers), [hubUsers, channelMembers]);
  const knownDisplayNames = useMemo(() => {
    if (users === hubUsers) return hubNames;
    return new Set([...hubNames, ...users.flatMap((u) => (u.display_name ? [u.display_name] : []))]);
  }, [users, hubUsers, hubNames]);
  // Who is gone from a hub is that hub's to say: an allied channel is asked
  // about on its own, once its people are known.
  const alliedId = selectedChannel?.allied ? selectedChannel.id : null;
  const formerMembers = useFormerMembersState({
    enabled: !!formerMembersEnabled && (!alliedId || !!channelMembers),
    hubId: alliedId ? `${activeHubId}/${alliedId}` : activeHubId,
    users,
    getProfile: (pubkey) => profileCardActions.getUserProfile(pubkey, selectedChannel?.id),
  });

  const [slashSuggestions, setSlashSuggestions] = useState<SlashCommandEntry[]>([]);
  const [slashSelectedIdx, setSlashSelectedIdx] = useState(0);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionSelectedIdx, setMentionSelectedIdx] = useState(0);
  const [focusedMessageIndex, setFocusedMessageIndex] = useState<number>(-1);
  const messageRowRefs = useRef<(HTMLLIElement | null)[]>([]);
  const isComposing = useRef(false);

  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const announceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingAnnouncementsRef = useRef<string[]>([]);
  const [profileCardPubkey, setProfileCardPubkey] = useState<string | null>(null);
  const [showPollComposer, setShowPollComposer] = useState(false);
  const [channelPolls, setChannelPolls] = useState<Poll[]>([]);
  const [showEventsModal, setShowEventsModal] = useState(false);
  useCloseOnEscape(() => setShowEventsModal(false), showEventsModal);

  const [expandedThreads, setExpandedThreads] = useState<Set<string>>(() =>
    selectedChannel ? loadExpandedThreads(selectedChannel.id) : new Set()
  );
  const [threadReplies, setThreadReplies] = useState<Record<string, Message[]>>({});

  useEffect(() => {
    setExpandedThreads(selectedChannel ? loadExpandedThreads(selectedChannel.id) : new Set());
    setThreadReplies({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedChannel?.id]);

  useEffect(() => setChannelPolls([]), [selectedChannel?.id]);
  // A new poll's card arrives as a message; its options come from the list.
  const [resyncs, setResyncs] = useState(0);
  useEffect(() => {
    const id = selectedChannel?.id;
    const onResync = (e: Event) => { if ((e as CustomEvent<string>).detail === id) setResyncs((n) => n + 1); };
    window.addEventListener(CHANNEL_RESYNC, onResync);
    return () => window.removeEventListener(CHANNEL_RESYNC, onResync);
  }, [selectedChannel?.id]);
  const pollCards = messages.filter((m) => pollCardQuestion(m.content) !== null).length;
  useEffect(() => {
    if (!selectedChannel || pollCards === 0) return;
    let live = true;
    loadChannelPolls(selectedChannel.id).then((polls) => { if (live) setChannelPolls(polls); }).catch(() => {});
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedChannel?.id, pollCards, resyncs]);
  useEffect(() => {
    const onVotes = (e: Event) => {
      const votes = (e as CustomEvent<PollVotes>).detail;
      setChannelPolls((prev) => prev.map((p) => withVotes(p, votes)));
    };
    const onDeleted = (e: Event) => {
      const { poll_id } = (e as CustomEvent<{ poll_id: string }>).detail;
      setChannelPolls((prev) => prev.filter((p) => p.id !== poll_id));
    };
    window.addEventListener(POLL_VOTES, onVotes);
    window.addEventListener(POLL_DELETED, onDeleted);
    return () => {
      window.removeEventListener(POLL_VOTES, onVotes);
      window.removeEventListener(POLL_DELETED, onDeleted);
    };
  }, []);

  const emojisOf = useMessageEmojis({
    activeHubId, channelId: selectedChannel?.id ?? null, allianceId: sharedIn, members: channelMembers, loadHubEmojis, loadAllianceEmojis,
  });

  async function toggleThread(messageId: string) {
    if (expandedThreads.has(messageId)) {
      const next = new Set(expandedThreads);
      next.delete(messageId);
      setExpandedThreads(next);
      if (selectedChannel) saveExpandedThreads(selectedChannel.id, next);
      return;
    }
    if (!selectedChannel) return;
    try {
      const replies = await loadThreadReplies(selectedChannel.id, messageId);
      setThreadReplies((prev) => ({ ...prev, [messageId]: replies }));
      const next = new Set(expandedThreads);
      next.add(messageId);
      setExpandedThreads(next);
      saveExpandedThreads(selectedChannel.id, next);
    } catch { /* silently fail */ }
  }

  useEffect(() => {
    if (document.hidden) return;
    const latestMsg = messages[messages.length - 1];
    if (!latestMsg) return;
    pendingAnnouncementsRef.current.push(
      t("message.announce", { name: latestMsg.sender_name ?? t("message.unknown_sender"), text: markdownToPlain(latestMsg.content) }),
    );
    if (announceTimerRef.current) return;
    announceTimerRef.current = setTimeout(() => {
      const batch = pendingAnnouncementsRef.current.splice(0);
      if (batch.length === 1) {
        setLiveAnnouncement(batch[0]);
      } else {
        setLiveAnnouncement(t("message.count.new_messages", { count: batch.length }));
      }
      announceTimerRef.current = null;
    }, 2000);
  }, [messages, t]);

  function handleMessageKeyDown(e: React.KeyboardEvent<HTMLLIElement>, index: number, displayedMessages: Message[]) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = Math.min(index + 1, displayedMessages.length - 1);
      setFocusedMessageIndex(next);
      messageRowRefs.current[next]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const prev = Math.max(index - 1, 0);
      setFocusedMessageIndex(prev);
      messageRowRefs.current[prev]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setFocusedMessageIndex(-1);
      messageInputRef.current?.focus();
    }
  }

  function handleAuthorClick(pubkey: string) {
    setProfileCardPubkey(pubkey);
  }

  // Same member menu the sidebar member list opens on right-click. The
  // sender may have left the hub since posting, so fall back to a minimal
  // stand-in User built from the message's own denormalised sender fields.
  function handleAuthorContextMenu(e: React.MouseEvent, pubkey: string, fallbackName: string | null) {
    e.preventDefault();
    const user = users.find((u) => u.public_key === pubkey) ?? {
      public_key: pubkey,
      display_name: fallbackName,
      avatar: null,
      online: false,
      group_role: null,
      name_color: null,
      former: formerMembers.isFormer(pubkey),
    };
    onSetUserContextMenu({ x: e.clientX, y: e.clientY, user });
  }

  function handleSlashInputChange(value: string) {
    onInputTextChange(value);
    if (value.startsWith("/") && !value.includes(" ")) {
      const prefix = value.slice(1).toLowerCase();
      const matches = slashCommands.filter((s) =>
        s.command.toLowerCase().startsWith(prefix)
      );
      setSlashSuggestions(matches);
      setSlashSelectedIdx(0);
    } else {
      setSlashSuggestions([]);
    }

    const mentionMatch = /@([^\s@]*)$/.exec(value);
    if (mentionMatch) {
      setMentionQuery(mentionMatch[1].toLowerCase());
      setMentionSelectedIdx(0);
    } else {
      setMentionQuery(null);
    }
  }

  const mentionSuggestions = useMemo(
    () => (mentionQuery === null ? [] : suggestMentions(mentionQuery, users, mentionRoles ?? [], !!canMentionEveryone)),
    [mentionQuery, users, mentionRoles, canMentionEveryone],
  );

  function fillMention(displayName: string) {
    const next = inputText.replace(/@([^\s@]*)$/, `@${displayName} `);
    onInputTextChange(next);
    setMentionQuery(null);
  }

  function fillSlashCommand(command: string) {
    onInputTextChange("/" + command + " ");
    setSlashSuggestions([]);
    setSlashSelectedIdx(0);
  }

  function handleSlashKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (mentionSuggestions.length > 0 && mentionQuery !== null) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setMentionSelectedIdx((i) => (i + 1) % mentionSuggestions.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setMentionSelectedIdx((i) => (i - 1 + mentionSuggestions.length) % mentionSuggestions.length);
        return;
      }
      if (e.key === "Tab" || e.key === "Enter") {
        e.preventDefault();
        const s = mentionSuggestions[mentionSelectedIdx];
        if (s) fillMention(s.name);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setMentionQuery(null);
        return;
      }
    }
    if (slashSuggestions.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSlashSelectedIdx((i) => (i + 1) % slashSuggestions.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSlashSelectedIdx((i) => (i - 1 + slashSuggestions.length) % slashSuggestions.length);
        return;
      }
      if (e.key === "Tab" || e.key === "Enter") {
        e.preventDefault();
        fillSlashCommand(slashSuggestions[slashSelectedIdx].command);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setSlashSuggestions([]);
        return;
      }
    }
    if (e.key === "Escape" && replyTarget) {
      e.preventDefault();
      onSetReplyTarget(null);
      return;
    }
    onKeyDown(e);
  }

  const hubCard = useContext(HubCardContext);
  const activeHub = hubs.find((h) => h.hub_id === activeHubId);
  const cardUser = profileCardPubkey ? users.find((u) => u.public_key === profileCardPubkey) : undefined;
  const cardHub = cardUser?.hub_public_key && cardUser.hub_public_key !== activeHubId ? cardUser.hub_name : null;
  const can = (permission: string) => (channelPermissions ? channelPermissions.has(permission) : holds(myRoles, permission));
  const may = (permission: string) => effectivePermissions?.has(permission) ?? true;
  const closedNotice = selectedChannel?.allied && !canOpenChannel(selectedChannel)
    ? t(selectedChannel.allied.unreachable ? "alliance.view.owner_unreachable" : selectedChannel.allied.banned ? "alliance.channel.banned" : "alliance.channel.not_accessible", { hub: selectedChannel.allied.hub_name })
    : null;

  const unreachableReason = closedNotice && t("alliance.channel.unreachable", { hub: selectedChannel!.allied!.hub_name });
  const owner = selectedChannel?.allied;
  const atOwnerReason = owner && memberOfOwner ? t("alliance.channel.write_there", { hub: owner.hub_name }) : null;
  const ownerUrl = channelMembers?.find((m) => m.hub_public_key === owner?.hub_public_key)?.hub_url?.replace(/\/+$/, "");
  const writingOff = view === "channels" ? unreachableReason ?? atOwnerReason ?? undefined : undefined;
  const atOwnerNote = !closedNotice && atOwnerReason && (
    <p className="muted alliance-unreachable-note" role="status">
      {atOwnerReason}{" "}
      {ownerUrl && hubCard && (
        <button type="button" className="btn-small" onClick={() => (hubCard.isJoined(ownerUrl) ? hubCard.open(ownerUrl) : hubCard.join(ownerUrl))}>
          {t("alliance.channel.open_there", { hub: owner!.hub_name })}
        </button>
      )}
    </p>
  );
  const noWriting = writingOff ?? (may("messages.send") ? undefined : t("composer.no_permission"));

  const eventsPanel = selectedChannel && (
    <EventsPanel
      channelId={selectedChannel.id}
      myPubkey={publicKey}
      canManage={(e) => can("events.manage") || e.creator_pubkey === publicKey}
      canCreate={can("events.create")}
      canHubWide={!selectedChannel.allied && can("events.create")}
      channels={channels}
      getEvents={getEvents}
      deleteEvent={deleteEvent}
      rsvpEvent={rsvpEvent}
      createEvent={createEvent}
      advancedFieldsSupported
      staging={selectedChannel.allied ? undefined : eventStaging}
      onClose={() => setShowEventsModal(false)}
    />
  );

  return (
    <WritingOff.Provider value={writingOff}>
    <FormerMembersContext.Provider value={formerMembers}>
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        aria-relevant="additions"
        className="sr-only"
      >
        {liveAnnouncement}
      </div>
      <main className="content">
        {activeHubId && hubConnected[activeHubId] === false && (
          <ReconnectBanner
            reconnecting={!!reconnectingHubs[activeHubId]}
            onReconnect={onReconnect}
          />
        )}

        {view === "dms" ? (
          selectedConversation ? (
            <DmView
              selectedConversation={selectedConversation}
              dmMessages={dmMessages}
              publicKey={publicKey}
              blockedUsers={blockedUsers}
              users={users}
              peerNames={dmPeerNames}
              knownDisplayNames={knownDisplayNames}
              myDisplayName={myDisplayName}
              pendingAttachments={pendingAttachments}
              inputText={inputText}
              dmTypingByKey={dmTypingByKey}
              messagesEndRef={messagesEndRef}
              onSetPendingAttachments={onSetPendingAttachments}
              onAttachFiles={onAttachFiles}
              onInputTextChange={onInputTextChange}
              onPingDmTyping={onPingDmTyping}
              onSendDm={onSendDm}
              sending={sendingDm}
              onOpenImage={onOpenImage}
              security={dmSecurity}
              onAcceptIdentity={onAcceptDmIdentity}
              onAcceptDevice={onAcceptDmDevice}
              guardianAnswers={dmGuardianAnswers}
              onGuardianAnswer={onDmGuardianAnswer}
              onSendItem={onSendDmItem}
              stickers={stickerActions}
              onStickerError={onError}
              onSendVoice={onSendDmVoice}
              onVoiceError={onError}
            />
          ) : (
            <div className="no-channel"><p>{t("dm.no_selection")}</p></div>
          )
        ) : closedNotice && (selectedChannel?.channel_type !== "text" || !selectedChannel.allied?.accessible) ? (
          <div className="no-channel"><p role="status">{closedNotice}</p></div>
        ) : selectedChannel && selectedChannel.channel_type === "forum" ? (
          <>
          {atOwnerNote}
          <ForumView
            key={selectedChannel.id}
            channelId={selectedChannel.id}
            channelName={selectedChannel.name}
            channelDescription={selectedChannel.description}
            can={(p) => (p === "messages.send" ? may(p) : p === "forum.posts.create" && effectivePermissions ? effectivePermissions.has(p) : can(p))}
            myPubkey={publicKey}
            isAdmin={isAdmin && !selectedChannel.allied}
            actions={forumActions}
            forumRequireTag={selectedChannel.forum_require_tag ?? false}
            users={users}
            hubUrl={activeHub?.hub_url}
            canAttach={!!channelFiles}
          />
          </>
        ) : selectedChannel ? (
          <div className={`chat-column${selectedChannel.channel_type === "voice" && voiceStage ? " voice" : ""}`}>
            {!(selectedChannel.channel_type === "voice" && voiceStage) && <ChannelHeader
              connectionStatus={connectionStatus}
              selectedChannel={selectedChannel}
              channels={channels}
              memberSidebarHidden={memberSidebarHidden}
              searchOpen={searchOpen}
              searchQuery={searchQuery}
              searchResults={searchResults}
              canEditDescription={!selectedChannel.allied && can("channels.manage")}
              onShowPinned={onShowPinned}
              onToggleSearch={() => searchOpen ? onCloseSearch() : onSetSearchOpen(true)}
              onCloseSearch={onCloseSearch}
              onSetSearchQuery={onSetSearchQuery}
              onToggleMemberSidebar={() => onSetMemberSidebarHidden(!memberSidebarHidden)}
              onOpenEditDescription={onOpenEditDescription}
              onShowChannel={onShowChannel && selectedChannel.shown === false
                ? () => onShowChannel(selectedChannel)
                : undefined}
              onOpenHubStreams={onOpenHubStreams}
              liveShareCount={liveShareCount}
              onBreadcrumbCategoryClick={onBreadcrumbCategoryClick}
              onOpenEvents={() => setShowEventsModal(true)}
            />}
            {selectedChannel.channel_type === "voice" && voiceStage ? (
              // A voice room is people and media only: no messages, composer or
              // text-channel header. Its events (raids anchor their squad rooms
              // here) open in a dialog from the room bar.
              <>
              <VoiceStage
                {...voiceStage}
                joinUnavailable={may("voice.join") ? undefined : t("voice.join.no_permission")}
                roomName={selectedChannel.name}
                connectionStatus={connectionStatus}
                onOpenEvents={() => setShowEventsModal(true)}
                onOpenHubStreams={onOpenHubStreams}
                liveShareCount={liveShareCount}
              >
                {activeScreenShares.length > 0 && screenShareViewerRef && (
                  <ErrorBoundary fallback={<p className="muted">{t("error.generic")}</p>}>
                    <ScreenShareViewer ref={screenShareViewerRef} streams={activeScreenShares} mediaOutputDeviceId={mediaOutputDeviceId} onStopWatch={voiceStage.live?.onClose} />
                  </ErrorBoundary>
                )}
              </VoiceStage>
              </>
            ) : (<>
            {activeScreenShares.length > 0 && screenShareViewerRef && (
              <ErrorBoundary fallback={<p className="muted">{t("error.generic")}</p>}>
                <ScreenShareViewer
                  ref={screenShareViewerRef}
                  streams={activeScreenShares}
                  mediaOutputDeviceId={mediaOutputDeviceId}
                />
              </ErrorBoundary>
            )}

            <>
            <ChannelMessageList
              key={selectedChannel.id}
              selectedChannelName={selectedChannel.name}
              selectedChannelDescription={selectedChannel.description}
              messages={messages}
              searchResults={searchResults}
              blockedUsers={blockedUsers}
              publicKey={publicKey}
              myDisplayName={myDisplayName}
              users={users}
              knownDisplayNames={knownDisplayNames}
              mentionRoles={mentionRoles}
              editingMessageId={editingMessageId}
              editingDraft={editingDraft}
              focusedMessageIndex={focusedMessageIndex}
              expandedThreads={expandedThreads}
              threadReplies={threadReplies}
              hubs={hubs}
              activeHubId={activeHubId}
              can={can}
              pinnedMessageIds={pinnedMessageIds}
              sessionHubUrl={activeHub?.hub_url ?? null}
              hideBirthdays={hideBirthdays}
              emojisOf={emojisOf}
              ownerAllianceId={selectedChannel.allied?.alliance_id}
              hubBaseUrl={activeHub?.hub_url}
              actions={messageRowActions}
              stickerActions={stickerActions}
              stickToBottom={stickToBottom}
              newWhileScrolledUp={newWhileScrolledUp}
              firstNotifyingMessageId={firstNotifyingMessageId}
              typingByKey={typingByKey}
              messagesContainerRef={messagesContainerRef}
              messagesEndChannelRef={messagesEndChannelRef}
              messageRowRefs={messageRowRefs}
              channelPolls={channelPolls}
              onPollUpdate={(poll) => setChannelPolls((prev) => prev.map((p) => p.id === poll.id ? poll : p))}
              onPollDelete={(pollId) => setChannelPolls((prev) => prev.filter((p) => p.id !== pollId))}
              onToggleReaction={onToggleReaction}
              onSetReplyTarget={onSetReplyTarget}
              onSaveEdit={onSaveEdit}
              onCancelEdit={onCancelEdit}
              onStartEdit={onStartEdit}
              editDisabledReason={noWriting}
              onDeleteMessage={onDeleteMessage}
              onSetEditingDraft={onSetEditingDraft}
              onScrollToMessage={onScrollToMessage}
              onToast={onToast}
              onError={onError}
              onToggleThread={toggleThread}
              onOpenImage={onOpenImage}
              onAuthorClick={handleAuthorClick}
              onAuthorContextMenu={handleAuthorContextMenu}
              onPinToggle={onPinToggle}
              onMessagesScroll={onMessagesScroll}
              onJumpToBottom={onJumpToBottom}
              onClearFirstNotify={onClearFirstNotify}
              firstUnreadId={firstUnreadId}
              onMarkRead={onMarkRead}
              onMessageKeyDown={handleMessageKeyDown}
              onComponentInteract={onComponentInteract}
            />
            {closedNotice && <p className="muted alliance-unreachable-note" role="status">{closedNotice}</p>}
            {atOwnerNote}
            <ChannelComposer
              disabledReason={noWriting}
              channelName={selectedChannel.name}
              activeHubUrl={activeHub?.hub_url}
              inputText={inputText}
              replyTarget={replyTarget}
              files={channelFiles}
              users={users}
              slashSuggestions={slashSuggestions}
              slashSelectedIdx={slashSelectedIdx}
              mentionSuggestions={mentionSuggestions}
              mentionSelectedIdx={mentionSelectedIdx}
              mentionQuery={mentionQuery}
              isComposing={isComposing}
              messageInputRef={messageInputRef}
              loadHubEmojis={loadHubEmojis}
              onInputTextChange={handleSlashInputChange}
              onKeyDown={handleSlashKeyDown}
              onSend={onSend}
              onPingTyping={onPingTyping}
              onSetReplyTarget={onSetReplyTarget}
              onFillMention={fillMention}
              onFillSlashCommand={fillSlashCommand}
              onShowPollComposer={() => setShowPollComposer(true)}
              stickers={stickerActions ? { channelId: selectedChannel.id, actions: stickerActions, onError } : undefined}
              onSendVoice={onSendVoice}
              onVoiceError={onError}
            /></>
            </>)}
          </div>
        ) : (
          <div className="no-channel"><p>{t("channel.no_selection")}</p></div>
        )}
      </main>

      {/* In a voice room the audience is the member list. */}
      {view === "channels" && !memberSidebarHidden && selectedChannel?.channel_type !== "voice" && (
        <aside className="user-list-sidebar" aria-label={t("member.list.title")}>
          {/* Narrow screens only: there the list is a sheet over the header
              button that would otherwise close it. */}
          <button type="button" className="btn-icon-header user-list-close" onClick={() => onSetMemberSidebarHidden(true)} aria-label={t("content.members.hide")} title={t("content.members.hide")}>
            <CloseIcon />
          </button>
          <UserListGrouped
            users={(selectedChannel && channelMembers) || (selectedChannel?.allied && !selectedChannel.allied.accessible ? NOBODY : hubUsers)}
            speaking={voiceActiveUsers}
            activity={memberActivity}
            myPubkey={publicKey}
            selfInvisible={selfInvisible}
            hideBirthdays={hideBirthdays}
            onUserClick={(pubkey) => handleAuthorClick(pubkey)}
            onContextMenu={(e, u) => {
              e.preventDefault();
              onSetUserContextMenu({ x: e.clientX, y: e.clientY, user: u });
            }}
          />
        </aside>
      )}

      {profileCardPubkey && (
        <UserProfileCard
          pubkey={profileCardPubkey}
          myPubkey={publicKey}
          activeHubId={activeHubId}
          actions={profileCardActions}
          channelId={view === "channels" ? selectedChannel?.id : undefined}
          fromHub={cardHub}
          allianceRole={channelMembers?.find((m) => m.public_key === profileCardPubkey)?.group_role}
          memberName={(pk) => users.find((u) => u.public_key === pk)?.display_name ?? null}
          messageUnavailable={messageUnavailable}
          onClose={() => setProfileCardPubkey(null)}
          onStartConversation={onStartConversation ? (pubkey) => {
            setProfileCardPubkey(null);
            onStartConversation(pubkey, users.find((u) => u.public_key === pubkey)?.display_name);
          } : undefined}
        />
      )}

      {showPollComposer && selectedChannel && (
        <PollComposer
          channelId={selectedChannel.id}
          onCreatePoll={onCreatePoll}
          onCreated={(poll) => {
            setChannelPolls((prev) => [...prev, poll]);
            setShowPollComposer(false);
          }}
          onClose={() => setShowPollComposer(false)}
        />
      )}

      {showEventsModal && (
        <div
          className="modal-overlay"
          onClick={() => setShowEventsModal(false)}
          role="dialog"
          aria-modal="true"
          aria-label={t("events.panel.title")}
        >
          <FocusTrap>
            <div className="modal" style={{ maxWidth: 640, width: "100%", padding: 0 }} onClick={(e) => e.stopPropagation()}>
              {eventsPanel}
            </div>
          </FocusTrap>
        </div>
      )}
    </FormerMembersContext.Provider>
    </WritingOff.Provider>
  );
}
