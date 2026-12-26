import type { MentionRole } from "@wavvon/ui";
import { alliancePlace, memberActivity, useArrivedDraft } from "@wavvon/ui";
import type { AllianceChatActions, AllianceMember, AlliancePeopleActions, AlliancePerson, AllianceScrollback, MessageRowActions, SoundboardChip } from "@wavvon/ui";
import type { HubEvent, Poll } from "../types";
import { HubStreamsPanel, liveScreenShares, typingForScope } from "@wavvon/ui";
import { ContentArea } from "./ContentArea";
import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { pollOptionsOf, sendIds } from "@wavvon/core";
import { useHubCapabilities } from "../hooks/useHubCapabilities";
import { useStickers } from "../hooks/useStickers";
import { useFriendKeys } from "../hooks/useFriendKeys";
import { saveDraft, allianceDraftKey } from "../utils/drafts";
import type { Channel, User, RoleInfo } from "../types";
import type { useVoice } from "../hooks/useVoice";
import type { useHubLifecycle } from "../hooks/useHubLifecycle";
import type { useHubConnections } from "../hooks/useHubConnections";
import type { useTypingIndicators } from "../hooks/useTypingIndicators";
import type { useChannelMessages } from "../hooks/useChannelMessages";
import type { useDms } from "../hooks/useDms";
import type { useFirstNotify } from "../hooks/useFirstNotify";

interface SlashCommandEntry {
  command: string;
  description: string;
  app_name: string;
}

interface Props {
  /** Cameras on in the call, by pubkey, yours included. */
  cameras: Map<string, MediaStream>;
  soundboardChipsByChannel: Record<string, SoundboardChip[]>;
  allianceScrollback: AllianceScrollback;
  allianceReadRefused: boolean;
  view: "channels" | "dms";
  channels: Channel[];
  users: User[];
  publicKey: string | null;
  onBreadcrumbCategoryClick: (categoryId: string) => void;
  selfInvisible: boolean;
  blockedUsers: Set<string>;
  knownDisplayNames: Set<string>;
  mentionRoles?: MentionRole[];
  canMentionEveryone?: boolean;
  myDisplayName: string | null;
  isAdmin: boolean;
  myRoles: RoleInfo[];
  memberSidebarHidden: boolean;
  setMemberSidebarHidden: (v: boolean) => void;
  hideBirthdays: boolean;
  openEditDescription: (channel: Channel) => void;
  setUserContextMenu: (menu: { x: number; y: number; user: User } | null) => void;
  slashCommands?: SlashCommandEntry[];
  openImage: (src: string, alt: string) => void;
  showNotice: (msg: string) => void;
  setError: (msg: string | null) => void;
  showHubStreams: boolean;
  setShowHubStreams: (v: boolean) => void;
  canMoveMembers: boolean;
  handleMoveMember: (targetPubkey: string, targetChannelId: string, eventId?: string) => void;

  voice: ReturnType<typeof useVoice>;
  hubLifecycle: ReturnType<typeof useHubLifecycle>;
  hubConnections: ReturnType<typeof useHubConnections>;
  typing: ReturnType<typeof useTypingIndicators>;
  channelMessages: ReturnType<typeof useChannelMessages>;
  dms: ReturnType<typeof useDms>;
  firstNotify: ReturnType<typeof useFirstNotify>;
  savedActions: Pick<MessageRowActions, "isSaved" | "toggleSaved" | "remind">;
  /** Shows a channel the member hid; present on hubs with `channels.browse`. */
  onShowChannel?: (channel: Channel) => void;
}

const alliancePeopleActions: AlliancePeopleActions = {
  getAllianceMembers: (allianceId) => invoke<AllianceMember[]>("get_alliance_members", { allianceId }),
  listAlliancePeople: (allianceId, hubPublicKey, opts) =>
    invoke<AlliancePerson[]>("list_alliance_people", {
      allianceId,
      hub: hubPublicKey,
      q: opts.q,
      cursor: opts.cursor,
      limit: opts.limit,
    }),
};

type RawPoll = {
  id: string; channel_id: string; creator_pubkey: string; question: string;
  options: unknown; ends_at: number | null; created_at: number;
};

const alliancePollActions: NonNullable<AllianceChatActions["polls"]> = {
  list: (allianceId, channelId) => invoke<Poll[]>("list_alliance_polls", { allianceId, channelId }),
  create: async (allianceId, channelId, question, options, id) => {
    const raw = await invoke<RawPoll>("create_alliance_poll", { id, allianceId, channelId, question, options });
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
  },
  vote: (allianceId, channelId, pollId, optionId) =>
    invoke<Poll>("vote_alliance_poll", { allianceId, channelId, pollId, optionIds: [optionId] }),
};

