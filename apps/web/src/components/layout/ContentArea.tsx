import type { MentionRole } from "@wavvon/ui";
import { camerasOn, liveScreenShares, memberActivity, useSharedChannel, visitorHubUrl } from "@wavvon/ui";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { PINS_CHANGED } from "../../utils/pinsChanged";
import { useConnectionStats } from "../../hooks/useConnectionStats";
import { useFriendKeys } from "../../hooks/useFriendKeys";
import type {
  Channel,
  User,
  RoleInfo,
} from "@shared/types";
import type { useChannelMessages } from "../../hooks/useChannelMessages";
import type { useDms } from "../../hooks/useDms";
import type { useAlliances } from "../../hooks/useAlliances";
import type { useHubLifecycle } from "../../hooks/useHubLifecycle";
import type { useHubConnection } from "../../hooks/useHubConnection";
import type { useVoice } from "../../hooks/useVoice";
import type { useVideo } from "../../hooks/useVideo";
import { linkSupports } from "../../platform/allianceVisit";
import type { useScreenShare } from "../../hooks/useScreenShare";
import type { useNotificationPrefs } from "../../hooks/useNotificationPrefs";
import type { useChannelCrud } from "../../hooks/useChannelCrud";
import type { useTypingIndicators } from "../../hooks/useTypingIndicators";
import {
  ContentArea as SharedContentArea,
  type ForumActions,
  type MessageRowActions,
  type CreateEventPayload,
  type HubEvent,
  type SoundboardChip,
  PinnedMessagesModal,
  ConnectionStatus,
  typingForScope,
} from "@wavvon/ui";
import {
  listAllianceEmojis, listHubEmojis, getThreadReplies, muteUser, kickUser, banUser, unbanUser, timeoutMember, getPolls, createPoll, sendAppJoin,
  pinMessage, unpinMessage, getPins, votePoll, deletePoll, fetchLinkPreview, reportMessage,
  forumListPosts, forumGetPost, forumCreatePost, forumEditPost, forumDeletePost,
  forumCreateReply, forumEditReply, forumDeleteReply, forumPinPost, forumLockPost,
  markPostRead, forumAddPostReaction, forumRemovePostReaction, forumAddReplyReaction,
  forumRemoveReplyReaction, forumListTags, forumCreateTag, forumEditTag, forumDeleteTag,
  getEvents, getEvent, createEvent, rsvpEvent, deleteEvent,
  getEventRsvps, getEventAssignments, createEventSquadRooms, reconnectHubWebSocket,
  uploadFile,
  getChannelMembers, getMyChannelPermissions, activeHubSupports,
} from "@platform";
import { activeSession } from "../../platform/session";
import { useStickers } from "../../hooks/useStickers";

import { getScoped, setScoped } from "@shared/utils/accountScope";
import { profileCardActions } from "../../platform/adminActions";
import { useHubTrust } from "../../utils/hubTrust";
import { useMediaOutputDevice } from "../../hooks/useMediaOutputDevice";

type ChannelMessagesState = ReturnType<typeof useChannelMessages>;
type DmsState = ReturnType<typeof useDms>;
type AlliancesState = ReturnType<typeof useAlliances>;
type HubLifecycleState = ReturnType<typeof useHubLifecycle>;
type HubConnectionState = ReturnType<typeof useHubConnection>;
type VoiceState = ReturnType<typeof useVoice>;
type ScreenShareState = ReturnType<typeof useScreenShare>;
type NotifyPrefsState = ReturnType<typeof useNotificationPrefs>;
type ChannelCrudState = ReturnType<typeof useChannelCrud>;
type TypingIndicatorsState = ReturnType<typeof useTypingIndicators>;

