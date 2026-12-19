import { useState } from "react";
import { useTranslation } from "react-i18next";
import type React from "react";
import type { DragEndEvent } from "@dnd-kit/core";
import { formatPubkey, hubBannerUrl } from "@wavvon/core";
import type { Channel, TreeNode } from "@wavvon/core";
import { ChannelSidebar, camerasOn, useConfirm } from "@wavvon/ui";
import type { WhisperReplyBind } from "@wavvon/ui";
import { listRoles, listSoundboardClips } from "@platform";
import { activeHubLanding, activeHubSupports } from "../../platform/session";
import { hasDraft } from "../../utils/drafts";
import type { useVoice } from "../../hooks/useVoice";
import type { useVideo } from "../../hooks/useVideo";
import type { useWhisper } from "../../hooks/useWhisper";
import type { useVoiceMoveUx } from "@wavvon/ui";
import type { useNotificationPrefs } from "../../hooks/useNotificationPrefs";
import type { useHubLifecycle } from "../../hooks/useHubLifecycle";
import type { useDms } from "../../hooks/useDms";
import type { useAlliances } from "../../hooks/useAlliances";
import type { useScreenShare } from "../../hooks/useScreenShare";
import type { useChannelCrud } from "../../hooks/useChannelCrud";
import type { useChannelMessages } from "../../hooks/useChannelMessages";
import type { useHubAdmin } from "../../hooks/useHubAdmin";
import type { SoundboardChip, UnreadCounts } from "@wavvon/ui";
import type { AllianceSharedChannel, User } from "@shared/types";

type VoiceState = ReturnType<typeof useVoice>;
type VideoState = ReturnType<typeof useVideo>;
type WhisperState = ReturnType<typeof useWhisper>;
type VoiceMoveUxState = ReturnType<typeof useVoiceMoveUx>;
type NotifyPrefsState = ReturnType<typeof useNotificationPrefs>;
type HubLifecycleState = ReturnType<typeof useHubLifecycle>;
type UnreadCountsState = UnreadCounts;
type DmsState = ReturnType<typeof useDms>;
type AlliancesState = ReturnType<typeof useAlliances>;
type ScreenShareState = ReturnType<typeof useScreenShare>;
type ChannelCrudState = ReturnType<typeof useChannelCrud>;
type ChannelMessagesState = ReturnType<typeof useChannelMessages>;
type HubAdminState = ReturnType<typeof useHubAdmin>;

export interface ChannelSidebarContainerProps {
  voice: VoiceState;
  video: VideoState;
  whisper: WhisperState;
  voiceMoveUx: VoiceMoveUxState;
  notifyPrefs: NotifyPrefsState;
  hubLifecycle: HubLifecycleState;
  onRequestRemoveHub: (hubId: string) => void;
  unreadCounts: UnreadCountsState;
  dms: DmsState;
  alliances: AlliancesState;
  screenShare: ScreenShareState;
  channelCrud: ChannelCrudState;
  channelMessages: ChannelMessagesState;
  hubAdmin: HubAdminState;

  view: "channels" | "dms";
  channels: Channel[];
  channelTree: TreeNode[];
  users: User[];
  publicKey: string | null;
  isAdmin: boolean;
  canCreateInvites: boolean;
  canOpenHubAdmin: boolean;
  canOpenHubAdminInvites: boolean;
  canManageRoles: boolean;
  canEditChannelPermissions: boolean;
  canMoveMembers: boolean;
  canUseSoundboard: boolean;
  canScreenShare: boolean;
  canUseCamera: boolean;
  silencedChannelIds: Set<string>;
  soundboardChipsByChannel: Record<string, SoundboardChip[]>;
  whisperReplyBind: WhisperReplyBind;
  onSetWhisperReplyBind: (bind: WhisperReplyBind) => void;
  onOpenQuickInvite: () => void;
  onOpenSetupTemplates: () => void;
  onChannelContextMenu: (e: React.MouseEvent, channel: Channel) => void;
  onOpenFriends: () => void;
  onOpenVoiceSettings: () => void;
  onChooseHomeHub?: () => void;
  onDragEnd: (event: DragEndEvent) => void;
  onSetChannelShown?: (channelIds: string[], shown: boolean) => Promise<void>;
  onChangeSurveyAnswers?: () => void;
}

