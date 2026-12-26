import { useMemo } from "react";
import { useHubCapabilities } from "../hooks/useHubCapabilities";
import { HubAdminPage, type HubAdminPageProps, type RolesSectionActions } from "@wavvon/ui";
import { adminRecoveryQueue } from "../identity/recovery";
import type { Hub, RoleInfo } from "../types";
import {
  rolesActions,
  rolesActionsWithOrder,
  rolesActionsWithEveryoneOrder,
  withTalkPower,
  memberRoleActions,
  serverTagsActions,
  inviteActions,
  makeAllianceActions,
  programsActions,
  hubIconActions,
  submitToDirectory,
  makeOutgoingWebhookActions,
  makeWebhookActions,
  makeAuditLogActions,
  makeMemberCertActions,
  makeEntryActions,
  makeBadgeActions,
  makeApplicationActions,
  makeSurveyActions,
  fetchMemberHistory,
  listBanlistFlags,
  dismissBanlistFlag,
  contentReportActions,
  lockdownActions,
  banlistActions,
} from "../hooks/hubAdminActions";
import { invoke } from "@tauri-apps/api/core";
import { stickerPacksActions, stickerPacksActionsWithEdit, stickerStorageActions, stickerSettingsActions } from "../hooks/stickerActions";
import { emojiActions, emojiActionsWithRename, saveSoundboardSettings, updateSoundboardClipEmoji } from "../hooks/emojiActions";
import { attachmentSettingsActions, recoveryAdminTextActions } from "../hooks/attachmentActions";
import { inviteClientsActions } from "../hooks/inviteClientsActions";
import { widgetActions, widgetActionsOldHub } from "../hooks/widgetActions";
import { hubThemeActions } from "../hooks/hubThemeActions";
import { makeHubLanguagesActions } from "../hooks/hubLanguagesActions";
import { crestEditorActionsFor, crestPolicyActionsFor } from "../hooks/crestPolicyActions";
import { makeInviteLandingActions } from "../hooks/inviteLandingActions";
import { loadHubDirectoryListing } from "../hooks/directoryListing";
import { DISCOVERY_URL } from "../constants";

type PassthroughProps = Omit<
  HubAdminPageProps,
  | "saveError" | "hubId" | "joinedHubName"
  | "rolesActions" | "memberRoleActions" | "serverTagsActions" | "inviteActions"
  | "allianceActions" | "hubIconActions" | "submitToDirectory"
  | "webhookActions"
  | "auditLogActions" | "entryActions" | "memberCertActions" | "badgeActions" | "surveyActions"
  | "activeHubUrl" | "myPubkey" | "clientVersion"
  | "canManageRoles" | "myMaxPriority" | "canManageSoundboard" | "canManageHubAlliances"
  | "canDo" | "moderationActions" | "hubSupports"
>;

interface HubAdminContainerProps extends PassthroughProps {
  hubs: Hub[];
  activeHubId: string | null;
  myRoles: RoleInfo[];
  publicKey: string | null;
}

