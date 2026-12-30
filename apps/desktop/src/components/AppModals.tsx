import { useHubCapabilities } from "../hooks/useHubCapabilities";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { allianceActions } from "../hooks/hubAdminActions";
import {
  AddHubModal,
  homeHubMissing,
  AdmissionChallenge,
  ApplicationPreview,
  ChannelContextMenu,
  ChannelSettingsModal,
  EditDescriptionModal,
  EventComposer,
  FriendsModal,
  HubSetupWizard,
  BannerEditModal,
  KeyboardShortcuts,
  RemoveHubModal,
  Lightbox,
  PollComposer,
  QuickInviteModal,
  invitePermissions,
  UserContextMenu,
  type CreateEventPayload,
  type HubEvent,
  type HubIcon,
  type Poll,
  EncryptionWarningModal, ScreenShareModal, ChannelPalette, createChannelsReason, holds } from "@wavvon/ui";
import type {
  Channel,
  ChallengePrompt,
  ChallengeResult,
  ForumTagDef,
  Friend,
  Hub,
  InviteInfo,
  NotifyMode,
  PublicHubProfile,
  RoleInfo,
  SurveySubmitResult,
  User,
} from "../types";
import { DISCOVERY_URL } from "../constants";
import type { useAddHubFlow } from "../hooks/useAddHubFlow";
import type { useChannelCrud } from "../hooks/useChannelCrud";
import type { useVoice } from "../hooks/useVoice";
import type { EncryptionWarning, Keybindings, MemberHistoryEntry } from "@wavvon/ui";
import { ScreenShareOverlay } from "./ScreenShareOverlay";
import { SurveyComponent } from "./Survey";
import { useIdentityStatus } from "../hooks/useIdentityStatus";

// Every modal, overlay and context menu the app can put over itself.
//
// They used to sit at the bottom of App.tsx, ~275 lines of `{showX && <XModal/>}`
// between the layout and the closing tag — the desktop twin of the move that
// left web's App.tsx on 2026-08-31. Nothing here holds state: each block reads a
// flag and a handful of handlers, which is what makes them movable.
//
// Where a hook already owns a cluster of the values (add-hub, channel CRUD,
// voice) the whole hook return travels as one prop instead of being flattened
// into thirty: the same type safety through `ReturnType`, far less prop plumbing
// to keep in sync. The JSX below is the original text unchanged apart from those
// prefixes — a move, not a rewrite, and reviewable as one.
export interface AppModalsProps {
  // Hook bundles
  addHub: ReturnType<typeof useAddHubFlow>;
  channelCrud: ReturnType<typeof useChannelCrud>;
  voice: ReturnType<typeof useVoice>;

  // Shared context
  hubs: Hub[];
  activeHubId: string | null;
  channels: Channel[];
  users: User[];
  publicKey: string | null;
  isAdmin: boolean;
  myRoles: RoleInfo[];
  error: string | null;
  setToast: (v: string | null) => void;
  showNotice: (msg: string, undo?: () => void) => void;

  // Add a hub / admission challenge / approval survey
  setShowDiscover: (v: boolean) => void;
  pendingSurveyHubId: string | null;
  setPendingSurveyHubId: (v: string | null) => void;
  setMyApprovalStatus: (v: "pending") => void;

  // Invites and friends
  showQuickInvite: boolean;
  setShowQuickInvite: (v: boolean) => void;
  showFriends: boolean;
  setShowFriends: (v: boolean) => void;
  startDmWithAndClose: (targetKey: string, targetHubUrl?: string | null, name?: string | null) => void | Promise<void>;

  // Composers
  eventComposerChannelId: string | null;
  setEventComposerChannelId: (v: string | null) => void;
  pollComposerChannelId: string | null;
  setPollComposerChannelId: (v: string | null) => void;
  createEventForComposer: (payload: CreateEventPayload) => Promise<HubEvent>;
  createPollForComposer: (channelId: string, question: string, options: string[], id: string) => Promise<Poll>;

  // Channel context menu
  contextMenu: { x: number; y: number; channel: Channel } | null;
  setContextMenu: (v: null) => void;
  effectiveNotifyMode: (hubId: string, channelId: string) => NotifyMode;
  setChannelMode: (hubId: string, channelId: string, mode: NotifyMode, until?: number) => void;
  muteUntil: (hubId: string, channelId: string) => number | undefined;

