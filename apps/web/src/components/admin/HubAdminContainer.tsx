import { useMemo } from "react";
import { hubFetch, searchMemberKeys, activeHubSupports, badgeCatalogueActions, getApplicationResponse, rejectApplication, getAttachmentSettings, saveAttachmentSettings } from "@platform";
import {
  submitToDirectory, loadDirectoryListing,
  getRecoveryContacts, setRecoveryContacts, removeRecoveryContact,
  listAdminRecoveryRequests, approveRecoveryRequest, denyRecoveryRequest,
  openRotationRequest, getRotationRequestBundle, attestRotationRequest,
} from "@platform";
import { HubAdminPage, RecoveryContactsSection, SettingsModal, readDisclosures } from "@wavvon/ui";
import { DISCOVERY_URL } from "../../constants";
import type { InviteLandingActions, RecoveryContactsSectionActions } from "@wavvon/ui";
import type { HubLanding } from "@wavvon/core";
import {
  rolesActions, rolesActionsWithOrder, rolesActionsWithEveryoneOrder, memberRoleActions, serverTagsActions, inviteActions,
  webhookActions, auditLogActions,
  memberCertActions, entryActions, badgeActions, soundboardActions, allianceActions, allianceRoleActions,
  hubIconActions, surveyActions, applicationActions,
  stickerPacksActions, stickerStorageActions, stickerSettingsActions, banlistActions,
} from "../../platform/adminActions";
import { getUserProfile } from "../../platform/commands/profiles";
import { getSoundboardSettings, saveSoundboardSettings, updateSoundboardClipEmoji } from "../../platform/commands/soundboard";
import { renamePackSticker, getStickerLimits } from "../../platform/commands/stickers";
import { listHubEmojis, uploadHubEmoji, renameHubEmoji, deleteHubEmoji } from "../../platform/commands/emojis";
import { fetchMemberHistory, listBanlistFlags, dismissBanlistFlag, listReports, reviewReport, getLockdown, putLockdown } from "../../platform/commands/moderation";
import {
  getWidget,
  putWidget,
  fetchCurrentHubTheme,
  fetchHubThemeUploadedAt,
  uploadHubTheme,
  removeHubTheme,
  listHubLanguages,
  uploadHubLanguage,
  removeHubLanguage,
  setHubDefaultLanguage,
} from "@platform";