// App-local wrapper around the shared HubAdminPage. That component's prop
// surface is ~40 wide because it's one big admin shell over a dozen
// independently-actioned sections. The sections whose actions never touch
// the active hub's URL live as module-level consts in hooks/hubAdminActions
// (nothing to rebuild per render); the ones that do need "whichever hub is
// active right now" are built here from hubs/activeHubId, which is App state.
export function HubAdminContainer({
  hubs,
  activeHubId,
  myRoles,
  publicKey,
  isAdmin,
  ...rest
}: HubAdminContainerProps) {
  const activeHubUrl = hubs.find((h) => h.hub_id === activeHubId)?.hub_url ?? "";
  const getActiveHubUrl = () => activeHubUrl;

  const webhookActions = useMemo(() => makeWebhookActions(getActiveHubUrl), [activeHubUrl]);
  const outgoingWebhookActions = useMemo(() => makeOutgoingWebhookActions(activeHubUrl), [activeHubUrl]);
  const auditLogActions = useMemo(() => makeAuditLogActions(getActiveHubUrl), [activeHubUrl]);
  const memberCertActions = useMemo(() => makeMemberCertActions(() => activeHubUrl), [activeHubUrl]);
  const hubCaps = useHubCapabilities(activeHubUrl || null);
  const settingsReadback = hubCaps.includes("settings.readback");
  const entryActions = useMemo(() => makeEntryActions(() => activeHubUrl, settingsReadback), [activeHubUrl, settingsReadback]);
  // Whoever holds the permission decides, as the hub itself checks; the hub
  // tells exactly those members that a request waits.
  const mayDecide = isAdmin || myRoles.some((r) => r.permissions?.includes("identity.recovery.approve"));
  const recoveryQueue = useMemo(() => (mayDecide && activeHubUrl ? adminRecoveryQueue(activeHubUrl) : undefined), [mayDecide, activeHubUrl]);
  const badgeActions = useMemo(() => makeBadgeActions(() => activeHubUrl), [activeHubUrl]);
  const surveyBrowse = hubCaps.includes("channels.browse");
  const surveyActions = useMemo(() => makeSurveyActions(getActiveHubUrl, surveyBrowse), [activeHubUrl, surveyBrowse]);
  const applicationActions = useMemo(() => makeApplicationActions(() => activeHubUrl), [activeHubUrl]);

  const hubLanguagesActions = useMemo(() => (activeHubUrl ? makeHubLanguagesActions(activeHubUrl) : null), [activeHubUrl]);
  // Keyed on the hub so switching hubs reloads the section.
  const crestPolicyActions = useMemo(() => (activeHubUrl ? crestPolicyActionsFor() : null), [activeHubUrl]);
  const crestEditorActions = useMemo(() => (activeHubUrl ? crestEditorActionsFor(activeHubUrl) : undefined), [activeHubUrl]);
  const inviteLandingActions = useMemo(() => (activeHubUrl ? makeInviteLandingActions(activeHubUrl) : null), [activeHubUrl]);
  const alliancePeople = hubCaps.includes("alliance.people");
  const allianceRolesCap = hubCaps.includes("alliance.roles");
  const allianceActions = useMemo(
    () => makeAllianceActions(activeHubUrl, alliancePeople, allianceRolesCap),
    [activeHubUrl, alliancePeople, allianceRolesCap],
  );
  const loadDirectoryListing = useMemo(
    () => (DISCOVERY_URL && activeHubUrl ? () => loadHubDirectoryListing(DISCOVERY_URL!, activeHubUrl) : undefined),
    [activeHubUrl],
  );
  const hubName = (pk: string) => hubs.find((h) => h.hub_id === pk)?.hub_name;
  const lookupName = useMemo(
    () => (pk: string) =>
      invoke<{ display_name?: string | null }>("get_user_profile", { hubUrl: activeHubUrl, pubkey: pk }).then((p) => p.display_name ?? null),
    [activeHubUrl],
  );
  const joinFormsCapable = hubCaps.includes("admission.application");
  const can = (p: string) => isAdmin || myRoles.some((r) => r.permissions?.includes(p));
  const contentEdit = hubCaps.includes("content.edit");
  const clipLimit = hubCaps.includes("soundboard.cliplimit");
  const stickersAdmin = hubCaps.includes("stickers")
    ? {
        hubUrl: activeHubUrl,
        packs: can("stickers.packs.manage") ? (contentEdit ? stickerPacksActionsWithEdit : stickerPacksActions) : undefined,
        storage: can("stickers.moderate") ? stickerStorageActions : undefined,
        settings: can("hub.settings") ? stickerSettingsActions : undefined,
      }
    : undefined;

  const canManageRoles = isAdmin || myRoles.some((r) => r.permissions?.includes("roles.manage"));
  const myMaxPriority = myRoles.reduce((m, r) => Math.max(m, r.priority), 0);
  const canManageSoundboard = isAdmin || myRoles.some((r) => r.permissions?.includes("voice.soundboard.manage"));
  const canManageHubAlliances = isAdmin || myRoles.some((r) => r.permissions?.includes("alliances.manage"));

  return (
    <HubAdminPage
      {...rest}
      hubId={activeHubId ?? ""}
      joinedHubName={hubName(activeHubId ?? "") ?? ""}
      isAdmin={isAdmin}
      hubSupports={(cap) => hubCaps.includes(cap)}
      supportsBoundInvites={hubCaps.includes("invites.bound")}
      supportsCustomInviteCode={hubCaps.includes("invites.customcode")}
      memberHistory={can("moderation.ban.permanent")
        ? { fetchMemberHistory, hubName, listBanlistFlags: hubCaps.includes("moderation.banlistflags") ? listBanlistFlags : undefined }
        : undefined}
      canDo={can}
      moderationActions={{
        reports: contentReportActions,
        banlistFlags: hubCaps.includes("moderation.banlistflags") ? { listFlags: listBanlistFlags, dismissFlag: dismissBanlistFlag } : undefined,
        lockdown: hubCaps.includes("hub.lockdown") ? lockdownActions : undefined,
        banlist: banlistActions,
        lookupName,
        pages: hubCaps.includes("moderation.pages"),
      }}
      recoveryQueue={recoveryQueue}
      recoveryAdminTextActions={hubCaps.includes("recovery.admin.guardiantext") && can("hub.settings") ? recoveryAdminTextActions : undefined}
      rejectAny={hubCaps.includes("admission.rejectany")}
      outgoingWebhookActions={outgoingWebhookActions}
      programsActions={hubCaps.includes("apps.needs") ? programsActions : undefined}
      boundSeatsApproved={hubCaps.includes("apps.boundinvite")}
      activeHubUrl={activeHubUrl}
      myPubkey={publicKey ?? ""}
      canManageRoles={canManageRoles}
      myMaxPriority={myMaxPriority}
      canManageSoundboard={canManageSoundboard}
      soundboardActions={rest.soundboardActions && {
        ...rest.soundboardActions,
        getSoundboardSettings: clipLimit ? rest.soundboardActions.getSoundboardSettings : undefined,
        saveSoundboardSettings: clipLimit ? saveSoundboardSettings : undefined,
        updateSoundboardClipEmoji: contentEdit ? updateSoundboardClipEmoji : undefined,
      }}
      stickersAdmin={stickersAdmin}
      attachmentSettingsActions={hubCaps.includes("attachments.stored") && can("hub.settings") ? attachmentSettingsActions : undefined}
      widgetActions={hubCaps.includes("hub.widgets") && can("hub.settings") ? (hubCaps.includes("hub.widgets.layout") ? widgetActions : widgetActionsOldHub) : undefined}
      inviteClientsActions={hubCaps.includes("invite.clients") && can("hub.settings") ? inviteClientsActions : undefined}
      crestPolicyActions={hubCaps.includes("hub.crest") && can("hub.settings") && crestPolicyActions ? crestPolicyActions : undefined}
      hubThemeActions={hubCaps.includes("hub.themes") && can("hub.appearance") ? hubThemeActions : undefined}
      inviteLandingActions={hubCaps.includes("hub.landing") && can("hub.settings") && inviteLandingActions ? inviteLandingActions : undefined}
      hubLanguagesActions={hubCaps.includes("hub.languages") && isAdmin && hubLanguagesActions ? hubLanguagesActions : undefined}
      clientVersion={import.meta.env.VITE_APP_VERSION}
      canManageHubAlliances={canManageHubAlliances}
      rolesActions={(hubCaps.includes("roles.talkpower") ? withTalkPower : (a: RolesSectionActions) => a)(
        hubCaps.includes("roles.order.everyone") ? rolesActionsWithEveryoneOrder : hubCaps.includes("roles.order") ? rolesActionsWithOrder : rolesActions,
      )}
      memberRoleActions={memberRoleActions}
      serverTagsActions={serverTagsActions}
      inviteActions={inviteActions}
      allianceActions={allianceActions}
      hubIconActions={hubIconActions}
      emojiActions={(hubCaps.includes("emojis.manage") ? can("emojis.manage") : isAdmin)
        ? (contentEdit ? emojiActionsWithRename : emojiActions)
        : undefined}
      submitToDirectory={submitToDirectory}
      discoveryUrl={DISCOVERY_URL ?? undefined}
      loadDirectoryListing={loadDirectoryListing}
      webhookActions={webhookActions}
      auditLogActions={auditLogActions}
      entryActions={entryActions}
      memberCertActions={memberCertActions}
      badgeActions={hubCaps.includes("badges.catalogue")
        ? { ...badgeActions, crest: hubCaps.includes("hub.crest") && can("badges.manage") ? crestEditorActions : undefined }
        : { ...badgeActions, badgeCatalogue: undefined }}
      surveyActions={surveyActions}
      applicationActions={applicationActions}
      joinFormsCapable={joinFormsCapable}
      emojisPermission={hubCaps.includes("emojis.manage")}
    />
  );
}
