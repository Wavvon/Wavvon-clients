import type { GuardianAnswer } from "@wavvon/ui";
import { FORUM_CHANGED, holds, POLL_DELETED, POLL_VOTES, type MentionRole, type PollVotes } from "@wavvon/ui";
import { useHubTrust } from "../hooks/useHubTrust";
import { noteAppJoin, pollOptionsOf } from "@wavvon/core";
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useConnectionStats } from "../hooks/useConnectionStats";
import { uploadAttachment } from "../utils/uploadAttachment";
import type React from "react";
import type {
  Channel,
  Hub,
  Message,
  DmMessage,
  Attachment,
  User,
  RoleInfo,
  RoleCategory,
  Conversation,
  AllianceSharedChannel,
  VoiceParticipant,
  LinkPreview,
  AppProfile,
  PostSummary,
  PostDetail,
  ReplyView,
  ForumTagDef,
  UserProfile,
} from "../types";
import {
  ConnectionStatus,
  forumPage,
  ContentArea as SharedContentArea,
  type VoiceStageInfo,
  type MemberActivity,
  type ForumActions,
  type MessageRowActions,
  type UserProfileCardActions,
  type EventStagingCapability,
  type CreateEventPayload,
  type HubEmoji,
  type Poll,
  type HubEvent,
  type RsvpStatus,
  type EventMoveAssignment,
  type EventRsvp,
  type PinnedMessageEntry,
  type StickerActions,
  PinnedMessagesModal,
} from "@wavvon/ui";
import type { AllianceChatActions, AlliancePeopleActions, DmItemMessage, AllianceScrollback, DmSecurityState, PendingFilesState, StickerToSend } from "@wavvon/ui";
import { absoluteCrest, withProgramNames } from "@wavvon/ui";

function domainOf(url: string): string {
  try { return new URL(url).hostname; } catch { return url; }
}

// Reply-thread pagination (the old desktop forum_get_post_replies command)
// is dropped here -- the hub never registered a GET route for
// /channels/:cid/posts/:pid/replies, so that command 404'd already.
const forumActions: ForumActions = {
  listPosts: async (channelId, cursor, tagId) =>
    forumPage(await invoke<PostSummary[]>("forum_list_posts", { channelId, cursor, tagId })),
  getPost: (channelId, postId, after) => invoke<PostDetail>("forum_get_post", { channelId, postId, after }),
  createPost: (channelId, title, body, id, tagIds, attachmentIds) =>
    invoke<{ id: string }>("forum_create_post", { id, channelId, title, body, tagIds, attachmentIds }),
  createReply: (channelId, postId, body, id, replyToId, attachmentIds) =>
    invoke<{ id: string }>("forum_create_reply", { id, channelId, postId, body, replyToId, attachmentIds }),
  uploadAttachment: (channelId, file) => uploadAttachment(channelId, file),
  editPost: (channelId, postId, title, body, tagIds) =>
    invoke<void>("forum_edit_post", { channelId, postId, title, body, tagIds }),
  deletePost: (channelId, postId) => invoke<void>("forum_delete_post", { channelId, postId }),
  editReply: (channelId, postId, replyId, body) =>
    invoke<void>("forum_edit_reply", { channelId, postId, replyId, body }),
  deleteReply: (channelId, postId, replyId) => invoke<void>("forum_delete_reply", { channelId, postId, replyId }),
  pinPost: (channelId, postId, pin) => invoke<void>("forum_pin_post", { channelId, postId, pin }),
  lockPost: (channelId, postId, lock) => invoke<void>("forum_lock_post", { channelId, postId, lock }),
  markPostRead: (channelId, postId) => invoke<void>("mark_post_read", { channelId, postId }),
  addPostReaction: (channelId, postId, emoji) =>
    invoke<void>("forum_add_post_reaction", { channelId, postId, emoji }),
  removePostReaction: (channelId, postId, emoji) =>
    invoke<void>("forum_remove_post_reaction", { channelId, postId, emoji }),
  addReplyReaction: (channelId, postId, replyId, emoji) =>
    invoke<void>("forum_add_reply_reaction", { channelId, postId, replyId, emoji }),
  removeReplyReaction: (channelId, postId, replyId, emoji) =>
    invoke<void>("forum_remove_reply_reaction", { channelId, postId, replyId, emoji }),
  listTags: (channelId) => invoke<ForumTagDef[]>("forum_list_tags", { channelId }),
  createTag: (channelId, label, color, position) =>
    invoke<ForumTagDef>("forum_create_tag", { channelId, label, color: color ?? null, position: position ?? null }),
  editTag: (tagId, updates) =>
    invoke<ForumTagDef>("forum_edit_tag", {
      tagId,
      label: updates.label ?? null,
      color: updates.color ?? null,
      position: updates.position ?? null,
    }),
  deleteTag: (tagId) => invoke<void>("forum_delete_tag", { tagId }),
  listAlliancePosts: async (allianceId, channelId, cursor, tagId) =>
    forumPage(await invoke<PostSummary[]>("alliance_forum_list_posts", { allianceId, channelId, cursor, tagId })),
  getAlliancePost: (allianceId, channelId, postId, after) =>
    invoke<PostDetail>("alliance_forum_get_post", { allianceId, channelId, postId, after }),
  createAlliancePost: (allianceId, channelId, title, body, id) =>
    invoke<{ id: string }>("alliance_forum_create_post", { id, allianceId, channelId, title, body }),
  createAllianceReply: (allianceId, channelId, postId, body, id, replyToId) =>
    invoke<ReplyView>("alliance_forum_create_reply", { id, allianceId, channelId, postId, body, replyToId }),
  reactAlliance: (allianceId, channelId, postId, replyId, emoji, add) =>
    invoke<void>("alliance_forum_react", { allianceId, channelId, postId, replyId, emoji, add }),
};

