import { useHubInfo } from "../hooks/useHubCapabilities";
import type React from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Dispatch, SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import type { DragEndEvent } from "@dnd-kit/core";
import { ChannelSidebar, camerasOn, canOpenHubAdmin, useConfirm } from "@wavvon/ui";
import type { VoiceMoveMenuState, SoundboardChip, WhisperReplyBind, UnreadCounts } from "@wavvon/ui";
import { formatPubkey, hubBannerUrl, type TreeNode } from "@wavvon/core";
import { hasDraft } from "../utils/drafts";
import type {
  Channel,
  User,
  RoleInfo,
  AllianceInfo,
  AllianceSharedChannel,
  NotifyMode,
} from "../types";
import type { useVoice } from "../hooks/useVoice";
import type { useVideo } from "../hooks/useVideo";
import type { useWhisper } from "../hooks/useWhisper";
import type { useSoundboard } from "../hooks/useSoundboard";
import type { useNotificationPrefs } from "../hooks/useNotificationPrefs";
import type { useHubLifecycle } from "../hooks/useHubLifecycle";
import type { useChannelMessages } from "../hooks/useChannelMessages";
import type { useDms } from "../hooks/useDms";

interface Props {
  onRequestRemoveHub: (hubId: string) => void;
  onOpenSetupTemplates: () => void;
  view: "channels" | "dms";
  channels: Channel[];
  users: User[];
  publicKey: string | null;
  isAdmin: boolean;
  myRoles: RoleInfo[];
  collapsedCategories: Record<string, Record<string, boolean>>;
  onToggleCategoryCollapsed: (hubId: string, categoryId: string) => void;
  voiceChannelNameHint: string | null;
  setVoiceChannelNameHint: (name: string | null) => void;
  setVoiceMoveMenu: (menu: VoiceMoveMenuState | null) => void;
  hubDropdownOpen: boolean;
  setHubDropdownOpen: (v: boolean) => void;
  hideSilenced: boolean;
  setHideSilenced: Dispatch<SetStateAction<boolean>>;
  silencedChannelIds: Set<string>;
  userAlliances: AllianceInfo[];
  allianceChannels: Record<string, AllianceSharedChannel[]>;
  channelTree: TreeNode[];
  effectiveNotifyMode: (hubId: string, channelId: string) => NotifyMode;
  clearHubFirstNotify: (hubId: string) => void;
  openHubAdmin: () => void;
  openHubAdminInvites: () => void;
  setShowQuickInvite: (v: boolean) => void;
  openCreateChannelUnder: (parentId: string | null, isCategory?: boolean) => void;
  onChannelContextMenu: (e: React.MouseEvent, channel: Channel) => void;
  setShowCreateChannel: (v: boolean) => void;
  setChannelSettingsModal: (channel: Channel | null) => void;
  leaveVoiceChannel: () => void;
  canMoveMembers: boolean;
  openFriends: () => void;
  openVoiceSettings: () => void;
  onChooseHomeHub?: () => void;
  onDragEnd: (event: DragEndEvent) => void;
  onSetChannelShown?: (channelIds: string[], shown: boolean) => Promise<void>;
  onChangeSurveyAnswers?: () => void;
  showWhisperPanel: boolean;
  setShowWhisperPanel: Dispatch<SetStateAction<boolean>>;
  soundboardChipsByChannel: Record<string, SoundboardChip[]>;
  whisperReplyBind: WhisperReplyBind;
  onSetWhisperReplyBind: (bind: WhisperReplyBind) => void;

  voice: ReturnType<typeof useVoice>;
  video: ReturnType<typeof useVideo>;
  whisper: ReturnType<typeof useWhisper>;
  soundboard: ReturnType<typeof useSoundboard>;
  notifyPrefs: ReturnType<typeof useNotificationPrefs>;
  hubLifecycle: ReturnType<typeof useHubLifecycle>;
  channelMessages: ReturnType<typeof useChannelMessages>;
  unreadCounts: UnreadCounts;
  dms: ReturnType<typeof useDms>;
}