  // First-run wizard
  showHubSetupWizard: boolean;
  closeHubSetupWizard: (hubId: string) => void;
  handleHubSetupWizardComplete: (firstChannelId: string | null) => void | Promise<void>;

  // Channel palette
  paletteOpen: boolean;
  paletteChannels: Channel[];
  setPaletteOpen: (v: boolean) => void;
  onSelectChannel: (channel: Channel) => void;

  // User context menu
  userContextMenu: { x: number; y: number; user: User } | null;
  setUserContextMenu: (v: null) => void;
  blockedUsers: Set<string>;
  refreshMembers: () => void | Promise<void>;
  handleUserDm: (u: User) => void | Promise<void>;
  handleUserAddFriend: (u: User) => void | Promise<void>;
  toggleBlockUser: (pubkey: string) => void;
  handleDiscoverJoin: (url: string, code: string) => void;

  // Image lightbox
  lightbox: { src: string; alt: string } | null;
  setLightbox: (v: null) => void;
  removeHubConfirm: ReturnType<typeof import("../hooks/useRemoveHubConfirm").useRemoveHubConfirm>;
  onOpenHomeHubSettings: () => void;

  // DM encryption warning
  encryptionWarning: EncryptionWarning | null;

  // Keyboard shortcuts
  showKeyboardShortcuts: boolean;
  setShowKeyboardShortcuts: (v: boolean) => void;
  keybindings: Keybindings;
}