const allianceEventActions: NonNullable<AllianceChatActions["events"]> = {
  list: (allianceId, channelId, params) =>
    invoke<HubEvent[]>("list_alliance_events", { allianceId, channelId, upcoming: params.upcoming ?? null, limit: params.limit ?? null }),
  create: (allianceId, channelId, payload) =>
    invoke<HubEvent>("create_alliance_event", {
      id: payload.id,
      allianceId,
      channelId,
      title: payload.title,
      description: payload.description ?? "",
      startsAt: payload.starts_at,
      endsAt: payload.ends_at ?? null,
      location: payload.location ?? null,
      reminderMinutes: payload.reminder_minutes ?? null,
      slots: payload.slots ?? [],
    }),
  rsvp: (allianceId, channelId, eventId, status, slotId) =>
    invoke<void>("rsvp_alliance_event", { allianceId, channelId, eventId, status, slotId: slotId ?? null }),
};

// Absorbs desktop's ContentArea call site (itself an app-local wrapper
// around the shared ContentArea) the same way ChannelSidebarContainer
// absorbs the sidebar's: grouped hook-result objects replace the flat prop
// list. Also folds in the HubStreamsPanel that always renders right after
// it and reads the same groups, so App no longer threads voice/channels/users
// through a second call site for it.
export function ContentAreaContainer({
  cameras,
  soundboardChipsByChannel,
  allianceScrollback, allianceReadRefused, view, channels, users, publicKey, onBreadcrumbCategoryClick, selfInvisible, blockedUsers,
  knownDisplayNames, mentionRoles, canMentionEveryone, myDisplayName, isAdmin, myRoles,
  memberSidebarHidden, setMemberSidebarHidden, hideBirthdays,
  openEditDescription, setUserContextMenu, slashCommands, openImage,
  showNotice, setError, showHubStreams, setShowHubStreams,
  canMoveMembers, handleMoveMember,
  voice, hubLifecycle, hubConnections, typing, channelMessages, dms, firstNotify, savedActions,
  onShowChannel,
}: Props) {
  const { activeHubId } = hubLifecycle;
  const caps = useHubCapabilities(hubLifecycle.hubs.find((h) => h.hub_id === activeHubId)?.hub_url ?? null);

  // Tell the room our mute and deafen state (hubs with voice.mute.state).
  // Push-to-talk mutes between key presses, which is not being muted, so a
  // push-to-talk member reports only a deafen.
  // The room's hub, which need not be the open one; an alliance visit has none here.
  const voiceHubId = voice.voiceHubId;
  const voiceCaps = useHubCapabilities(hubLifecycle.hubs.find((h) => h.hub_id === voiceHubId)?.hub_url ?? null);
  const supportsSelfState = voiceCaps.includes("voice.mute.state");
  useEffect(() => {
    if (!voice.voiceChannelId || !voiceHubId || !supportsSelfState) return;
    invoke("send_hub_ws_raw_to", {
      hubId: voiceHubId,
      payload: JSON.stringify({
        type: "voice_self_state",
        channel_id: voice.voiceChannelId,
        muted: voice.voiceMode !== "ptt" && voice.selfMuted,
        deafened: voice.selfDeafened,
      }),
    }).catch(() => { /* the next change resends */ });
  }, [voice.joins, voice.voiceChannelId, voice.selfMuted, voice.selfDeafened, voice.voiceMode, voiceHubId, supportsSelfState]);
  const { selectedChannel } = channelMessages;
  const shared = channelMessages.selectedAllianceChannel;
  const boxPlace = selectedChannel ? `channel/${selectedChannel.id}` : shared ? alliancePlace(shared.alliance_id, shared.channel.channel_id) : null;
  useArrivedDraft(
    boxPlace,
    channelMessages.inputText,
    selectedChannel ? channelMessages.messages : channelMessages.allianceMessages,
    (selectedChannel ? channelMessages.pendingFiles : channelMessages.allianceFiles).files.length,
    () => typeInChannel(""),
  );

  function typeInChannel(v: string) {
    channelMessages.setInputText(v);
    if (!v && boxPlace) sendIds.forget(boxPlace);
    if (!activeHubId) return;
    if (selectedChannel) saveDraft(`${activeHubId}/${selectedChannel.id}`, v);
    else if (shared) saveDraft(allianceDraftKey(activeHubId, shared.alliance_id, shared.channel.channel_id), v);
  }
  const friendKeys = useFriendKeys(selectedChannel?.id);
  const hasPerm = (p: string) => isAdmin || myRoles.some((r) => r.permissions?.includes(p));
  const stickerActions = useStickers({
    hub: hubLifecycle.hubs.find((h) => h.hub_id === activeHubId),
    joinedHubs: hubLifecycle.hubs,
    supported: caps.includes("stickers"),
    canManagePacks: hasPerm("stickers.packs.manage"),
    canUseExternal: hasPerm("stickers.external"),
    canHold: caps.includes("stickers.hold"),
    sendSticker: channelMessages.handleSendSticker,
  });

  return (
    <>
      <ContentArea
        view={view}
        activeHubId={activeHubId}
        hubs={hubLifecycle.hubs}
        channels={channels}
        selectedChannel={selectedChannel}
        voiceStage={selectedChannel ? {
          participants: voice.voicePartByChannel[selectedChannel.id] ?? [],
          friends: friendKeys,
          speaking: voice.speakingPubkeys,
          avatars: new Map(users.map((u) => [u.public_key, u.avatar])),
          inThisRoom: voice.voiceChannelId === selectedChannel.id,
          onJoin: () => void voice.handleVoiceJoin(selectedChannel),
          publicKey,
          floor: voice.floor && voice.voiceChannelId === selectedChannel.id && caps.includes("voice.hands")
            ? {
                ...voice.floor,
                onLower: () => { if (publicKey) voice.floor?.onDismiss(publicKey); },
                canGrant: isAdmin || myRoles.some((r) => r.permissions.includes("moderation.mute")),
              }
            : undefined,
          stagePins: caps.includes("voice.pins")
            ? voice.stagePins && voice.voiceChannelId === selectedChannel.id
              ? voice.stagePins
              : { pins: [], canPin: false, onPin: () => {}, onUnpin: () => {} }
            : undefined,
          room: voice.voiceChannelId === selectedChannel.id
            ? {
                zone: voice.roomZone,
                canManage: hasPerm("channels.manage"),
                onEnable: voice.enableRoomMap,
                onDisable: voice.disableRoomMap,
                onMove: (p) => voice.moveInRoom(p),
                movedBy: voice.roomMover,
                refused: voice.positionRefused,
              }
            : undefined,
          live: {
            streams: voice.hubStreams.filter((s) => s.channel_id === selectedChannel.id),
            opened: voice.openedIds,
            nameFor: (pk) => users.find((u) => u.public_key === pk)?.display_name || pk.slice(0, 8),
            onOpen: (id) => voice.openStream(selectedChannel.id, id),
            onClose: (id) => voice.closeStream(selectedChannel.id, id),
          },
          selfShare: voice.sharing && voice.shareLocalStream && voice.voiceChannelId === selectedChannel.id
            ? { stream: voice.shareLocalStream, kbps: voice.shareKbps, onStop: voice.stopShare }
            : undefined,
          cameras: voice.voiceChannelId === selectedChannel.id ? cameras : undefined,
          soundboardChips: soundboardChipsByChannel[selectedChannel.id],
        } : undefined}
        selectedConversation={dms.selectedConversation}
        selectedAllianceChannel={channelMessages.selectedAllianceChannel}
        messages={channelMessages.messages}
        searchResults={channelMessages.searchResults}
        searchOpen={channelMessages.searchOpen}
        searchQuery={channelMessages.searchQuery}
        dmMessages={dms.dmMessages}
        allianceMessages={channelMessages.allianceMessages}
        allianceScrollback={allianceScrollback}
        allianceReadRefused={allianceReadRefused}
        users={users}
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
        channelFiles={caps.includes("attachments.stored") ? channelMessages.pendingFiles : undefined}
        stickToBottom={channelMessages.stickToBottom}
        newWhileScrolledUp={channelMessages.newWhileScrolledUp}
        hubConnected={hubConnections.hubConnected}
        reconnectingHubs={hubConnections.reconnectingHubs}
        memberSidebarHidden={memberSidebarHidden}
        voiceActiveUsers={voice.speakingPubkeys}
        memberActivity={memberActivity(voice.voicePartByChannel, voice.hubStreams, (id) => channels.find((c) => c.id === id)?.name)}
        hideBirthdays={hideBirthdays}
        formerMembersEnabled={caps.includes("members.former")}
        inputText={view === "dms" ? dms.inputText : channelMessages.inputText}
        typingByKey={typingForScope(typing.typingByKey, selectedChannel?.id)}
        dmTypingByKey={typingForScope(typing.dmTypingByKey, dms.selectedConversation?.id)}
        messagesEndRef={channelMessages.messagesEndRef}
        messagesEndChannelRef={channelMessages.messagesEndChannelRef}
        messagesContainerRef={channelMessages.messagesContainerRef}
        messageInputRef={channelMessages.messageInputRef}
        onReconnect={hubLifecycle.handleReconnect}
        onToggleReaction={channelMessages.toggleReaction}
        onSetReplyTarget={channelMessages.setReplyTarget}
        onSaveEdit={channelMessages.handleSaveEditedMessage}
        onCancelEdit={channelMessages.cancelEditingMessage}
        onStartEdit={channelMessages.startEditingMessage}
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
        allianceFiles={caps.includes("alliance.attachments") ? channelMessages.allianceFiles : undefined}
        onSendAllianceVoice={caps.includes("alliance.attachments") ? channelMessages.handleSendAllianceVoice : undefined}
        onSendAllianceSticker={caps.includes("alliance.stickers") ? channelMessages.handleSendAllianceSticker : undefined}
        onSendAllianceMessage={channelMessages.handleSendAllianceMessage}
        onPingTyping={typing.pingTyping}
        onPingDmTyping={typing.pingDmTyping}
        onSetPendingAttachments={dms.setPendingAttachments}
        onAttachFiles={(files) => void dms.attachFiles(files)}
        onOpenEditDescription={openEditDescription}
        onShowChannel={onShowChannel}
        firstNotifyingMessageId={
          activeHubId && selectedChannel
            ? (firstNotify.firstNotifyId[activeHubId]?.[selectedChannel.id] ?? null)
            : null
        }
        onClearFirstNotify={() => {
          if (activeHubId && selectedChannel) firstNotify.clearFirstNotify(activeHubId, selectedChannel.id);
        }}
        firstUnreadId={channelMessages.firstUnreadId}
        onMarkRead={channelMessages.markRead}
        onScrollToMessage={channelMessages.scrollToMessage}
        onSetMemberSidebarHidden={setMemberSidebarHidden}
        onSetSearchOpen={channelMessages.setSearchOpen}
        onSetSearchQuery={channelMessages.setSearchQuery}
        onCloseSearch={channelMessages.closeSearch}
        onJumpToBottom={channelMessages.jumpToBottom}
        onMessagesScroll={channelMessages.handleMessagesScroll}
        onSetUserContextMenu={setUserContextMenu}
        onSetEditingDraft={channelMessages.setEditingDraft}
        onInputTextChange={(v: string) => {
          if (view === "dms") dms.setInputText(v);
          else typeInChannel(v);
        }}
        onKeyDown={channelMessages.handleKeyDown}
        slashCommands={slashCommands}
        onOpenImage={openImage}
        onToast={showNotice}
        onError={setError}
        onOpenHubStreams={() => setShowHubStreams(true)}
        liveShareCount={liveScreenShares(voice.hubStreams).length}
        voicePartByChannel={voice.voicePartByChannel}
        canMoveMembers={canMoveMembers}
        onMoveMember={handleMoveMember}
        onStartConversation={(pubkey, via, displayName) => {
          const hubUrl = hubLifecycle.hubs.find((h) => h.hub_id === activeHubId)?.hub_url;
          void dms.handleStartConversation(pubkey, via ?? (hubUrl ? { hubUrl, identityId: pubkey, displayName } : undefined));
        }}
        dmPeerNames={dms.peerNames}
        mediaOutputDeviceId={voice.mediaOutputDeviceId || undefined}
        onBreadcrumbCategoryClick={onBreadcrumbCategoryClick}
        selfInvisible={selfInvisible}
        allianceForumReactions={caps.includes("alliance.forumreactions")}
        alliancePeopleActions={caps.includes("alliance.people") ? alliancePeopleActions : undefined}
        allianceChatActions={{
          polls: caps.includes("alliance.polls") ? alliancePollActions : undefined,
          events: caps.includes("alliance.events") ? allianceEventActions : undefined,
        }}
        stickerActions={stickerActions}
        onSendVoice={channelMessages.handleSendVoice}
        savedActions={savedActions}
        markUnread={caps.includes("channels.markunread") ? channelMessages.markUnread : undefined}
      />
      {showHubStreams && (
        <HubStreamsPanel
          streams={voice.hubStreams}
          subscribedIds={voice.openedIds}
          currentChannelId={selectedChannel?.id ?? null}
          channels={channels}
          nameFor={(pk) => users.find((u) => u.public_key === pk)?.display_name || pk.slice(0, 8)}
          onWatch={voice.openStream}
          onStopWatch={voice.closeStream}
          onClose={() => setShowHubStreams(false)}
        />
      )}
    </>
  );
}