// Absorbs the ~90-prop ChannelSidebar call site: grouped hook-result objects
// (voice, video, whisper, soundboard, notifyPrefs, hubLifecycle,
// channelMessages, unreadCounts, dms) stand in for the flat prop list, and
// the small composed callbacks that used to live inline in App's JSX (they
// each only close over values already in one of those groups or the
// singular props here) move in with them. ChannelSidebar's own prop surface
// is untouched.
export function ChannelSidebarContainer({
  view, channels, users, publicKey, isAdmin, myRoles, onOpenSetupTemplates,
  collapsedCategories, onToggleCategoryCollapsed,
  voiceChannelNameHint, setVoiceChannelNameHint, setVoiceMoveMenu,
  hubDropdownOpen, setHubDropdownOpen,
  hideSilenced, setHideSilenced, silencedChannelIds,
  userAlliances, allianceChannels,
  channelTree, effectiveNotifyMode, clearHubFirstNotify,
  openHubAdmin, openHubAdminInvites, setShowQuickInvite,
  openCreateChannelUnder, onChannelContextMenu,
  setShowCreateChannel, setChannelSettingsModal,
  leaveVoiceChannel, canMoveMembers, openFriends, openVoiceSettings, onChooseHomeHub, onDragEnd,
  onSetChannelShown, onChangeSurveyAnswers,
  showWhisperPanel, setShowWhisperPanel, soundboardChipsByChannel,
  whisperReplyBind, onSetWhisperReplyBind,
  onRequestRemoveHub,
  voice, video, whisper, soundboard, notifyPrefs, hubLifecycle, channelMessages,
  unreadCounts, dms,
}: Props) {
  const canOpenChannelSettings =
    isAdmin ||
    myRoles.some(
      (r) =>
        r.permissions?.includes("roles.manage") ||
        r.permissions?.includes("channels.permissions") ||
        r.permissions?.includes("channels.manage"),
    );
  const canCreateInvites = isAdmin || myRoles.some((r) => r.permissions?.includes("channels.manage"));
  const canDo = (p: string) => isAdmin || myRoles.some((r) => r.permissions?.includes(p));
  const canUseSoundboard = isAdmin || myRoles.some((r) => r.permissions?.includes("voice.soundboard.use"));
  const { t } = useTranslation();
  const { confirm, dialog } = useConfirm();

  // Offered only where our own hub can mint the grant; the owning hub's half
  // is checked at join time, by name.
  const activeHubUrl = hubLifecycle.hubs.find((h) => h.hub_id === hubLifecycle.activeHubId)?.hub_url ?? null;
  const { capabilities: caps, landing } = useHubInfo(activeHubUrl);
  const allianceVoice = caps.includes("voice.alliance");
  const voiceChannelsOnly = caps.includes("channels.voice");
  // Separate grants only where the hub says so; elsewhere voice.join covers both.
  const mediaPerms = caps.includes("voice.media.permissions");
  const hasPerm = (p: string) => isAdmin || myRoles.some((r) => r.permissions?.includes(p));
  const canScreenShare = !mediaPerms || hasPerm("voice.screen_share");
  const canUseCamera = !mediaPerms || hasPerm("voice.camera");

  return (
    <>
    {dialog}
    <ChannelSidebar
      view={view}
      activeHubId={hubLifecycle.activeHubId}
      hubs={hubLifecycle.hubs}
      channels={channels}
      selectedChannel={channelMessages.selectedChannel}
      unreadByChannel={unreadCounts.unreadByChannel}
      mentionsByChannel={unreadCounts.mentionsByChannel}
      collapsedCategories={collapsedCategories}
      voicePartByChannel={voice.voicePartByChannel}
      voiceChannelId={voice.voiceChannelId}
      voiceChannelNameHint={voiceChannelNameHint}
      selfMuted={voice.selfMuted}
      selfDeafened={voice.selfDeafened}
      micBelowGate={voice.micBelowGate}
      onOpenVoiceSettings={openVoiceSettings}
      onChooseHomeHub={onChooseHomeHub}
      users={users}
      dmPeerNames={dms.peerNames}
      publicKey={publicKey}
      pingByHub={hubLifecycle.pingByHub}
      hubBannerUrl={hubBannerUrl(activeHubUrl, caps.includes("hub.landing"), landing)}
      isAdmin={isAdmin}
      canOpenChannelSettings={canOpenChannelSettings}
      canCreateInvites={canCreateInvites}
      canCreateChannels={canDo("channels.manage")}
      canOpenHubAdmin={canOpenHubAdmin(canDo)}
      canOpenHubAdminInvites={canDo("invites.manage")}
      hasDraft={hasDraft}
      hubNotifyMode={notifyPrefs.hubNotifyMode}
      hubDropdownOpen={hubDropdownOpen}
      hubTimezone={hubLifecycle.activeHubTimezone}
      hideSilenced={hideSilenced}
      silencedChannelIds={silencedChannelIds}
      userAlliances={userAlliances}
      allianceChannels={allianceChannels}
      selectedAllianceChannel={channelMessages.selectedAllianceChannel}
      conversations={dms.conversations}
      selectedConversation={dms.selectedConversation}
      unreadDms={unreadCounts.unreadDms}
      channelTree={channelTree}
      effectiveNotifyMode={effectiveNotifyMode}
      onToggleCategoryCollapsed={onToggleCategoryCollapsed}
      onHubDropdownOpenChange={setHubDropdownOpen}
      onSetHubMode={(hubId, mode) => notifyPrefs.setHubMode(hubId, mode)}
      hubMuteUntil={notifyPrefs.muteDeadlines.hubs}
      onMuteHubUntil={(hubId, until) => notifyPrefs.setHubMode(hubId, "silent", until)}
      onClearHubUnread={(hubId) => { unreadCounts.clearHubUnread(hubId); clearHubFirstNotify(hubId); }}
      onRemoveHub={onRequestRemoveHub}
      onOpenHubAdmin={() => { setHubDropdownOpen(false); openHubAdmin(); }}
      onOpenHubAdminInvites={() => { setHubDropdownOpen(false); openHubAdminInvites(); }}
      onOpenQuickInvite={() => setShowQuickInvite(true)}
      onOpenSetupTemplates={isAdmin ? onOpenSetupTemplates : undefined}
      onOpenCreateChannel={openCreateChannelUnder}
      onSelectChannel={channelMessages.selectChannel}
      onChannelContextMenu={onChannelContextMenu}
      onOpenChannelSettings={(ch) => { setShowCreateChannel(false); setChannelSettingsModal(ch); }}
      onVoiceJoin={voice.handleVoiceJoin}
      voiceChannelsOnly={voiceChannelsOnly}
      onVoiceLeave={leaveVoiceChannel}
      onParticipantContextMenu={canMoveMembers ? (e, p, channelId) => {
        e.preventDefault();
        if (p.public_key === publicKey) return; // hide self — move your own voice by joining directly
        setVoiceMoveMenu({
          pubkey: p.public_key,
          displayName: p.display_name || formatPubkey(p.public_key),
          position: { x: e.clientX, y: e.clientY },
          currentChannelId: channelId,
        });
      } : undefined}
      onSelectAllianceChannel={channelMessages.selectAllianceChannel}
      onJoinAllianceVoice={allianceVoice ? (a, c) => {
        void voice.handleAllianceVoiceJoin(a.id, c.channel_id, (ownerHubUrl, channelName) => confirm({
          title: t("alliance.voice.confirm.title", { channel: channelName }),
          body: t("alliance.voice.confirm.body", { hub: ownerHubUrl }),
          confirmLabel: t("alliance.voice.confirm.join"),
        })).then((name) => { if (name) setVoiceChannelNameHint(name); });
      } : undefined}
      onSelectConversation={dms.selectConversation}
      onOpenFriends={openFriends}
      onToggleSelfMute={voice.toggleSelfMute}
      onToggleSelfDeafen={voice.toggleSelfDeafen}
      onDragEnd={onDragEnd}
      onSetChannelShown={onSetChannelShown}
      onChangeSurveyAnswers={onChangeSurveyAnswers}
      onToggleHideSilenced={() => setHideSilenced((v) => !v)}
      sharing={voice.sharing}
      onScreenShare={canScreenShare || voice.sharing ? voice.handleScreenShare : undefined}
      screenShareUnavailableReason={voice.streamsWebrtc === false ? t("voice.share.hub_too_old") : undefined}
      voiceGains={voice.voiceGains}
      onSetVoiceGain={voice.setVoiceGain}
      inboundWhispers={whisper.inboundWhispers}
      speaking={voice.speakingPubkeys}
      cameraOn={camerasOn(voice.hubStreams)}
      isWhispering={whisper.isWhispering}
      whisperTargets={whisper.whisperTargets}
      whisperLists={whisper.whisperLists}
      showWhisperPanel={showWhisperPanel}
      onToggleWhisperPanel={() => setShowWhisperPanel((p) => !p)}
      onCloseWhisperPanel={() => setShowWhisperPanel(false)}
      onStartWhisper={whisper.startWhisper}
      onStopWhisper={whisper.stopWhisper}
      onSaveWhisperList={whisper.saveWhisperList}
      onListWhisperRoles={() =>
        invoke<RoleInfo[]>("list_roles").then((rs) => rs.map((r) => ({ id: r.id, name: r.name })))
      }
      onDeleteWhisperList={whisper.deleteWhisperList}
      whisperReplyBind={whisperReplyBind}
      onSetWhisperReplyBind={onSetWhisperReplyBind}
      whisperOptout={whisper.whisperOptout}
      onSetWhisperOptout={whisper.setWhisperOptout}
      videoEnabled={video.videoEnabled}
      onToggleVideo={!canUseCamera && !video.videoEnabled ? undefined : (deviceId) => (video.videoEnabled ? video.disableVideo() : video.enableVideo(deviceId))}
      canUseSoundboard={canUseSoundboard}
      onListSoundboardClips={soundboard.listClips}
      onTriggerSoundboardClip={soundboard.triggerClip}
      soundboardPlayingClipId={soundboard.playingClipId}
      soundboardChips={voice.voiceChannelId ? soundboardChipsByChannel[voice.voiceChannelId] ?? [] : []}
    />
    </>
  );
}