export function AppModals(p: AppModalsProps) {
  const {
    addHub,
    channelCrud,
    voice,
    hubs,
    activeHubId,
    channels,
    users,
    publicKey,
    isAdmin,
    myRoles,
    error,
    setToast,
    showNotice,
    setShowDiscover,
    pendingSurveyHubId,
    setPendingSurveyHubId,
    setMyApprovalStatus,
    showQuickInvite,
    setShowQuickInvite,
    showFriends,
    setShowFriends,
    startDmWithAndClose,
    eventComposerChannelId,
    setEventComposerChannelId,
    pollComposerChannelId,
    setPollComposerChannelId,
    createEventForComposer,
    createPollForComposer,
    contextMenu,
    setContextMenu,
    effectiveNotifyMode,
    setChannelMode,
    muteUntil,
    showHubSetupWizard,
    closeHubSetupWizard,
    handleHubSetupWizardComplete,
    paletteOpen, paletteChannels,
    setPaletteOpen,
    onSelectChannel,
    userContextMenu,
    setUserContextMenu,
    blockedUsers,
    refreshMembers,
    handleUserDm,
    handleUserAddFriend,
    toggleBlockUser,
    handleDiscoverJoin,
    lightbox,
    setLightbox,
    encryptionWarning,
    showKeyboardShortcuts,
    setShowKeyboardShortcuts,
    keybindings,
  } = p;
  const { t } = useTranslation();
  const identityStatus = useIdentityStatus();
  const hubCaps = useHubCapabilities(hubs.find((h) => h.hub_id === activeHubId)?.hub_url ?? null);
  const myMaxPriority = myRoles.reduce((m, r) => Math.max(m, r.priority), 0);
  const canManageRoles = isAdmin || myRoles.some((r) => r.permissions?.includes("roles.manage"));
  const canEditChannelPermissions =
    canManageRoles || myRoles.some((r) => r.permissions?.includes("channels.permissions"));
  const canManageChannels = isAdmin || myRoles.some((r) => r.permissions?.includes("channels.manage"));
  const challenge = addHub.admissionChallenge;

  return (
    <>
      {/* Rendered first: the challenge and survey are later siblings with the same z-index, so they stack above it. */}
      {addHub.showAddHub && (
        <AddHubModal
          hubUrl={addHub.hubUrl}
          onHubUrlChange={addHub.handleHubUrlChange}
          hubPreview={addHub.hubPreview}
          loading={addHub.loading}
          error={error}
          onAdd={() => addHub.handleAddHub()}
          onClose={() => { addHub.setShowAddHub(false); addHub.setHubUrl(""); addHub.setInviteCode(""); }}
          onBrowse={DISCOVERY_URL ? () => { addHub.setShowAddHub(false); setShowDiscover(true); } : undefined}
          directoryUnavailable={!DISCOVERY_URL}
        />
      )}

      {challenge && (
        <AdmissionChallenge
          fetchPrompt={() => invoke<ChallengePrompt>("challenge_fetch", { hubUrl: challenge.hubUrl, pubkey: challenge.pubkey })}
          submit={(id, answer) => invoke<ChallengeResult>("challenge_submit", { hubUrl: challenge.hubUrl, id, pubkey: challenge.pubkey, answer })}
          onPassed={(token) => {
            addHub.setAdmissionChallenge(null);
            addHub.handleAddHub(token);
          }}
          onCancel={() => {
            addHub.setAdmissionChallenge(null);
            addHub.setLoading(false);
          }}
        />
      )}

      {addHub.applicationPreview && (
        <ApplicationPreview
          hubName={addHub.applicationPreview.hubName}
          form={addHub.applicationPreview.form}
          onJoin={() => {
            addHub.setApplicationPreview(null);
            addHub.handleAddHub(undefined, true);
          }}
          onCancel={() => addHub.setApplicationPreview(null)}
        />
      )}

      {pendingSurveyHubId && (() => {
        const surveyHub = hubs.find((h) => h.hub_id === pendingSurveyHubId);
        if (!surveyHub) return null;
        return (
          <SurveyComponent
            hubUrl={surveyHub.hub_url}
            onComplete={(result: SurveySubmitResult) => {
              setPendingSurveyHubId(null);
              if (result.next_state === "pending") {
                setMyApprovalStatus("pending");
              }
            }}
          />
        );
      })()}

      {showQuickInvite && activeHubId && (
        <QuickInviteModal
          activeHubUrl={hubs.find((h) => h.hub_id === activeHubId)?.hub_url ?? ""}
          myMaxPriority={myMaxPriority}
          canGrantRole={invitePermissions((p) => isAdmin || myRoles.some((r) => r.permissions?.includes(p))).grantRole}
          onClose={() => setShowQuickInvite(false)}
          actions={{
            listRoles: () => invoke<RoleInfo[]>("list_roles"),
            createInvite: (maxUses, expiresInSeconds, grantRoleId) =>
              invoke<InviteInfo>("create_invite", { maxUses, expiresInSeconds, grantRoleId }),
          }}
        />
      )}

      {showFriends && (
        <FriendsModal
          actions={{
            listFriends: () => invoke<Friend[]>("list_friends"),
            listPendingFriendRequests: () => invoke<Friend[]>("list_pending_friends"),
            sendFriendRequest: (targetPublicKey, hubUrl) =>
              invoke("send_friend_request", { targetPublicKey, friendHubUrl: hubUrl ?? null, displayName: null }),
            acceptFriendRequest: (fromPublicKey) => invoke("accept_friend", { fromPublicKey }),
            removeFriend: (targetPublicKey) => invoke("remove_friend", { targetPublicKey }),
          }}
          onMessage={startDmWithAndClose}
          onToast={(msg) => showNotice(msg)}
          onClose={() => setShowFriends(false)}
        />
      )}

      {eventComposerChannelId && (
        <EventComposer
          channelId={eventComposerChannelId}
          channels={channels}
          canHubWide={holds(myRoles, "events.create")}
          advancedFieldsSupported
          onSubmit={createEventForComposer}
          onCreated={() => {}}
          onClose={() => setEventComposerChannelId(null)}
        />
      )}

      {pollComposerChannelId && (
        <PollComposer
          channelId={pollComposerChannelId}
          onCreatePoll={createPollForComposer}
          onCreated={() => {}}
          onClose={() => setPollComposerChannelId(null)}
        />
      )}

      {contextMenu && (
        <ChannelContextMenu
          menu={contextMenu}
          activeHubId={activeHubId}
          effectiveNotifyMode={effectiveNotifyMode}
          onSetNotifyMode={(hubId, channelId, mode) => setChannelMode(hubId, channelId, mode)}
          muteUntil={muteUntil}
          onMuteUntil={(hubId, channelId, until) => setChannelMode(hubId, channelId, "silent", until)}
          onClose={() => setContextMenu(null)}
          onCopyLink={async (channel) => {
            const hubUrl = hubs.find((h) => h.hub_id === activeHubId)?.hub_url;
            if (!hubUrl) return;
            const link = `wavvon://${hubUrl.replace(/^https?:\/\//, "")}/channel/${channel.id}`;
            try {
              await navigator.clipboard.writeText(link);
              showNotice(t("message.action.link_copied"));
            } catch (e) {
              setToast(String(e));
            }
          }}
          onCreateEvent={contextMenu.channel.allied || holds(myRoles, "events.create") ? (channel) => setEventComposerChannelId(channel.id) : undefined}
          onCreatePoll={
            contextMenu.channel.allied || isAdmin || myRoles.some((r) => r.permissions?.includes("messages.send"))
              ? (channel) => setPollComposerChannelId(channel.id)
              : undefined
          }
          onRenameTempRoom={
            contextMenu.channel.is_temporary && contextMenu.channel.owner_pubkey === publicKey && !isAdmin
              ? channelCrud.handleRenameChannel
              : undefined
          }
          onEditBanner={channelCrud.setBannerEditChannel}
          onCreateChannelIn={canManageChannels ? (parentId) => channelCrud.openCreateChannelUnder(parentId) : undefined}
          onCreateChannel={canManageChannels ? () => channelCrud.openCreateChannelUnder(null) : undefined}
          onCreateCategory={canManageChannels ? () => channelCrud.openCreateChannelUnder(null, true) : undefined}
          createDisabledReason={canManageChannels ? undefined : createChannelsReason(t)}
          onEditChannel={canManageChannels || canEditChannelPermissions ? channelCrud.setChannelSettingsModal : undefined}
          onDeleteChannel={canManageChannels ? (channel) => channelCrud.handleDeleteChannel(channel.id) : undefined}
        />
      )}

      {channelCrud.editDescriptionChannel && (
        <EditDescriptionModal
          channel={channelCrud.editDescriptionChannel}
          description={channelCrud.editDescriptionValue}
          onDescriptionChange={channelCrud.setEditDescriptionValue}
          onSave={channelCrud.handleSaveDescription}
          onClose={() => channelCrud.setEditDescriptionChannel(null)}
        />
      )}

      {channelCrud.bannerEditChannel && (
        <BannerEditModal
          channel={channelCrud.bannerEditChannel}
          onSave={channelCrud.handleSaveBannerUrl}
          onClose={() => channelCrud.setBannerEditChannel(null)}
        />
      )}

      {lightbox && (
        <Lightbox
          src={lightbox.src}
          alt={lightbox.alt}
          onClose={() => setLightbox(null)}
        />
      )}

      {(channelCrud.showCreateChannel || channelCrud.channelSettingsModal) && (
        <ChannelSettingsModal
          channel={channelCrud.channelSettingsModal}
          createParentId={channelCrud.newChannelParentId}
          createParentName={channelCrud.newChannelParentId ? (channels.find((c) => c.id === channelCrud.newChannelParentId)?.name ?? null) : null}
          createInitialIsCategory={channelCrud.createIsCategory}
          saving={channelCrud.channelSettingsModal ? channelCrud.channelSettingsSaving : channelCrud.createChannelLoading}
          deleting={channelCrud.channelSettingsDeleting}
          error={channelCrud.channelSettingsModal ? channelCrud.channelSettingsError : channelCrud.createChannelError}
          canEditChannelPermissions={canEditChannelPermissions}
          isAdmin={isAdmin}
          canManageChannel={canManageChannels}
          myMaxPriority={myMaxPriority}
          hubUrl={hubs.find((h) => h.hub_id === activeHubId)?.hub_url}
          voiceChannels={hubCaps.includes("channels.voice")}
          slowmode={hubCaps.includes("channels.slowmode")}
          browse={hubCaps.includes("channels.browse")}
          onSave={channelCrud.channelSettingsModal ? channelCrud.handleSaveChannelSettings : channelCrud.handleCreateChannel}
          onDelete={channelCrud.handleDeleteChannelSettings}
          onClose={() => {
            channelCrud.setShowCreateChannel(false); channelCrud.setCreateChannelError(null);
            channelCrud.setChannelSettingsModal(null); channelCrud.setChannelSettingsError(null);
          }}
          permissionsActions={channelCrud.channelPermissionsTabActions}
          bansActions={channelCrud.channelBansTabActions}
          canBanInChannel={isAdmin || myRoles.some((r) => r.permissions?.includes("moderation.ban.permanent"))}
          bansUsers={users}
          bansSupportReason
          talkPowerActions={channelCrud.channelTalkPowerTabActions}
          allianceActions={allianceActions}
          listHubIcons={() => invoke<HubIcon[]>("list_hub_icons")}
          bannerUploadSupported={true}
          listForumTags={(channelId) => invoke<ForumTagDef[]>("forum_list_tags", { channelId })}
          forumTagsActions={{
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
          }}
        />
      )}

      {showHubSetupWizard && activeHubId && (
        <HubSetupWizard
          actions={{ onCreateChannel: channelCrud.createChannelForWizard }}
          voiceChannels={hubCaps.includes("channels.voice")}
          onDismiss={() => closeHubSetupWizard(activeHubId)}
          onComplete={handleHubSetupWizardComplete}
        />
      )}

      {paletteOpen && (
        <ChannelPalette
          channels={paletteChannels}
          onClose={() => setPaletteOpen(false)}
          onSelect={(c) => { setPaletteOpen(false); onSelectChannel(c); }}
        />
      )}

      {userContextMenu && (
        <UserContextMenu
          user={userContextMenu.user}
          activeHubId={activeHubId}
          publicKey={publicKey}
          can={(p) => holds(myRoles, p)}
          canManageRoles={canManageRoles}
          myMaxPriority={myMaxPriority}
          blockedUsers={blockedUsers}
          position={{ x: userContextMenu.x, y: userContextMenu.y }}
          onClose={() => setUserContextMenu(null)}
          onToast={showNotice}
          onError={setToast}
          onRolesChanged={() => { if (holds(myRoles, "members.read")) void refreshMembers(); }}
          actions={{
            listRoles: () => invoke<RoleInfo[]>("list_roles"),
            listUserRoles: (pubkey) => invoke<RoleInfo[]>("list_user_roles", { targetPublicKey: pubkey }),
            assignRole: (pubkey, roleId) => invoke("assign_role", { targetPublicKey: pubkey, roleId }),
            removeRole: (pubkey, roleId) => invoke("unassign_role", { targetPublicKey: pubkey, roleId }),
            muteUser: (pubkey) => invoke("mute_user_cmd", { targetPublicKey: pubkey, reason: null }),
            kickUser: (pubkey) => invoke("kick_user_cmd", { targetPublicKey: pubkey, reason: null }),
            banUser: (pubkey, seconds) => invoke("ban_user_cmd", { targetPublicKey: pubkey, reason: null, durationSeconds: seconds ?? null }),
            timeoutUser: (pubkey, seconds) => invoke("timeout_user_cmd", { targetPublicKey: pubkey, durationSeconds: seconds, reason: null }),
            fetchMemberHistory: (pubkey) => invoke<MemberHistoryEntry[]>("fetch_member_history", { pubkey }),
            dm: handleUserDm,
            homeHubReason: homeHubMissing(identityStatus) ? t("identity.needs_home_hub") : undefined,
            addFriend: handleUserAddFriend,
            toggleBlock: toggleBlockUser,
            fetchPublicProfile: (pubkey) => invoke<PublicHubProfile | null>("fetch_public_profile", {
              hubUrl: hubs.find((h) => h.hub_id === activeHubId)?.hub_url ?? "",
              pubkey,
            }),
            joinHub: handleDiscoverJoin,
          }}
        />
      )}

      <ScreenShareOverlay
        ref={voice.screenShareViewerRef}
        streams={voice.openedStreams}
        mediaOutputDeviceId={voice.mediaOutputDeviceId || undefined}
        nameFor={(pk) =>
          users.find((u) => u.public_key === pk)?.display_name
          || Object.values(voice.voicePartByChannel).flat().find((p) => p.public_key === pk)?.display_name
          || pk.slice(0, 8)}
      />

      {voice.showSharePicker && (
        <ScreenShareModal
          loadLimits={voice.loadStreamLimits}
          audienceChoice={voice.shareAudienceChoice}
          onStart={voice.handleShareStart}
          onCancel={() => voice.setShowSharePicker(false)}
        />
      )}

      {p.removeHubConfirm.pending && (
        <RemoveHubModal
          hubName={p.removeHubConfirm.pending.hubName}
          homeHub={p.removeHubConfirm.homeHub}
          onLeaveHub={
            p.removeHubConfirm.canLeave ? () => void p.removeHubConfirm.leave() : undefined
          }
          leaveNeedsInvite={p.removeHubConfirm.leaveNeedsInvite}
          onOpenHomeHubSettings={p.onOpenHomeHubSettings}
          onConfirm={() => void p.removeHubConfirm.confirm()}
          onCancel={p.removeHubConfirm.cancel}
        />
      )}

      {encryptionWarning && <EncryptionWarningModal {...encryptionWarning} />}

      {showKeyboardShortcuts && (
        <KeyboardShortcuts bindings={keybindings} onClose={() => setShowKeyboardShortcuts(false)} />
      )}
    </>
  );
}
