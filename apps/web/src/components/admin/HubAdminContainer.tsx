import { useMemo } from "react";
import { adminRecoveryQueue } from "../../platform/commands/recovery";
import { clientForToken } from "../../platform/hubClients";
import { activeSession } from "../../platform/session";
import { hubCall, searchMemberKeys, activeHubSupports, badgeCatalogueActions, getApplicationResponse, rejectApplication, getAttachmentSettings, saveAttachmentSettings, getRecoveryAdminText, saveRecoveryAdminText } from "@platform";
import {
  submitToDirectory, loadDirectoryListing,
} from "@platform";
import { HubAdminPage, SettingsModal, readDisclosures } from "@wavvon/ui";
import { DISCOVERY_URL } from "../../constants";
import type { InviteLandingActions, RolesSectionActions, WidgetActions } from "@wavvon/ui";
import type { HubLanding } from "@wavvon/core";

type HubPatch = { landing_image?: string; landing_colors?: string[]; spoken_languages?: string[] };
import {
  rolesActions, rolesActionsWithOrder, rolesActionsWithEveryoneOrder, withTalkPower, memberRoleActions, serverTagsActions, inviteActions,
  webhookActions, auditLogActions,
  memberCertActions, entryActions, badgeActions, soundboardActions, allianceActions, allianceRoleActions,
  hubIconActions, surveyActions, surveyActionsWithChannels, applicationActions,
  stickerPacksActions, stickerStorageActions, stickerSettingsActions, banlistActions,
} from "../../platform/adminActions";
import { getEntrySettings } from "../../platform/commands/onboardingAdmin";
import { getUserProfile } from "../../platform/commands/profiles";
import { getSoundboardSettings, saveSoundboardSettings, updateSoundboardClipEmoji } from "../../platform/commands/soundboard";
import { renamePackSticker, getStickerLimits } from "../../platform/commands/stickers";
import { listHubEmojis, uploadHubEmoji, renameHubEmoji, deleteHubEmoji } from "../../platform/commands/emojis";
import { fetchMemberHistory, listBanlistFlags, dismissBanlistFlag, listReports, reviewReport, getLockdown, putLockdown } from "../../platform/commands/moderation";
import {
  listWidgets,
  createWidget,
  updateWidget,
  deleteWidget,
  previewWidget,
  listHubThemes,
  fetchHubThemePackage,
  createHubTheme,
  publishHubTheme,
  setHubThemeInUse,
  removeHubTheme,
  listHubLanguages,
  fetchHubLanguage,
  uploadHubLanguage,
  removeHubLanguage,
} from "@platform";

// Module-level: the section reloads whenever its actions object changes.
const widgetCalls: Omit<WidgetActions, "layout"> = { list: listWidgets, create: createWidget, update: updateWidget, remove: deleteWidget, preview: previewWidget };
const widgetActions: WidgetActions = { ...widgetCalls, layout: true };
const widgetActionsOldHub: WidgetActions = { ...widgetCalls, layout: false };
const hubThemeActions = { list: listHubThemes, fetchPackage: fetchHubThemePackage, create: createHubTheme, publish: publishHubTheme, use: setHubThemeInUse, remove: removeHubTheme };
const emojiActions = { listEmojis: listHubEmojis, uploadEmoji: uploadHubEmoji, deleteEmoji: deleteHubEmoji };
const emojiActionsWithRename = { ...emojiActions, renameEmoji: renameHubEmoji };
const stickerPacksActionsWithEdit = { ...stickerPacksActions, renameSticker: renamePackSticker, getLimits: getStickerLimits };
const soundboardActionsWithLimit = { ...soundboardActions, getSoundboardSettings, saveSoundboardSettings };
const soundboardActionsWithEdit = { ...soundboardActions, updateSoundboardClipEmoji };
const soundboardActionsWithBoth = { ...soundboardActionsWithLimit, updateSoundboardClipEmoji };
const directoryListing = DISCOVERY_URL ? () => loadDirectoryListing(DISCOVERY_URL!) : undefined;
const hubLanguagesActions = { list: listHubLanguages, upload: uploadHubLanguage, fetch: fetchHubLanguage, remove: removeHubLanguage };
const crestPolicyActions = { get: getCrestPolicy, save: saveCrestPolicy };
const crestEditorActions = { get: getOwnCrest, save: saveOwnCrest };
const contentReportActions = { listReports, reviewReport };
// The recoveries this hub's admin is a guardian for, on the hub being administered.
const recoveryQueue = adminRecoveryQueue(() => { const s = activeSession(); return clientForToken(s.hub_url, s.token); });
const entryActionsWithReadback = { ...entryActions, getEntrySettings };
const lockdownActions = { getLockdown, putLockdown };
const banlistFlagActions = { listFlags: listBanlistFlags, dismissFlag: dismissBanlistFlag };
const lookupName = (pk: string) => getUserProfile(pk).then((p) => p.display_name ?? null);
const programsActions = { listApps: adminListApps, grantNeed: adminGrantAppNeed, grantAllNeeds: adminGrantAllAppNeeds };
const allianceActionsFor = (people: boolean, roles: boolean) => ({
  ...allianceActions,
  setAlliancePeopleVisible: people ? allianceActions.setAlliancePeopleVisible : undefined,
  roles: roles ? allianceRoleActions : undefined,
});
const allianceActionsByCaps = [
  allianceActionsFor(false, false), allianceActionsFor(true, false),
  allianceActionsFor(false, true), allianceActionsFor(true, true),
];
import { adminListApps, adminGrantAppNeed, adminGrantAllAppNeeds } from "../../platform/commands/apps";
import { outgoingWebhookActions } from "./outgoingWebhookActions";
import { inviteClientsActions } from "../../platform/commands/inviteClients";
import { getCrestPolicy, getOwnCrest, saveCrestPolicy, saveOwnCrest } from "../../platform/commands/crestPolicy";
import type { useHubAdmin } from "../../hooks/useHubAdmin";
import type { Channel, Hub, InviteInfo, User } from "@shared/types";