// Wraps the shared ChannelSidebar (~90 flat props) so App.tsx threads whole
// hook-result objects instead — the ChannelSidebar prop surface itself is
// unchanged. Modeled on HubAdminContainer's `hubAdmin={...}` pattern
// (decisions.md state-access-design.md Phase 1). Also owns the two bits of
// UI-local state (hub dropdown, whisper panel) that only this component reads.
export function ChannelSidebarContainer({
  voice, video, whisper, voiceMoveUx, notifyPrefs, hubLifecycle, unreadCounts, onRequestRemoveHub,
  dms, alliances, screenShare, channelCrud, channelMessages, hubAdmin,
  view, channels, channelTree, users, publicKey, isAdmin, canCreateInvites, canOpenHubAdmin, canOpenHubAdminInvites,
  canManageRoles, canEditChannelPermissions, canMoveMembers, canUseSoundboard, canScreenShare, canUseCamera, silencedChannelIds,
  soundboardChipsByChannel, whisperReplyBind, onSetWhisperReplyBind,
  onOpenQuickInvite, onOpenSetupTemplates, onChannelContextMenu, onOpenFriends, onOpenVoiceSettings, onChooseHomeHub,
  onDragEnd, onSetChannelShown, onChangeSurveyAnswers,
}: ChannelSidebarContainerProps) {
  const { t } = useTranslation();
  // Inviting and editing a channel are the same grant on the hub: channels.manage.
  const canManageChannels = canCreateInvites;
  const [hubDropdownOpen, setHubDropdownOpen] = useState(false);
  const [showWhisperPanel, setShowWhisperPanel] = useState(false);
  // Our hub has to sign the grant, so its capability decides whether the
  // affordance exists at all. The owning hub's half is checked when the grant
  // is redeemed — asking every allied hub for its /info on every load would be
  // a request storm for a button almost nobody presses.
  const allianceVoice = activeHubSupports("voice.alliance");
  const activeHubUrl = hubLifecycle.hubs.find((h) => h.hub_id === hubLifecycle.activeHubId)?.hub_url ?? null;

  const { selectedChannel, handleSelectChannel, handleSelectAllianceChannel } = channelMessages;
  const { activeHubId, hubs, activeHubTimezone, pingByHub } = hubLifecycle;

  const { confirm, dialog } = useConfirm();

  return (
    <>
    {dialog}
    <ChannelSidebar
      view={view}
      activeHubId={activeHubId}
      hubs={hubs}
      channels={channels}
      selectedChannel={selectedChannel}
      unreadByChannel={unreadCounts.unreadByChannel}
      mentionsByChannel={unreadCounts.mentionsByChannel}
      collapsedCategories={notifyPrefs.collapsedCategories}
      voicePartByChannel={voice.voicePartByChannel}
      voiceChannelId={voice.voiceChannelId}
      voiceChannelNameHint={voiceMoveUx.voiceChannelNameHint}
      selfMuted={voice.selfMuted}
      selfDeafened={voice.selfDeafened}
      micBelowGate={voice.micBelowGate}
      onOpenVoiceSettings={onOpenVoiceSettings}
      onChooseHomeHub={onChooseHomeHub}
      users={users}
      dmPeerNames={dms.peerNames}
      publicKey={publicKey}
      pingByHub={pingByHub}
      hubBannerUrl={hubBannerUrl(activeHubUrl, activeHubSupports("hub.landing"), activeHubLanding())}
      isAdmin={isAdmin}
      canCreateInvites={canCreateInvites}
      canCreateChannels={canManageChannels}
      canOpenHubAdmin={canOpenHubAdmin}
      canOpenHubAdminInvites={canOpenHubAdminInvites}
      hubNotifyMode={notifyPrefs.hubNotifyMode}
      hubDropdownOpen={hubDropdownOpen}
      hubTimezone={activeHubTimezone}
      hideSilenced={notifyPrefs.hideSilenced}
      silencedChannelIds={silencedChannelIds}
      userAlliances={alliances.userAlliances}
      allianceChannels={alliances.allianceChannels}
      selectedAllianceChannel={alliances.selectedAllianceChannel}
      conversations={dms.conversations}
      selectedConversation={dms.selectedConversation}
      unreadDms={unreadCounts.unreadDms}
      channelTree={channelTree}
      effectiveNotifyMode={notifyPrefs.effectiveNotifyMode}
      onToggleCategoryCollapsed={(hubId, catId) =>
        notifyPrefs.setCollapsedCategories((prev) => {
          const m = { ...(prev[hubId] ?? {}) };
          if (m[catId]) delete m[catId]; else m[catId] = true;
          return { ...prev, [hubId]: m };
        })
      }
      onHubDropdownOpenChange={setHubDropdownOpen}
      onSetHubMode={(hubId, mode) => notifyPrefs.setHubMode(hubId, mode)}
      hubMuteUntil={notifyPrefs.muteDeadlines.hubs}
      onMuteHubUntil={(hubId, until) => notifyPrefs.setHubMode(hubId, "silent", until)}
      onToggleHideSilenced={notifyPrefs.toggleHideSilenced}
      onClearHubUnread={unreadCounts.clearHubUnread}
      onRemoveHub={onRequestRemoveHub}
      onOpenHubAdmin={() => void hubAdmin.openHubAdmin()}
      onOpenHubAdminInvites={() => { void hubAdmin.openHubAdmin(); hubAdmin.setHubAdminTab("invites"); }}
      onOpenQuickInvite={onOpenQuickInvite}
      onOpenSetupTemplates={isAdmin ? onOpenSetupTemplates : undefined}
      onOpenCreateChannel={(parentId, isCategory) => {
        channelCrud.setChannelSettingsCtx(null);
        channelCrud.setCreateChannelCtx({ parentId, isCategory });
        channelCrud.setCreateChannelError(null);
      }}
      onSelectChannel={handleSelectChannel}
      onChannelContextMenu={onChannelContextMenu}
      canOpenChannelSettings={isAdmin || canEditChannelPermissions || canManageChannels}
      onOpenChannelSettings={(channel) => {
        channelCrud.setCreateChannelCtx(null);
        channelCrud.setChannelSettingsCtx(channel);
        channelCrud.setChannelSettingsError(null);
      }}
      onVoiceJoin={(ch) => ch && void voice.handleVoiceJoin(ch.id)}
      voiceChannelsOnly={activeHubSupports("channels.voice")}
      onVoiceLeave={voice.handleVoiceLeave}
      onParticipantContextMenu={canMoveMembers ? (e, p, channelId) => {
        e.preventDefault();
        if (p.public_key === publicKey) return; // hide self — move your own voice by joining directly
        voiceMoveUx.setVoiceMoveMenu({
          pubkey: p.public_key,
          displayName: p.display_name || formatPubkey(p.public_key),
          position: { x: e.clientX, y: e.clientY },
          currentChannelId: channelId,
        });
      } : undefined}
      onSelectAllianceChannel={(a, c) => handleSelectAllianceChannel(a, c as AllianceSharedChannel)}
      onJoinAllianceVoice={allianceVoice ? (a, c) => void voice.handleAllianceVoiceJoin(
        a.id,
        c.channel_id,
        // The visitor dials the owning hub directly, so its operator sees
        // this IP. Name the address before anything is minted.
        (ownerHubUrl, channelName) => confirm({
          title: t("alliance.voice.confirm.title", { channel: channelName }),
          body: t("alliance.voice.confirm.body", { hub: ownerHubUrl }),
          confirmLabel: t("alliance.voice.confirm.join"),
        }),
      ) : undefined}
      onOpenFriends={onOpenFriends}
      onSelectConversation={dms.handleSelectConversation}
      onToggleSelfMute={voice.handleToggleMute}
      onToggleSelfDeafen={voice.handleToggleDeafen}
      onDragEnd={onDragEnd}
      onSetChannelShown={onSetChannelShown}
      onChangeSurveyAnswers={onChangeSurveyAnswers}
      voiceGains={voice.voiceGains}
      onSetVoiceGain={voice.handleSetVoiceGain}
      inboundWhispers={whisper.inboundWhispers}
      speaking={voice.voiceActiveUsers}
      cameraOn={camerasOn(screenShare.hubStreams)}
      hasDraft={hasDraft}
      canUseSoundboard={canUseSoundboard}
      onListSoundboardClips={listSoundboardClips}
      onTriggerSoundboardClip={voice.handleTriggerSoundboardClip}
      soundboardPlayingClipId={voice.soundboardPlayingClipId}
      soundboardChips={voice.voiceChannelId ? soundboardChipsByChannel[voice.voiceChannelId] ?? [] : []}
      sharing={screenShare.sharing}
      onScreenShare={canScreenShare || screenShare.sharing ? () => {
        if (screenShare.sharing) screenShare.handleStopShare();
        else screenShare.handleStartShare();
      } : undefined}
      screenShareUnavailableReason={activeHubSupports("streams.webrtc") ? undefined : t("voice.share.hub_too_old")}
      videoEnabled={video.videoEnabled}
      onToggleVideo={canUseCamera || video.videoEnabled ? video.handleToggleVideo : undefined}
      isWhispering={whisper.isWhispering}
      whisperTargets={whisper.whisperTargets}
      whisperLists={whisper.whisperLists}
      showWhisperPanel={showWhisperPanel}
      onToggleWhisperPanel={() => setShowWhisperPanel((p) => !p)}
      onCloseWhisperPanel={() => setShowWhisperPanel(false)}
      onStartWhisper={whisper.startWhisper}
      onStopWhisper={whisper.stopWhisper}
      onSaveWhisperList={whisper.saveWhisperList}
      onDeleteWhisperList={whisper.deleteWhisperList}
      onListWhisperRoles={() => listRoles().then((rs) => rs.map((r) => ({ id: r.id, name: r.name })))}
      whisperReplyBind={whisperReplyBind}
      onSetWhisperReplyBind={onSetWhisperReplyBind}
      whisperOptout={whisper.whisperOptout}
      onSetWhisperOptout={whisper.setWhisperOptout}
    />
    </>
  );
}