// Every op is channel-scoped: the hub registers ONLY nested routes
// (/channels/{cid}/posts/{pid}/…), so channelId is required all the way down.
const forumActions: ForumActions = {
  listPosts: (channelId, cursor, tagId) => forumListPosts(channelId, cursor, tagId),
  getPost: (channelId, postId, after) => forumGetPost(channelId, postId, after),
  createPost: forumCreatePost,
  uploadAttachment: (channelId, file) => uploadFile(channelId, file),
  createReply: forumCreateReply,
  editPost: (channelId, postId, title, body, tagIds) => forumEditPost(channelId, postId, title, body, tagIds),
  deletePost: (channelId, postId) => forumDeletePost(channelId, postId),
  editReply: (channelId, postId, replyId, body) => forumEditReply(channelId, postId, replyId, body),
  deleteReply: (channelId, postId, replyId) => forumDeleteReply(channelId, postId, replyId),
  pinPost: (channelId, postId, pin) => forumPinPost(channelId, postId, pin),
  lockPost: (channelId, postId, lock) => forumLockPost(channelId, postId, lock),
  markPostRead: (channelId, postId) => markPostRead(channelId, postId),
  addPostReaction: (channelId, postId, emoji) => forumAddPostReaction(channelId, postId, emoji),
  removePostReaction: (channelId, postId, emoji) => forumRemovePostReaction(channelId, postId, emoji),
  addReplyReaction: (channelId, postId, replyId, emoji) => forumAddReplyReaction(channelId, postId, replyId, emoji),
  removeReplyReaction: (channelId, postId, replyId, emoji) =>
    forumRemoveReplyReaction(channelId, postId, replyId, emoji),
  listTags: (channelId) => forumListTags(channelId),
  createTag: (channelId, label, color, position) => forumCreateTag(channelId, label, color, position),
  editTag: (tagId, updates) => forumEditTag(tagId, updates),
  deleteTag: (tagId) => forumDeleteTag(tagId),
};

const messageRowActions: MessageRowActions = {
  pinMessage, unpinMessage, votePoll, deletePoll, sendAppJoin, reportMessage,
  // The shared message list is given no token on web, and an empty bearer
  // got every preview a 401. Previews come from the active hub (clients#233).
  fetchLinkPreview: (hubUrl, url, token) => fetchLinkPreview(hubUrl, url, token || activeSession().token),
  muteUser, kickUser, banUser,
  timeoutUser: (pubkey, seconds) => timeoutMember(pubkey, seconds, null),
};