interface SelectedAllianceChannel {
  alliance_id: string;
  alliance_name: string;
  channel: AllianceSharedChannel;
}

interface TypingEntry { name: string; ts: number }

interface SlashCommandEntry {
  command: string;
  description: string;
  app_name: string;
}

interface Props {
  onBreadcrumbCategoryClick: (categoryId: string) => void;
  view: "channels" | "dms";
  activeHubId: string | null;
  hubs: Hub[];
  channels: Channel[];
  selectedChannel: Channel | null;
  selectedConversation: Conversation | null;
  selectedAllianceChannel: SelectedAllianceChannel | null;
  messages: Message[];
  searchResults: Message[] | null;
  searchOpen: boolean;
  searchQuery: string;
  dmMessages: Record<string, DmMessage[]>;
  allianceMessages: Message[];
  allianceScrollback: AllianceScrollback;
  allianceReadRefused?: boolean;
  users: User[];
  publicKey: string | null;
  blockedUsers: Set<string>;
  knownDisplayNames: Set<string>;
  mentionRoles?: MentionRole[];
  canMentionEveryone?: boolean;
  myDisplayName: string | null;
  isAdmin: boolean;
  myRoles: RoleInfo[];
  editingMessageId: string | null;
  editingDraft: string;
  replyTarget: Message | null;
  pendingAttachments: Attachment[];
  channelFiles?: PendingFilesState;
  stickToBottom: boolean;
  newWhileScrolledUp: number;
  hubConnected: Record<string, boolean>;
  reconnectingHubs: Record<string, boolean>;
  memberSidebarHidden: boolean;
  voiceActiveUsers: Set<string>;
  voiceStage?: VoiceStageInfo;
  memberActivity?: Map<string, MemberActivity>;
  hideBirthdays?: boolean;
  formerMembersEnabled?: boolean;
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
  dmSecurity?: DmSecurityState | null;
  onAcceptDmIdentity?: (identityId: string) => void;
  onAcceptDmDevice?: (identityId: string, deviceId: string) => void;
  dmGuardianAnswers?: Record<string, GuardianAnswer[]>;
  onDmGuardianAnswer?: (inviterId: string, accept: boolean, invitedAt: number) => Promise<void>;
  onSendDmItem?: (conversationId: string, item: DmItemMessage) => Promise<void>;
  onSendDmVoice?: (file: File) => Promise<void>;
  allianceFiles?: PendingFilesState;
  onSendAllianceVoice?: (file: File) => Promise<void>;
  onSendAllianceSticker?: (sticker: StickerToSend) => Promise<void>;
  onDmAddPeople?: (pubkeys: string[]) => void;
  onDmLeaveGroup?: () => void;
  onSendAllianceMessage: () => void;
  onPingTyping: () => void;
  onPingDmTyping: () => void;
  onSetPendingAttachments: (items: Attachment[]) => void;
  onAttachFiles: (files: FileList | null) => void;
  onOpenEditDescription: (channel: Channel) => void;
  /** Shows a channel the member hid; present on hubs with `channels.browse`. */
  onShowChannel?: (channel: Channel) => void;
  firstNotifyingMessageId: string | null;
  onClearFirstNotify: () => void;
  firstUnreadId: string | null;
  onMarkRead: () => void;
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
  onOpenHubStreams: () => void;
  liveShareCount?: number;
  voicePartByChannel: Record<string, VoiceParticipant[]>;
  canMoveMembers: boolean;
  onMoveMember: (targetPubkey: string, targetChannelId: string, eventId?: string) => void;
  onStartConversation?: (pubkey: string, via?: { hubUrl: string; identityId: string; displayName?: string | null }, name?: string | null) => void;
  dmPeerNames?: Record<string, string>;
  mediaOutputDeviceId?: string;
  /** Your own row reads Invisible rather than offline. */
  selfInvisible?: boolean;
  allianceForumReactions?: boolean;
  alliancePeopleActions?: AlliancePeopleActions;
  allianceChatActions?: AllianceChatActions;
  stickerActions?: StickerActions;
  onSendVoice?: (file: File) => Promise<void>;
  /** Absent on a hub without `channels.markunread`. */
  markUnread?: (message: Message) => Promise<void>;
  savedActions: Pick<MessageRowActions, "isSaved" | "toggleSaved" | "remind">;
}