type HubAdminState = ReturnType<typeof useHubAdmin>;

export interface HubAdminContainerProps {
  hubAdmin: HubAdminState;
  channels: Channel[];
  users: User[];
  hubs: Hub[];
  activeHubId: string;
  publicKey: string | null;
  isAdmin: boolean;
  canDo: (permission: string) => boolean;
  canManageRoles: boolean;
  canManageSoundboard: boolean;
  canManageHubAlliances: boolean;
  myMaxPriority: number;
  onClose: () => void;
}

// App-local wrapper around the shared HubAdminPage: bakes in the static
// @platform-only action objects (moderation.md-adjacent moderation/webhooks
// stay as render props since they need `channels`) and forwards the dynamic
// admin state App/useHubAdmin own. Per-app action-wiring wrappers are
// explicitly allowed to live outside packages/ui (decisions.md 2026-07-18/20).
const recoveryAdminTextActions = { get: getRecoveryAdminText, save: saveRecoveryAdminText };

export function HubAdminContainer({
  hubAdmin, channels, users, hubs, activeHubId, publicKey,
  isAdmin, canDo, canManageRoles, canManageSoundboard, canManageHubAlliances, myMaxPriority, onClose,
}: HubAdminContainerProps) {
  const activeHubUrl = hubs.find((h) => h.hub_id === activeHubId)?.hub_url ?? "";
  const stickersAdmin = activeHubSupports("stickers")
    ? {
        hubUrl: activeHubUrl,
        packs: canDo("stickers.packs.manage")
          ? (activeHubSupports("content.edit") ? stickerPacksActionsWithEdit : stickerPacksActions)
          : undefined,
        storage: canDo("stickers.moderate") ? stickerStorageActions : undefined,
        settings: canDo("hub.settings") ? stickerSettingsActions : undefined,
      }
    : undefined;

  const hubName = (pk: string) => hubs.find((h) => h.hub_id === pk)?.hub_name;
  const canSeeHistory = canDo("moderation.ban.permanent");

  const inviteLandingActions = useMemo<InviteLandingActions | undefined>(() => {
    if (!activeHubUrl) return undefined;
    const base = activeHubUrl.replace(/\/+$/, "");
    const patch = (body: HubPatch) => hubCall((rest) => rest.PATCH("/hub", { body })).then(() => {});
    return {
      load: async () => {
        const [s, info, crest] = (await Promise.all([
          hubCall((rest) => rest.GET("/hub/settings")),
          hubCall((rest) => rest.GET("/info")),
          hubCall((rest) => rest.GET("/crest")).catch(() => null),
        ])) as [{ landing?: HubLanding }, { spoken_languages?: string[]; description?: string | null; created_at?: number }, { member_count_approx?: number; online_count?: number } | null];
        return {
          // The path never changes, so a fresh query keeps a replaced image out of the cache.
          imageUrl: s.landing?.image ? `${base}${s.landing.image}?v=${Date.now()}` : null,
          colors: s.landing?.colors ?? null,
          languages: info.spoken_languages ?? [],
          description: info.description ?? null,
          createdAt: info.created_at ?? null,
          memberCountApprox: crest?.member_count_approx ?? null,
          onlineCount: crest?.online_count ?? null,
          disclosures: readDisclosures(info),
        };
      },
      saveImage: (dataUrl) => patch({ landing_image: dataUrl }),
      saveColors: (colors) => patch({ landing_colors: colors ?? [] }),
      saveLanguages: (codes) => patch({ spoken_languages: codes }),
    };
  }, [activeHubUrl]);

  return (
    <SettingsModal onClose={onClose}>
      <HubAdminPage
        tab={hubAdmin.hubAdminTab}
        onTab={hubAdmin.setHubAdminTab}
        onClose={onClose}
        hubName={hubAdmin.hubAdminName}
        joinedHubName={hubName(activeHubId) ?? ""}
        onHubNameChange={hubAdmin.setHubAdminName}
        hubDescription={hubAdmin.hubAdminDescription}
        onHubDescriptionChange={hubAdmin.setHubAdminDescription}
        hubIcon={hubAdmin.hubAdminIcon}
        hubId={activeHubId}
        onHubIconChange={hubAdmin.setHubAdminIcon}
        inviteLandingActions={activeHubSupports("hub.landing") && canDo("hub.settings") ? inviteLandingActions : undefined}
        requireApproval={hubAdmin.hubAdminRequireApproval}
        onRequireApprovalChange={hubAdmin.setHubAdminRequireApproval}
        minSecurityLevel={hubAdmin.hubAdminMinLevel}
        onMinSecurityLevelChange={hubAdmin.setHubAdminMinLevel}
        maxChannelDepth={hubAdmin.maxChannelDepth}
        maxAttachmentBytes={hubAdmin.hubAdminMaxAttachmentBytes}
        onMaxAttachmentBytesChange={hubAdmin.setHubAdminMaxAttachmentBytes}
        onMaxChannelDepthChange={hubAdmin.setMaxChannelDepth}
        timezone={hubAdmin.hubAdminTimezone}
        onTimezoneChange={hubAdmin.setHubAdminTimezone}
        birthdaysEnabled={hubAdmin.hubAdminBirthdaysEnabled}
        onBirthdaysEnabledChange={hubAdmin.setHubAdminBirthdaysEnabled}
        nameColorMode={hubAdmin.hubAdminNameColorMode}
        onNameColorModeChange={hubAdmin.setHubAdminNameColorMode}
        afkChannelId={hubAdmin.hubAdminAfkChannelId}
        onAfkChannelIdChange={hubAdmin.setHubAdminAfkChannelId}
        afkTimeoutSecs={hubAdmin.hubAdminAfkTimeoutSecs}
        onAfkTimeoutSecsChange={hubAdmin.setHubAdminAfkTimeoutSecs}
        onSave={hubAdmin.saveHubAdminSettings}
        hubListed={hubAdmin.hubListed}
        onHubListedChange={hubAdmin.onHubListedChange}
        submitToDirectory={submitToDirectory}
        discoveryUrl={DISCOVERY_URL ?? undefined}
        loadDirectoryListing={directoryListing}
        pendingMembers={hubAdmin.hubAdminPending}
        onApproveMember={(pk) => hubCall((rest) => rest.POST("/hub/pending/{pubkey}/approve", { params: { path: { pubkey: pk } } }))
          .then(() => hubAdmin.dropPending(pk)).catch(() => {})}
        loadApplication={getApplicationResponse}
        rejectAny={activeHubSupports("admission.rejectany")}
        onRejectMember={async (pk, reason) => { await rejectApplication(pk, reason); hubAdmin.dropPending(pk); }}
        members={hubAdmin.hubAdminMembers}
        memberProfiles={users}
        onSearchMembers={searchMemberKeys}
        onKickMember={hubAdmin.onKickMember}
        onBanMember={hubAdmin.onBanMember}
        onMuteMember={hubAdmin.onMuteMember}
        onUnmuteMember={hubAdmin.onUnmuteMember}
        mutes={hubAdmin.mutes}
        onTimeoutMember={hubAdmin.onTimeoutMember}
        onVoiceMuteMember={hubAdmin.onVoiceMuteMember}
        onVoiceUnmuteMember={hubAdmin.onVoiceUnmuteMember}
        voiceMutedKeys={hubAdmin.voiceMutedKeys}
        bans={hubAdmin.hubAdminBans}
        onUnban={hubAdmin.onUnban}
        invites={hubAdmin.hubAdminInvites}
        activeHubUrl={activeHubUrl}
        myPubkey={publicKey ?? ""}
        isAdmin={isAdmin}
        hubSupports={activeHubSupports}
        canManageSoundboard={canManageSoundboard}
        canManageHubAlliances={canManageHubAlliances}
        canManageRoles={canManageRoles}
        myMaxPriority={myMaxPriority}
        onMemberRolesChanged={hubAdmin.setMemberRoles}
        supportsBoundInvites={activeHubSupports("invites.bound")}
        supportsCustomInviteCode={activeHubSupports("invites.customcode")}
        onCreateInvite={(maxUses, expiresIn, grantRoleId, boundPubkey, code) =>
          hubCall((rest) => rest.POST("/invites", { body: { max_uses: maxUses, expires_in_seconds: expiresIn, grant_role_id: grantRoleId, bound_pubkey: boundPubkey, ...(code ? { code } : {}) } }))
            .then((r) => r as InviteInfo)
            .then((inv) => { hubAdmin.addInvite(inv); return inv; })
        }
        onRevokeInvite={(code) => {
          hubCall((rest) => rest.DELETE("/invites/{code}", { params: { path: { code } } })).catch(() => {});
          hubAdmin.removeInvite(code);
        }}
        channels={channels}
        rolesActions={(activeHubSupports("roles.talkpower") ? withTalkPower : (a: RolesSectionActions) => a)(
          activeHubSupports("roles.order.everyone") ? rolesActionsWithEveryoneOrder : activeHubSupports("roles.order") ? rolesActionsWithOrder : rolesActions,
        )}
        memberRoleActions={memberRoleActions}
        serverTagsActions={serverTagsActions}
        inviteActions={inviteActions}
        webhookActions={webhookActions}
        auditLogActions={auditLogActions}
        entryActions={activeHubSupports("settings.readback") ? entryActionsWithReadback : entryActions}
        memberCertActions={memberCertActions}
        badgeActions={activeHubSupports("badges.catalogue")
          ? { ...badgeActions, badgeCatalogue: badgeCatalogueActions, crest: activeHubSupports("hub.crest") && canDo("badges.manage") ? crestEditorActions : undefined }
          : badgeActions}
        soundboardActions={activeHubSupports("soundboard.cliplimit")
          ? (activeHubSupports("content.edit") ? soundboardActionsWithBoth : soundboardActionsWithLimit)
          : activeHubSupports("content.edit") ? soundboardActionsWithEdit : soundboardActions}
        stickersAdmin={stickersAdmin}
        attachmentSettingsActions={activeHubSupports("attachments.stored") && canDo("hub.settings")
          ? { getSettings: getAttachmentSettings, saveSettings: saveAttachmentSettings }
          : undefined}
        inviteClientsActions={activeHubSupports("invite.clients") && canDo("hub.settings") ? inviteClientsActions : undefined}
        widgetActions={activeHubSupports("hub.widgets") && canDo("hub.settings") ? (activeHubSupports("hub.widgets.layout") ? widgetActions : widgetActionsOldHub) : undefined}
        crestPolicyActions={activeHubSupports("hub.crest") && canDo("hub.settings") ? crestPolicyActions : undefined}
        hubThemeActions={activeHubSupports("hub.themes") && canDo("hub.appearance") ? hubThemeActions : undefined}
        hubLanguagesActions={activeHubSupports("hub.languages") && isAdmin ? hubLanguagesActions : undefined}
        clientVersion={import.meta.env.VITE_APP_VERSION}
        allianceActions={allianceActionsByCaps[(activeHubSupports("alliance.people") ? 1 : 0) + (activeHubSupports("alliance.roles") ? 2 : 0)]}
        hubIconActions={hubIconActions}
        emojiActions={(activeHubSupports("emojis.manage") ? canDo("emojis.manage") : isAdmin)
          ? (activeHubSupports("content.edit") ? emojiActionsWithRename : emojiActions)
          : undefined}
        surveyActions={activeHubSupports("channels.browse") ? surveyActionsWithChannels : surveyActions}
        applicationActions={applicationActions}
        joinFormsCapable={activeHubSupports("admission.application")}
        emojisPermission={activeHubSupports("emojis.manage")}
        memberHistory={canSeeHistory
          ? { fetchMemberHistory, hubName, listBanlistFlags: activeHubSupports("moderation.banlistflags") ? listBanlistFlags : undefined }
          : undefined}
        canDo={canDo}
        moderationActions={{
          reports: contentReportActions,
          banlistFlags: activeHubSupports("moderation.banlistflags") ? banlistFlagActions : undefined,
          lockdown: activeHubSupports("hub.lockdown") ? lockdownActions : undefined,
          banlist: banlistActions,
          lookupName,
          pages: activeHubSupports("moderation.pages"),
        }}
        outgoingWebhookActions={outgoingWebhookActions}
        programsActions={activeHubSupports("apps.needs") ? programsActions : undefined}
        boundSeatsApproved={activeHubSupports("apps.boundinvite")}
        // Whoever holds the permission decides, as the hub itself checks; the
        // hub tells exactly those members that a request waits.
        recoveryAdminTextActions={activeHubSupports("recovery.admin.guardiantext") && canDo("hub.settings") ? recoveryAdminTextActions : undefined}
        recoveryQueue={canDo("identity.recovery.approve") && activeHubSupports("recovery.admin.guardian") ? recoveryQueue : undefined}
      />
    </SettingsModal>
  );
}