function loadExpandedThreads(channelId: string): Set<string> {
  try {
    const raw = getScoped(`wavvon.threads.${channelId}`);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch { return new Set(); }
}

function saveExpandedThreads(channelId: string, ids: Set<string>): void {
  setScoped(`wavvon.threads.${channelId}`, JSON.stringify([...ids]));
}

function onComponentInteract(messageId: string, customId: string, values: string[]) {
  try {
    const { ws } = activeSession();
    ws?.send({ type: "component_interaction", message_id: messageId, custom_id: customId, values });
  } catch { /* no active session to send over */ }
}

interface SlashCommandEntry {
  command: string;
  description: string;
  app_name: string;
}

// App.tsx passes whole hook-result objects here instead of ~85 flat props
// (state-access-design.md Phase 1) — the shared ContentArea's own prop
// surface (mapped explicitly below) is unchanged.
interface Props {
  channelMessages: ChannelMessagesState;
  dms: DmsState;
  alliances: AlliancesState;
  hubLifecycle: HubLifecycleState;
  hubConnection: HubConnectionState;
  voice: VoiceState;
  video: ReturnType<typeof useVideo>;
  screenShare: ScreenShareState;
  notifyPrefs: NotifyPrefsState;
  channelCrud: ChannelCrudState;
  typing: TypingIndicatorsState;

  view: "channels" | "dms";
  channels: Channel[];
  onBreadcrumbCategoryClick: (categoryId: string) => void;
  users: User[];
  publicKey: string | null;
  blockedUsers: Set<string>;
  knownDisplayNames: Set<string>;
  mentionRoles?: MentionRole[];
  canMentionEveryone?: boolean;
  myDisplayName: string | null;
  isAdmin: boolean;
  myRoles: RoleInfo[];
  memberSidebarHidden: boolean;
  onSetMemberSidebarHidden: (v: boolean) => void;
  selfInvisible: boolean;
  onSetUserContextMenu: (menu: { x: number; y: number; user: User } | null) => void;
  onOpenImage: (src: string, alt: string) => void;
  onToast: (msg: string) => void;
  onNotice: (msg: string) => void;
  slashCommands?: SlashCommandEntry[];
  canMoveMembers: boolean;
  onMoveMember: (targetPubkey: string, targetChannelId: string, eventId?: string) => void;
  savedActions: Pick<MessageRowActions, "isSaved" | "toggleSaved" | "remind">;
  /** Cameras on in the call, by pubkey, yours included. */
  cameras: Map<string, MediaStream>;
  soundboardChipsByChannel: Record<string, SoundboardChip[]>;
  /** Shows a channel the member hid; present on hubs with `channels.browse`. */
  onShowChannel?: (channel: Channel) => void;
  /** Why no private message can be sent now. */
  messageUnavailable?: string;
}

export function ContentArea(props: Props) {
  const { t } = useTranslation();
  const hubTrust = useHubTrust();
  const [showPinsModal, setShowPinsModal] = useState(false);
  const [pinsVersion, setPinsVersion] = useState(0);
  const pinsChannelId = showPinsModal ? props.channelMessages.selectedChannel?.id : undefined;
  useEffect(() => {
    if (!pinsChannelId) return;
    const onChanged = (e: Event) => {
      if ((e as CustomEvent<unknown>).detail === pinsChannelId) setPinsVersion((v) => v + 1);
    };
    window.addEventListener(PINS_CHANGED, onChanged);
    return () => window.removeEventListener(PINS_CHANGED, onChanged);
  }, [pinsChannelId]);
  const friendKeys = useFriendKeys(props.channelMessages.selectedChannel?.id);
  const mediaOutputDeviceId = useMediaOutputDevice();
  const {
    channelMessages, dms, alliances, hubLifecycle, hubConnection, voice, video, screenShare,
    notifyPrefs, channelCrud, typing,
    view, channels, onBreadcrumbCategoryClick, users, publicKey, blockedUsers,
    knownDisplayNames, mentionRoles, canMentionEveryone, myDisplayName, isAdmin, myRoles, memberSidebarHidden, onSetMemberSidebarHidden,
    selfInvisible, onSetUserContextMenu, onToast, onNotice, slashCommands, canMoveMembers, onMoveMember,
  } = props;
  const { selectedChannel } = channelMessages;

  const allied = selectedChannel?.allied;
  const shared = useSharedChannel({
    channel: selectedChannel,
    allianceChannels: alliances.allianceChannels,
    users,
    supported: activeHubSupports("alliance.channels"),
    getMembers: getChannelMembers,
    getPermissions: getMyChannelPermissions,
  });
  const people = useMemo(
    () => new Map([...users, ...(shared.members ?? [])].map((u) => [u.public_key, u])),
    [users, shared.members],
  );
  const hasPerm = (p: string) => isAdmin || myRoles.some((r) => r.permissions?.includes(p));
  // An ally's channel answers to its owner's rules, not to our hub's roles.
  const can = (p: string) => shared.permissions?.has(p) ?? hasPerm(p);
  const inThisRoom = !!selectedChannel && voice.voiceChannelId === selectedChannel.id;
  const stickerActions = useStickers({
    hub: hubLifecycle.hubs.find((h) => h.hub_id === hubLifecycle.activeHubId),
    joinedHubs: hubLifecycle.hubs,
    supported: activeHubSupports("stickers"),
    canManagePacks: hasPerm("stickers.packs.manage"),
    canUseExternal: can("stickers.external"),
    allied: !!allied,
    canHold: activeHubSupports("stickers.hold"),
    sendSticker: channelMessages.handleSendSticker,
  });

  // Both sources keep their own rolling counters; this only samples them.
  const conn = useConnectionStats(
    () => {
      try { return activeSession().ws?.connectionStats() ?? null; } catch { return null; }
    },
    () => voice.voiceSessionRef.current?.inboundLossPercent() ?? null,
    () => {
      try { return activeSession().ws?.outboundLossPercent() ?? null; } catch { return null; }
    },
  );
  const { selectedConversation } = dms;

  // Scoped down from the raw typing maps to just this channel/conversation's
  // entries — moved in from App.tsx, whose only reason to compute it was
  // feeding this exact prop.
  const typingByKey = useMemo(
    () => typingForScope(typing.typingByKey, selectedChannel?.id),
    [typing.typingByKey, selectedChannel],
  );

  const dmTypingByKey = useMemo(
    () => typingForScope(typing.dmTypingByKey, selectedConversation?.id),
    [typing.dmTypingByKey, selectedConversation],
  );

  const channelForumActions = useMemo<ForumActions>(
    () => (allied ? { ...forumActions, uploadAttachment: (id, file) => uploadFile(id, file, false, allied) } : forumActions),
    [allied],
  );
  function getEventsAction(params?: { upcoming?: boolean; limit?: number; channelId?: string }): Promise<HubEvent[]> {
    return getEvents(params);
  }
  function createEventAction(payload: CreateEventPayload): Promise<HubEvent> {
    return createEvent(payload);
  }

  return (
    <>
      <SharedContentArea
        view={view}
        activeHubId={hubLifecycle.activeHubId}
        hubs={hubLifecycle.hubs}
        channels={channels}
        onBreadcrumbCategoryClick={onBreadcrumbCategoryClick}
        selectedChannel={selectedChannel}
        voiceStage={selectedChannel ? {
          participants: voice.voicePartByChannel[selectedChannel.id] ?? [],
          friends: friendKeys,
          speaking: voice.voiceActiveUsers,
          avatars: new Map([...people].map(([pk, u]) => [pk, u.avatar])),
          inThisRoom,
          onJoin: () => void voice.handleVoiceJoin(selectedChannel.id),
          publicKey,
          floor: voice.floor && inThisRoom && activeHubSupports("voice.hands")
            ? { ...voice.floor, canGrant: can("moderation.mute") }
            : undefined,
          stagePins: activeHubSupports("voice.pins")
            ? voice.stagePins && inThisRoom
              ? voice.stagePins
              : { pins: [], canPin: false, onPin: () => {}, onUnpin: () => {} }
            : undefined,
          room: inThisRoom
            ? {
                zone: voice.roomZone,
                canManage: can("channels.manage"),
                onEnable: voice.enableRoomMap,
                onDisable: voice.disableRoomMap,
                onMove: (p) => voice.moveInRoom(p),
                movedBy: voice.roomMover,
                refused: voice.positionRefused,
              }
            : undefined,
          live: {
            streams: screenShare.liveStreams.filter((s) => s.channel_id === selectedChannel.id),
            opened: screenShare.openedIds,
            nameFor: (pk) => people.get(pk)?.display_name || pk.slice(0, 8),
            onOpen: (id) => void screenShare.handleWatchStream(selectedChannel.id, id),
            onClose: (id) => screenShare.handleStopWatchStream(selectedChannel.id, id),
          },
          selfShare: screenShare.sharing && screenShare.shareLocalStream && inThisRoom
            ? { stream: screenShare.shareLocalStream, kbps: screenShare.shareKbps, onStop: screenShare.handleStopShare }
            : undefined,
          cameras: inThisRoom ? props.cameras : undefined,
          camerasOn: inThisRoom
            ? video.camerasOn
            : camerasOn([], voice.voicePartByChannel[selectedChannel.id]),
          onWatchCamera: inThisRoom ? video.watchCamera : undefined,
          cameraUnavailable: !inThisRoom
            ? t("voice.stage.camera_join_first")
            : voice.voiceLinkId && !linkSupports(voice.voiceLinkId, "voice.camera.request") ? t("voice.stage.camera_old_hub") : undefined,
          soundboardChips: props.soundboardChipsByChannel[selectedChannel.id],
        } : undefined}
        selectedConversation={selectedConversation}
        messages={channelMessages.messages}
        searchResults={channelMessages.searchResults}
        searchOpen={channelMessages.searchOpen}
        searchQuery={channelMessages.searchQuery}
        dmMessages={dms.dmMessages}
        users={users}
        channelMembers={shared.members}
        channelPermissions={shared.permissions}
        effectivePermissions={shared.effective}
        memberOfOwner={shared.memberOfOwner}
        messageUnavailable={props.messageUnavailable}
        publicKey={publicKey}
        blockedUsers={blockedUsers}
        knownDisplayNames={knownDisplayNames}
        mentionRoles={mentionRoles}
        canMentionEveryone={canMentionEveryone}
        myDisplayName={myDisplayName}
        isAdmin={isAdmin}
        myRoles={myRoles}
        editingMessageId={channelMessages.editingMessageId}
        editingDraft={channelMessages.editingDraft}
        replyTarget={channelMessages.replyTarget}
        pendingAttachments={dms.pendingAttachments}
        stickToBottom={channelMessages.stickToBottom}
        newWhileScrolledUp={channelMessages.newWhileScrolledUp}
        hubConnected={hubConnection.hubConnected}
        reconnectingHubs={hubConnection.reconnectingHubs}
        memberSidebarHidden={memberSidebarHidden}
        voiceActiveUsers={voice.voiceActiveUsers}
        memberActivity={memberActivity(voice.voicePartByChannel, screenShare.liveStreams, (id) => channels.find((c) => c.id === id)?.name)}
        connectionStatus={
          <ConnectionStatus
            rttMs={conn.rttMs}
            jitterMs={conn.jitterMs}
            inboundLossPercent={conn.inboundLossPercent}
            outboundLossPercent={conn.outboundLossPercent}
            connected={
              hubLifecycle.activeHubId
                ? hubConnection.hubConnected[hubLifecycle.activeHubId] !== false
                : false
            }
          />
        }
        selfInvisible={selfInvisible}
        mediaOutputDeviceId={mediaOutputDeviceId || undefined}
        hideBirthdays={notifyPrefs.hideBirthdays}
        inputText={view === "dms" ? dms.inputText : channelMessages.inputText}
        typingByKey={typingByKey}
        dmTypingByKey={dmTypingByKey}
        messagesEndRef={channelMessages.messagesEndRef}
        messagesEndChannelRef={channelMessages.messagesEndChannelRef}
        messagesContainerRef={channelMessages.messagesContainerRef}
        messageInputRef={channelMessages.messageInputRef}
        onReconnect={() => {
          if (hubLifecycle.activeHubId) reconnectHubWebSocket(hubLifecycle.activeHubId);
        }}
        onToggleReaction={channelMessages.handleToggleReaction}
        onSetReplyTarget={channelMessages.setReplyTarget}
        onSaveEdit={channelMessages.handleSaveEdit}
        onCancelEdit={channelMessages.handleCancelEdit}
        onStartEdit={channelMessages.handleStartEdit}
        onDeleteMessage={channelMessages.handleDeleteMessage}
        onSend={channelMessages.handleSend}
        onSendDm={dms.handleSendDm}
        sendingDm={dms.sending}
        dmSecurity={dms.dmSecurity}
        onAcceptDmIdentity={dms.handleAcceptIdentity}
        onAcceptDmDevice={dms.handleAcceptDevice}
        dmGuardianAnswers={dms.guardianAnswers}
        onDmGuardianAnswer={dms.handleGuardianAnswer}
        onSendDmItem={dms.handleSendItem}
        onSendDmVoice={dms.handleSendVoice}
        onPingTyping={typing.pingTyping}
        onPingDmTyping={typing.pingDmTyping}
        channelFiles={activeHubSupports("attachments.stored") ? channelMessages.pendingFiles : undefined}
        onSetPendingAttachments={dms.setPendingAttachments}
        onAttachFiles={(files) => void dms.attachFiles(files)}
        onShowChannel={props.onShowChannel}
        onOpenEditDescription={(ch) => { channelCrud.setEditDescChannel(ch); channelCrud.setEditDescValue(ch.description ?? ""); }}
        firstNotifyingMessageId={channelMessages.firstNotifyingMessageId}
        onClearFirstNotify={() => channelMessages.setFirstNotifyingMessageId(null)}
        firstUnreadId={channelMessages.firstUnreadId}
        onMarkRead={channelMessages.handleMarkRead}
        onScrollToMessage={channelMessages.handleScrollToMessage}
        onSetMemberSidebarHidden={onSetMemberSidebarHidden}
        onSetSearchOpen={channelMessages.setSearchOpen}
        onSetSearchQuery={channelMessages.setSearchQuery}
        onCloseSearch={channelMessages.handleCloseSearch}
        onJumpToBottom={channelMessages.handleJumpToBottom}
        onMessagesScroll={channelMessages.handleMessagesScroll}
        onSetUserContextMenu={onSetUserContextMenu}
        onSetEditingDraft={channelMessages.setEditingDraft}
        onInputTextChange={view === "dms" ? dms.setInputText : channelMessages.handleInputTextChange}
        onKeyDown={channelMessages.handleKeyDown}
        onOpenImage={props.onOpenImage}
        onToast={onNotice}
        onError={(msg) => onToast(typeof msg === "string" ? msg : String((msg as Record<string, unknown>).message ?? msg))}
        slashCommands={slashCommands}
        activeScreenShares={screenShare.activeScreenShares}
        screenShareViewerRef={screenShare.screenShareViewerRef}
        onOpenHubStreams={screenShare.handleOpenHubStreams}
        liveShareCount={liveScreenShares(screenShare.hubStreams).length}
        onStartConversation={(pubkey, name) => {
          const displayName = name ?? people.get(pubkey)?.display_name;
          const hubUrl = visitorHubUrl(shared.members?.find((m) => m.public_key === pubkey), hubLifecycle.activeHubId)
            ?? hubLifecycle.hubs.find((h) => h.hub_id === hubLifecycle.activeHubId)?.hub_url;
          void dms.handleStartConversation(pubkey, hubUrl ? { hubUrl, displayName } : undefined);
        }}
        dmPeerNames={dms.peerNames}
        profileCardActions={{
          ...profileCardActions,
          hubTrust: {
            trust: hubTrust.trust,
            mark: hubTrust.mark,
            hubName: (pk) => hubLifecycle.hubs.find((h) => h.hub_id === pk)?.hub_name ?? null,
          },
          unbanUser: hasPerm("moderation.ban")
            ? unbanUser
            : undefined,
        }}
        formerMembersEnabled={activeHubSupports("members.former")}
        forumActions={channelForumActions}
        messageRowActions={{
          ...messageRowActions,
          ...props.savedActions,
          markUnread: activeHubSupports("channels.markunread") ? channelMessages.handleMarkUnread : undefined,
        }}
        stickerActions={stickerActions}
        onSendVoice={channelMessages.handleSendVoice}
        loadHubEmojis={listHubEmojis}
        sharedIn={shared.allianceId}
        loadAllianceEmojis={listAllianceEmojis}
        loadChannelPolls={getPolls}
        loadThreadReplies={getThreadReplies}
        loadExpandedThreads={loadExpandedThreads}
        saveExpandedThreads={saveExpandedThreads}
        onComponentInteract={onComponentInteract}
        onCreatePoll={createPoll}
        getEvents={getEventsAction}
        deleteEvent={deleteEvent}
        rsvpEvent={rsvpEvent}
        createEvent={createEventAction}
        eventStaging={{
          channels, users, voicePartByChannel: voice.voicePartByChannel, canMoveMembers, onMoveMember,
          getEvent, getEventAssignments, getEventRsvps, createEventSquadRooms,
        }}
        onShowPinned={() => setShowPinsModal(true)}
      />

      {showPinsModal && selectedChannel && (
        <PinnedMessagesModal
          channelName={selectedChannel.name}
          canUnpin={can("messages.manage")}
          getPins={() => getPins(selectedChannel.id)}
          unpinMessage={(messageId) => unpinMessage(selectedChannel.id, messageId)}
          onClose={() => setShowPinsModal(false)}
          onScrollToMessage={channelMessages.handleScrollToMessage}
          pinsVersion={pinsVersion}
        />
      )}
    </>
  );
}