export function ContentArea(props: Props) {
  const {
    hubs, activeHubId, channels, users, selectedChannel, isAdmin, myRoles,
    voicePartByChannel, canMoveMembers, onMoveMember, onScrollToMessage,
  } = props;
  const [showPinned, setShowPinned] = useState(false);
  const [pinsVersion, setPinsVersion] = useState(0);
  // The shared forum list reloads on this window event, as on web, and only
  // for the open hub: channel ids are per hub, so another hub's change could
  // name the same id (#1000).
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void listen<{ hub_id: string; channel_id: string }>("forum-event", (event) => {
      if (event.payload.hub_id !== activeHubId) return;
      window.dispatchEvent(new CustomEvent(FORUM_CHANGED, { detail: event.payload.channel_id }));
    }).then((fn) => { if (cancelled) fn(); else unlisten = fn; });
    return () => { cancelled = true; unlisten?.(); };
  }, [activeHubId]);
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void listen<PollVotes & { hub_id: string }>("poll-vote-updated", (event) => {
      if (event.payload.hub_id !== activeHubId) return;
      window.dispatchEvent(new CustomEvent(POLL_VOTES, { detail: event.payload }));
    }).then((fn) => { if (cancelled) fn(); else unlisten = fn; });
    let unlistenDeleted: (() => void) | undefined;
    void listen<{ hub_id: string; poll_id: string }>("poll-deleted", (event) => {
      if (event.payload.hub_id !== activeHubId) return;
      window.dispatchEvent(new CustomEvent(POLL_DELETED, { detail: event.payload }));
    }).then((fn) => { if (cancelled) fn(); else unlistenDeleted = fn; });
    return () => { cancelled = true; unlisten?.(); unlistenDeleted?.(); };
  }, [activeHubId]);
  const pinsChannelId = showPinned ? selectedChannel?.id : undefined;
  // An open pins modal reloads on every pin or unpin in its channel (#775).
  useEffect(() => {
    if (!pinsChannelId) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void listen<{ hub_id: string; channel_id: string }>("pins-changed", (event) => {
      if (event.payload.hub_id === activeHubId && event.payload.channel_id === pinsChannelId) {
        setPinsVersion((v) => v + 1);
      }
    }).then((fn) => { if (cancelled) fn(); else unlisten = fn; });
    return () => { cancelled = true; unlisten?.(); };
  }, [pinsChannelId, activeHubId]);
  const activeHub = hubs.find((h) => h.hub_id === activeHubId);
  const hubTrust = useHubTrust();
  const conn = useConnectionStats();

  async function fetchLinkPreviewAction(hubUrl: string, url: string): Promise<LinkPreview> {
    const raw = await invoke<{ url: string; title?: string; description?: string; image_url?: string }>(
      "fetch_link_preview", { hubUrl, url },
    );
    return {
      url: raw.url,
      title: raw.title ?? null,
      description: raw.description ?? null,
      image: raw.image_url ?? null,
      domain: domainOf(raw.url),
    };
  }

  const messageRowActions: MessageRowActions = {
    pinMessage: (channelId, messageId) => invoke("pin_message", { hubUrl: activeHub?.hub_url ?? "", channelId, messageId }),
    unpinMessage: (channelId, messageId) => invoke("unpin_message", { hubUrl: activeHub?.hub_url ?? "", channelId, messageId }),
    sendAppJoin: (appId, channelId) => {
      noteAppJoin(appId, channelId);
      invoke("send_hub_ws_raw", {
        payload: JSON.stringify({ type: "app_join", app_id: appId, channel_id: channelId }),
      }).catch(() => {});
    },
    fetchLinkPreview: fetchLinkPreviewAction,
    muteUser: (pubkey) => invoke("mute_user_cmd", { targetPublicKey: pubkey, reason: null }),
    kickUser: (pubkey) => invoke("kick_user_cmd", { targetPublicKey: pubkey, reason: null }),
    banUser: (pubkey, seconds) => invoke("ban_user_cmd", { targetPublicKey: pubkey, reason: null, durationSeconds: seconds ?? null }),
    timeoutUser: (pubkey, seconds) => invoke("timeout_user_cmd", { targetPublicKey: pubkey, durationSeconds: seconds, reason: null }),
    votePoll: (pollId, optionId) => invoke<Poll>("vote_poll", { pollId, optionIds: [optionId] }),
    deletePoll: (pollId) => invoke("delete_poll", { hubUrl: activeHub?.hub_url ?? "", pollId }),
    reportMessage: (messageId, reason) => invoke("report_message", { messageId, reason }),
    markUnread: props.markUnread,
    ...props.savedActions,
  };

  const profileCardActions: UserProfileCardActions = {
    hubTrust: {
      trust: hubTrust.trust,
      mark: hubTrust.mark,
      hubName: (pk) => hubs.find((h) => h.hub_id === pk)?.hub_name ?? null,
    },
    getUserProfile: async (pubkey) => {
      const hubUrl = activeHub?.hub_url ?? "";
      const profile = absoluteCrest(await invoke<UserProfile>("get_user_profile", { hubUrl, pubkey }), hubUrl);
      if (!profile.badges) return profile;
      return { ...profile, badges: await withProgramNames(profile.badges, () => invoke<{ pubkey: string; name: string }[]>("list_apps", { hubUrl })) };
    },
    listRoleCategories: () => invoke<RoleCategory[]>("list_role_categories"),
    unbanUser: isAdmin || myRoles.some((r) => r.permissions?.includes("moderation.ban"))
      ? (pubkey) => invoke("unban_user", { targetPublicKey: pubkey })
      : undefined,
    // PATCH /me reads null as "unchanged" and "" as "clear".
    saveMyProfile: (_hubId, fields) =>
      invoke<void>("update_my_profile_on_hub", {
        hubUrl: activeHub?.hub_url ?? "",
        profile: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v ?? ""])),
      }),
  };

  function loadHubEmojis(): Promise<HubEmoji[]> {
    return invoke<HubEmoji[]>("list_hub_emojis");
  }

  function loadChannelPolls(channelId: string): Promise<Poll[]> {
    if (!activeHub) return Promise.resolve([]);
    return invoke<Poll[]>("get_channel_polls", { hubUrl: activeHub.hub_url, channelId });
  }

  function loadThreadReplies(channelId: string, messageId: string): Promise<Message[]> {
    return invoke<Message[]>("get_thread_replies", { channelId, threadRoot: messageId });
  }

  function loadExpandedThreads(channelId: string): Set<string> {
    try {
      const raw = localStorage.getItem(`wavvon.threads.${channelId}`);
      return new Set(raw ? JSON.parse(raw) : []);
    } catch { return new Set(); }
  }

  function saveExpandedThreads(channelId: string, ids: Set<string>): void {
    localStorage.setItem(`wavvon.threads.${channelId}`, JSON.stringify([...ids]));
  }

  function handleComponentInteract(messageId: string, customId: string, values: string[]) {
    const hubUrl = activeHub?.hub_url ?? "";
    invoke("send_component_interaction", { hubUrl, messageId, customId, values }).catch(() => {});
  }

  async function onCreatePoll(channelId: string, question: string, options: string[], id: string): Promise<Poll> {
    const raw = await invoke<{
      id: string; channel_id: string; creator_pubkey: string; question: string;
      options: unknown; ends_at: number | null; created_at: number;
    }>("create_poll", { id, hubUrl: activeHub?.hub_url ?? "", channelId, question, options, closesAt: null });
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

  function getEvents(params?: { channelId?: string }): Promise<HubEvent[]> {
    if (!activeHub) return Promise.resolve([]);
    return invoke<HubEvent[]>("get_hub_events", { hubUrl: activeHub.hub_url, channelId: params?.channelId ?? null });
  }
  function deleteEvent(eventId: string): Promise<void> {
    return invoke<void>("delete_event", { hubUrl: activeHub?.hub_url ?? "", eventId });
  }
  function rsvpEvent(eventId: string, status: RsvpStatus, slotId?: string): Promise<void> {
    return invoke<void>("rsvp_event_hub", { hubUrl: activeHub?.hub_url ?? "", eventId, status, slotId: slotId ?? null });
  }
  function createEvent(payload: CreateEventPayload): Promise<HubEvent> {
    return invoke<HubEvent>("create_event_hub", {
      id: payload.id,
      hubUrl: activeHub?.hub_url ?? "",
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

  const eventStaging: EventStagingCapability | undefined = activeHub ? {
    channels, users, voicePartByChannel, canMoveMembers, onMoveMember,
    getEvent: (eventId) => invoke<HubEvent>("get_event", { hubUrl: activeHub.hub_url, eventId }),
    getEventAssignments: (eventId) =>
      invoke<EventMoveAssignment[]>("get_event_assignments", { hubUrl: activeHub.hub_url, eventId }),
    getEventRsvps: (eventId) =>
      invoke<EventRsvp[]>("get_event_rsvps", { hubUrl: activeHub.hub_url, eventId }),
    createEventSquadRooms: (eventId, count, namePrefix) =>
      invoke<Channel[]>("create_event_squad_rooms", { hubUrl: activeHub.hub_url, eventId, count, namePrefix: namePrefix ?? null }),
  } : undefined;

  return (
    <>
      <SharedContentArea
        {...props}
        connectionStatus={
          <ConnectionStatus
            rttMs={conn.rttMs}
            jitterMs={conn.jitterMs}
            inboundLossPercent={conn.inboundLossPercent}
            outboundLossPercent={conn.outboundLossPercent}
            connected={!!activeHub}
          />
        }
        forumActions={forumActions}
        messageRowActions={messageRowActions}
        stickerActions={props.stickerActions}
        onSendVoice={props.onSendVoice}
        profileCardActions={profileCardActions}
        loadHubEmojis={loadHubEmojis}
        loadChannelPolls={loadChannelPolls}
        loadThreadReplies={loadThreadReplies}
        loadExpandedThreads={loadExpandedThreads}
        saveExpandedThreads={saveExpandedThreads}
        onComponentInteract={handleComponentInteract}
        onCreatePoll={onCreatePoll}
        getEvents={getEvents}
        deleteEvent={deleteEvent}
        rsvpEvent={rsvpEvent}
        createEvent={createEvent}
        eventStaging={eventStaging}
        onShowPinned={() => setShowPinned(true)}
      />
      {showPinned && activeHub && selectedChannel && (
        <PinnedMessagesModal
          channelName={selectedChannel.name}
          canUnpin={holds(myRoles, "messages.manage")}
          getPins={() =>
            invoke<PinnedMessageEntry[]>("get_pinned_messages", {
              hubUrl: activeHub.hub_url,
              channelId: selectedChannel.id,
            })
          }
          unpinMessage={(messageId) =>
            invoke("unpin_message", {
              hubUrl: activeHub.hub_url,
              channelId: selectedChannel.id,
              messageId,
            })
          }
          onClose={() => setShowPinned(false)}
          pinsVersion={pinsVersion}
          onScrollToMessage={onScrollToMessage}
        />
      )}
    </>
  );
}
