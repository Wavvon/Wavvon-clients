import type { MentionRole } from "@wavvon/ui";
import { camerasOn, memberActivity, useArrivedDraft, useSharedChannel, visitorHubUrl } from "@wavvon/ui";
import type { AlliancesReturn, ChannelMember, MessageRowActions, SoundboardChip } from "@wavvon/ui";
import { HubStreamsPanel, liveScreenShares, typingForScope } from "@wavvon/ui";
import { ContentArea } from "./ContentArea";
import { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { sendIds } from "@wavvon/core";
import { useHubCapabilities } from "../hooks/useHubCapabilities";
import { useStickers } from "../hooks/useStickers";
import { useFriendKeys } from "../hooks/useFriendKeys";
import { saveDraft } from "../utils/drafts";
import { isVisit } from "../utils/allianceVisit";
import type { Channel, User, RoleInfo } from "../types";
import type { useVoice } from "../hooks/useVoice";
import type { useVideo } from "../hooks/useVideo";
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
  allianceChannels: AlliancesReturn["allianceChannels"];
  video: ReturnType<typeof useVideo>;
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
  /** Why no private message can be sent now. */
  messageUnavailable?: string;
}

const getChannelMembers = (channelId: string) => invoke<ChannelMember[]>("get_channel_members", { channelId });
const getMyChannelPermissions = (channelId: string) => invoke<{ permissions: string[]; is_owner?: boolean; member_of_owner?: boolean }>("get_my_channel_permissions", { channelId });

// Absorbs desktop's ContentArea call site (itself an app-local wrapper
// around the shared ContentArea) the same way ChannelSidebarContainer
// absorbs the sidebar's: grouped hook-result objects replace the flat prop
// list. Also folds in the HubStreamsPanel that always renders right after
// it and reads the same groups, so App no longer threads voice/channels/users
// through a second call site for it.
export function ContentAreaContainer({
  cameras,
  soundboardChipsByChannel,
  allianceChannels, video, view, channels, users, publicKey, onBreadcrumbCategoryClick, selfInvisible, blockedUsers,
  knownDisplayNames, mentionRoles, canMentionEveryone, myDisplayName, isAdmin, myRoles,
  memberSidebarHidden, setMemberSidebarHidden, hideBirthdays,
  openEditDescription, setUserContextMenu, slashCommands, openImage,
  showNotice, setError, showHubStreams, setShowHubStreams,
  canMoveMembers, handleMoveMember,
  voice, hubLifecycle, hubConnections, typing, channelMessages, dms, firstNotify, savedActions,
  onShowChannel, messageUnavailable,
}: Props) {
  const { t } = useTranslation();
  const { activeHubId } = hubLifecycle;
  const caps = useHubCapabilities(hubLifecycle.hubs.find((h) => h.hub_id === activeHubId)?.hub_url ?? null);

  // Tell the room our mute and deafen state (hubs with voice.mute.state).
  // Push-to-talk mutes between key presses, which is not being muted, so a
  // push-to-talk member reports only a deafen.
  // The room's hub, which need not be the open one. A visit needs a hub as new
  // as ours.
  const voiceHubId = voice.voiceHubId;
  const voiceCaps = useHubCapabilities(hubLifecycle.hubs.find((h) => h.hub_id === voiceHubId)?.hub_url ?? null);
  const roomSupports = (cap: string) => (!!voiceHubId && isVisit(voiceHubId)) || voiceCaps.includes(cap);
  const supportsSelfState = roomSupports("voice.mute.state");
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
  const boxPlace = selectedChannel ? `channel/${selectedChannel.id}` : null;
  useArrivedDraft(
    boxPlace,
    channelMessages.inputText,
    channelMessages.messages,
    channelMessages.pendingFiles.files.length,
    () => typeInChannel(""),
  );

  function typeInChannel(v: string) {
    channelMessages.setInputText(v);
    if (!v && boxPlace) sendIds.forget(boxPlace);
    if (activeHubId && selectedChannel) saveDraft(`${activeHubId}/${selectedChannel.id}`, v);
  }
  const friendKeys = useFriendKeys(selectedChannel?.id);
  const shared = useSharedChannel({
    channel: selectedChannel,
    allianceChannels,
    users,
    supported: caps.includes("alliance.channels"),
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
    hub: hubLifecycle.hubs.find((h) => h.hub_id === activeHubId),
    joinedHubs: hubLifecycle.hubs,
    supported: caps.includes("stickers"),
    canManagePacks: hasPerm("stickers.packs.manage"),
    canUseExternal: can("stickers.external"),
    allied: !!selectedChannel?.allied,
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
          avatars: new Map([...people].map(([pk, u]) => [pk, u.avatar])),
          inThisRoom,
          onJoin: () => void voice.handleVoiceJoin(selectedChannel),
          publicKey,
          floor: voice.floor && inThisRoom && caps.includes("voice.hands")
            ? {
                ...voice.floor,
                onLower: () => { if (publicKey) voice.floor?.onDismiss(publicKey); },
                canGrant: can("moderation.mute"),
              }
            : undefined,
          stagePins: caps.includes("voice.pins")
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
            streams: voice.hubStreams.filter((s) => s.channel_id === selectedChannel.id),
            opened: voice.openedIds,
            nameFor: (pk) => people.get(pk)?.display_name || pk.slice(0, 8),
            onOpen: (id) => voice.openStream(selectedChannel.id, id),
            onClose: (id) => voice.closeStream(selectedChannel.id, id),
          },
          selfShare: voice.sharing && voice.shareLocalStream && inThisRoom
            ? { stream: voice.shareLocalStream, kbps: voice.shareKbps, onStop: voice.stopShare }
            : undefined,
          cameras: inThisRoom ? cameras : undefined,
          camerasOn: inThisRoom
            ? video.camerasOn
            : camerasOn([], voice.voicePartByChannel[selectedChannel.id]),
          onWatchCamera: inThisRoom ? video.watchCamera : undefined,
          cameraUnavailable: !inThisRoom
            ? t("voice.stage.camera_join_first")
            : !roomSupports("voice.camera.request") ? t("voice.stage.camera_old_hub") : undefined,
          soundboardChips: soundboardChipsByChannel[selectedChannel.id],
        } : undefined}
        selectedConversation={dms.selectedConversation}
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
        sharedIn={shared.allianceId}
        messageUnavailable={messageUnavailable}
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
        onStartConversation={(pubkey, name) => {
          const displayName = name ?? people.get(pubkey)?.display_name;
          const hubUrl = visitorHubUrl(shared.members?.find((m) => m.public_key === pubkey), activeHubId)
            ?? hubLifecycle.hubs.find((h) => h.hub_id === activeHubId)?.hub_url;
          void dms.handleStartConversation(pubkey, hubUrl ? { hubUrl, identityId: pubkey, displayName } : undefined);
        }}
        dmPeerNames={dms.peerNames}
        mediaOutputDeviceId={voice.mediaOutputDeviceId || undefined}
        onBreadcrumbCategoryClick={onBreadcrumbCategoryClick}
        selfInvisible={selfInvisible}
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
          nameFor={(pk) => people.get(pk)?.display_name
            || Object.values(voice.voicePartByChannel).flat().find((p) => p.public_key === pk)?.display_name
            || pk.slice(0, 8)}
          onWatch={voice.openStream}
          onStopWatch={voice.closeStream}
          onClose={() => setShowHubStreams(false)}
        />
      )}
    </>
  );
}