// Module-level: the section reloads whenever its actions object changes.
const widgetActions = { getWidget, putWidget };
const hubThemeActions = { fetchCurrent: fetchCurrentHubTheme, upload: uploadHubTheme, remove: removeHubTheme };
const hubThemeActionsWithDate = { ...hubThemeActions, uploadedAt: fetchHubThemeUploadedAt };
const emojiActions = { listEmojis: listHubEmojis, uploadEmoji: uploadHubEmoji, deleteEmoji: deleteHubEmoji };
const emojiActionsWithRename = { ...emojiActions, renameEmoji: renameHubEmoji };
const stickerPacksActionsWithEdit = { ...stickerPacksActions, renameSticker: renamePackSticker, getLimits: getStickerLimits };
const soundboardActionsWithLimit = { ...soundboardActions, getSoundboardSettings, saveSoundboardSettings };
const soundboardActionsWithEdit = { ...soundboardActions, updateSoundboardClipEmoji };
const soundboardActionsWithBoth = { ...soundboardActionsWithLimit, updateSoundboardClipEmoji };
const directoryListing = DISCOVERY_URL ? () => loadDirectoryListing(DISCOVERY_URL!) : undefined;
const hubLanguagesActions = { list: listHubLanguages, upload: uploadHubLanguage, remove: removeHubLanguage, setDefault: setHubDefaultLanguage };
const crestPolicyActions = { get: getCrestPolicy, save: saveCrestPolicy };
const crestEditorActions = { get: getOwnCrest, save: saveOwnCrest };
const contentReportActions = { listReports, reviewReport };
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
import { listRecoveryPeople, listRecoveryRequestsToAttest } from "../../platform/commands/recoveryPeople";
import { outgoingWebhookActions } from "./outgoingWebhookActions";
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
    const patch = (body: object) => hubFetch("/hub", { method: "PATCH", body: JSON.stringify(body) }).then(() => {});
    return {
      load: async () => {
        const [s, info, crest] = (await Promise.all([
          hubFetch("/hub/settings").then((r) => r.json()),
          hubFetch("/info").then((r) => r.json()),
          hubFetch("/crest").then((r) => r.json()).catch(() => null),
        ])) as [{ landing?: HubLanding }, { spoken_languages?: string[] }, { member_count_approx?: number; online_count?: number } | null];
        return {
          // The path never changes, so a fresh query keeps a replaced image out of the cache.
          imageUrl: s.landing?.image ? `${base}${s.landing.image}?v=${Date.now()}` : null,
          colors: s.landing?.colors ?? null,
          languages: info.spoken_languages ?? [],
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
        onHubNameChange={hubAdmin.setHubAdminName}
        hubDescription={hubAdmin.hubAdminDescription}
        onHubDescriptionChange={hubAdmin.setHubAdminDescription}
        hubIcon={hubAdmin.hubAdminIcon}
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
        farewellLabel={hubAdmin.hubAdminFarewellLabel}
        onFarewellLabelChange={hubAdmin.setHubAdminFarewellLabel}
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
        onApproveMember={(pk) => hubFetch(`/hub/pending/${pk}/approve`, { method: "POST" })
          .then(() => hubAdmin.dropPending(pk)).catch(() => {})}
        loadApplication={getApplicationResponse}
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
        canManageSoundboard={canManageSoundboard}
        canManageHubAlliances={canManageHubAlliances}
        canManageRoles={canManageRoles}
        myMaxPriority={myMaxPriority}
        onMemberRolesChanged={hubAdmin.setMemberRoles}
        supportsBoundInvites={activeHubSupports("invites.bound")}
        supportsCustomInviteCode={activeHubSupports("invites.customcode")}
        onCreateInvite={(maxUses, expiresIn, grantRoleId, boundPubkey, code) =>
          hubFetch("/invites", { method: "POST", body: JSON.stringify({ max_uses: maxUses, expires_in_seconds: expiresIn, grant_role_id: grantRoleId, bound_pubkey: boundPubkey, ...(code ? { code } : {}) }) })
            .then((r) => r.json() as Promise<InviteInfo>)
            .then((inv) => { hubAdmin.addInvite(inv); return inv; })
        }
        onRevokeInvite={(code) => {
          hubFetch(`/invites/${code}`, { method: "DELETE" }).catch(() => {});
          hubAdmin.removeInvite(code);
        }}
        channels={channels}
        rolesActions={activeHubSupports("roles.order.everyone") ? rolesActionsWithEveryoneOrder : activeHubSupports("roles.order") ? rolesActionsWithOrder : rolesActions}
        memberRoleActions={memberRoleActions}
        serverTagsActions={serverTagsActions}
        inviteActions={inviteActions}
        webhookActions={webhookActions}
        auditLogActions={auditLogActions}
        entryActions={entryActions}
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
        widgetActions={activeHubSupports("hub.widget") && canDo("hub.settings") ? widgetActions : undefined}
        crestPolicyActions={activeHubSupports("hub.crest") && canDo("hub.settings") ? crestPolicyActions : undefined}
        hubThemeActions={activeHubSupports("hub.theme") && canDo("hub.appearance")
          ? (activeHubSupports("hub.theme.uploadedat") ? hubThemeActionsWithDate : hubThemeActions)
          : undefined}
        hubLanguagesActions={activeHubSupports("hub.languages") && isAdmin ? hubLanguagesActions : undefined}
        allianceActions={allianceActionsByCaps[(activeHubSupports("alliance.people") ? 1 : 0) + (activeHubSupports("alliance.roles") ? 2 : 0)]}
        hubIconActions={hubIconActions}
        emojiActions={(activeHubSupports("emojis.manage") ? canDo("emojis.manage") : isAdmin)
          ? (activeHubSupports("content.edit") ? emojiActionsWithRename : emojiActions)
          : undefined}
        surveyActions={surveyActions}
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
        renderRecoveryContacts={() => {
          const recoveryActions: RecoveryContactsSectionActions = {
            getContacts: getRecoveryContacts,
            setContacts: setRecoveryContacts,
            removeContact: removeRecoveryContact,
            listPeople: listRecoveryPeople,
            listRequestsToAttest: listRecoveryRequestsToAttest,
            listAdminRequests: isAdmin ? listAdminRecoveryRequests : undefined,
            approveRequest: isAdmin ? approveRecoveryRequest : undefined,
            denyRequest: isAdmin ? denyRecoveryRequest : undefined,
            openRotationRequest: (oldPubkey, reason) => openRotationRequest(activeHubUrl, oldPubkey, reason),
            getRotationRequest: (id) => getRotationRequestBundle(activeHubUrl, id),
            attestRotationRequest: (bundle) => attestRotationRequest(activeHubUrl, bundle),
          };
          return <RecoveryContactsSection isAdmin={isAdmin} actions={recoveryActions} />;
        }}
      />
    </SettingsModal>
  );
}
