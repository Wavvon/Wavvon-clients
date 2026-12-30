import { Avatar } from "../Avatar";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Channel } from "@wavvon/core";
import { MemberHistoryMark } from "./MemberHistoryMark";
import { useFlaggedMembers } from "../../hooks/useFlaggedMembers";
import type { BanInfo, CertIssuance, CertType, MemberHistoryActions, MemberHistoryEntry, InviteInfo, MemberAdminInfo, MuteInfo, NameColorMode, PendingUser, RoleInfo, SurveyResponseAdmin } from "../../types";
import type { User } from "../../types";
import { DraftFlashContext, DraftProvider, useDraftRegistry, useDraftSection } from "../settings/SettingsDraft";
import { AlliancesSection, type AlliancesSectionActions } from "./AlliancesSection";
import { WebhooksSection, type WebhooksSectionActions } from "./WebhooksSection";
import { HubIconsSection, type HubIconsSectionActions } from "./HubIconsSection";
import { EmojiPage, type HubEmojiActions } from "./EmojiPage";
import { SurveyPage, type SurveyAdminSectionActions } from "./SurveyPage";
import type { JoinFormActions } from "./JoinFormBox";
import { RequestsPage, waitingRecoveries, type RecoveryQueueActions } from "./RequestsPage";
import type { RecoveryAdminTextActions } from "./RecoveryAdminTextSection";
import { RolesSection, type RolesSectionActions } from "./RolesSection";
import type { MemberRoleManagerActions } from "./memberRoleActions";
import { MembersPage } from "./MembersPage";
import { OtherHubsPage, type ServerTagsSectionActions, type CrestPolicyActions } from "./OtherHubsPage";
import { ProgramsPage, type ProgramsActions } from "./ProgramsPage";
import { OutgoingWebhooksSection, type OutgoingWebhookActions } from "./OutgoingWebhooksSection";
import { InviteManager, type InviteManagerActions } from "./InviteManager";
import { invitePermissions } from "../../utils/inviteRoles";
import { AuditLogSection, type AuditLogSectionActions } from "./AuditLogSection";
import { BadgesSection, type BadgesSectionActions } from "./BadgesSection";
import { EntryRequirementsSection, type EntryRequirementsActions } from "./EntryRequirementsSection";
import { CertificatesPage, type MemberCertActions } from "./CertificatesPage";
import { SoundboardAdminSection, type SoundboardAdminSectionActions } from "./SoundboardAdminSection";
import { StickersPage, type StickerPacksActions, type StickerSettingsActions } from "./StickersPage";
import type { StickerStorageActions } from "./StickerStorageSection";
import { AttachmentSettingsSection, type AttachmentSettingsActions } from "./AttachmentSettingsSection";
import { InviteClientsSection, type InviteClientsActions } from "./InviteClientsSection";
import { HubVisibilityPage, type HubDirectoryListing } from "./HubVisibilityPage";
import type { WidgetActions } from "./widgets/widgetModel";
import { HubThemeLanguagesPage, type HubLanguagesActions } from "./HubThemeLanguagesPage";
import type { HubThemeActions } from "../../themes/hubTheme";
import { HubBehaviourPage } from "./HubBehaviourPage";
import { HubCardPage, type InviteLandingActions } from "./HubCardPage";
import { cardListing } from "../../utils/directoryListing";
import { SettingsShell } from "../settings/SettingsShell";
import { hubAdminMenu, type HubAdminTab } from "./hubAdminMenu";
import { ReportsPage, groupReports, type ContentReportsActions, type BanlistFlagsActions } from "./ReportsPage";
import { BansPage, type FederatedBanlistActions } from "./BansPage";
import { RaidPage, type LockdownActions } from "./RaidPage";
import type { NameSource } from "./useNames";
import { errorText } from "../../utils/hubErrorText";

export type { MemberAction } from "./MembersPage";
import type { MemberAction } from "./MembersPage";

export type { HubAdminTab };

type Part =
  | "card" | "behaviour" | "admission" | "visibility" | "other-hubs" | "programs"
  | "members" | "bans" | "invites" | "roles" | "integrations" | "requirements" | "badges" | "recovery"
  | "soundboard" | "stickers" | "attachments" | "emoji" | "channel-icons"
  | "alliances" | "theme-languages" | "survey"
  | "audit-log" | "certificates" | "reports" | "raid";

export interface HubAdminPageProps {
  tab: HubAdminTab;
  onTab: (t: HubAdminTab) => void;
  onClose: () => void;

  hubName: string;
  /** The name in the hub list: someone who may only answer requests is refused the settings. */
  joinedHubName: string;
  onHubNameChange: (v: string) => void;
  hubDescription: string;
  onHubDescriptionChange: (v: string) => void;
  hubIcon: string;
  onHubIconChange: (v: string) => void;
  /** The hub's key: a hub without an image gets the same tile everywhere, seeded by it. */
  hubId: string;
  /** Present when the hub serves `hub.landing` and the viewer may change its
   *  settings: identity is then edited on a preview of the invite landing. */
  inviteLandingActions?: InviteLandingActions;
  requireApproval: boolean;
  onRequireApprovalChange: (v: boolean) => void;
  minSecurityLevel: number;
  onMinSecurityLevelChange: (v: number) => void;
  maxChannelDepth: number;
  /** Per-message attachment cap in bytes. The hub owns the bounds; this is
   *  edited in MB because nobody thinks in bytes. */
  maxAttachmentBytes: number;
  onMaxAttachmentBytesChange: (bytes: number) => void;
  onMaxChannelDepthChange: (v: number) => void;
  /** IANA name, or "" for unset — matches the empty-string-clears convention
   *  used across the rest of this page's PATCH-backed fields. */
  timezone: string;
  onTimezoneChange: (v: string) => void;
  birthdaysEnabled: boolean;
  onBirthdaysEnabledChange: (v: boolean) => void;
  /** How the hub resolves a member's rendered name color when both a role
   *  color and the member's own choice are set. Default "role_over_user". */
  nameColorMode: NameColorMode;
  onNameColorModeChange: (v: NameColorMode) => void;
  /** Channel idle voice participants are auto-moved into, or "" for unset
   *  (sweep disabled) — same empty-string-clears convention as `timezone`. */
  afkChannelId: string;
  onAfkChannelIdChange: (v: string) => void;
  /** Idle threshold in seconds before the hub moves someone to the AFK
   *  channel. Hub minimum is 60. */
  afkTimeoutSecs: number;
  onAfkTimeoutSecsChange: (v: number) => void;
  /** Called after each overview edit settles; there is no Save button. */
  /** Sends the overview fields; throws when the hub refuses, so the draft stays. */
  onSave: () => Promise<void>;

  /** Whether this hub is currently listed in `/federation/listing`. */
  hubListed: boolean;
  /** Throws when the hub refuses, so the draft stays. */
  onHubListedChange: (listed: boolean) => void | Promise<void>;
  submitToDirectory: (
    directoryUrl: string,
    tags: string[],
    languages: string[],
    bio: string,
    inviteCode: string | null,
  ) => Promise<void>;

  pendingMembers: PendingUser[];
  /** Other-hub ban history marks on the approval queue and Members list. */
  memberHistory?: MemberHistoryActions;
  onApproveMember: (publicKey: string) => void;
  /** A joiner's application answers (join-forms.md); absent hides them. */
  loadApplication?: (publicKey: string) => Promise<SurveyResponseAdmin | null>;
  /** `admission.rejectany`: a joiner who filed no application can be rejected too. */
  rejectAny?: boolean;
  /** Reject a joiner with a reason they will read. */
  onRejectMember?: (publicKey: string, reason: string) => Promise<void>;
  members: MemberAdminInfo[];
  /** The app's member roster, for what `members` lacks: avatar, resolved name colour, presence. */
  memberProfiles?: User[];
  /** Public keys the hub matches to a search query. Absent: the loaded list is filtered locally. */
  onSearchMembers?: (query: string) => Promise<string[]>;
  // Member actions reject with the hub's message on failure and resolve
  // `false` when the user backed out of a prompt; the page reports either.
  onKickMember: (publicKey: string) => MemberAction;
  onBanMember: (publicKey: string) => MemberAction;
  onMuteMember: (publicKey: string) => MemberAction;
  onUnmuteMember: (publicKey: string) => MemberAction;
  onTimeoutMember: (publicKey: string) => MemberAction;
  onVoiceMuteMember: (publicKey: string) => MemberAction;
  onVoiceUnmuteMember: (publicKey: string) => MemberAction;
  voiceMutedKeys: Set<string>;
  /** Mutes and timeouts, as `GET /moderation/mutes` lists them. */
  mutes: MuteInfo[];
  /** Whether the viewer can assign/remove roles (admin or manage_roles). Gates the inline role manager. */
  canManageRoles: boolean;
  /** Highest priority among the viewer's own roles; only lower-priority roles are assignable (matches the hub guard). */
  myMaxPriority: number;
  onMemberRolesChanged: (publicKey: string, roles: RoleInfo[]) => void;

  bans: BanInfo[];
  /** Rejects with the hub's message; resolves once the list is current. */
  onUnban: (publicKey: string) => Promise<void> | void;

  invites: InviteInfo[];
  activeHubUrl: string;
  /** This hub's stable serial (its public key) — embedded in invite links so a
   *  one host can route the same domain to different hubs. */
  /** `invites.customcode`: the creator may choose the code. */
  supportsCustomInviteCode?: boolean;
  /** Resolves when created; rejects with the hub's reason (a taken code). */
  onCreateInvite: (
    maxUses: number | null,
    expiresInSeconds: number | null,
    grantRoleId: string | null,
    boundPubkey: string | null,
    code?: string | null,
  ) => void | Promise<void | InviteInfo>;
  /** `invites.bound` — see `InviteManager`. Omitted by a platform that does
   *  not read hub capabilities yet, which reads as "do not offer it". */
  supportsBoundInvites?: boolean;
  onRevokeInvite: (code: string) => void;

  myPubkey: string;
  isAdmin: boolean;
  /** Whether the hub advertises a capability: names the true reason when a page is greyed. */
  hubSupports: (capability: string) => boolean;
  /** This hub's key and its listing in the directory; needed with `discoveryUrl`. */
  loadDirectoryListing?: () => Promise<{ hubPubkey: string; listing: HubDirectoryListing | null }>;
  /** Base URL of the hub directory, or absent when none is configured — the
   *  Discovery tab is then not offered at all. It used to seed its form with
   *  a hardcoded discovery.wavvon.io, a host that does not resolve. */
  discoveryUrl?: string;
  canManageSoundboard: boolean;
  /** `alliances.manage`. */
  canManageHubAlliances: boolean;
  channels: Channel[];

  rolesActions: RolesSectionActions;
  memberRoleActions: MemberRoleManagerActions;
  serverTagsActions: ServerTagsSectionActions;
  inviteActions: InviteManagerActions;
  webhookActions: WebhooksSectionActions;
  auditLogActions: AuditLogSectionActions;
  /** Entry requirements: the lobby, the challenge, accepted certificates and
   *  the federated ban lists. */
  entryActions: EntryRequirementsActions;
  /** Issuing certificates from the member list. */
  memberCertActions: MemberCertActions;
  badgeActions: BadgesSectionActions;
  /** Soundboard hub routes (upload/list/delete/fetch-audio) — omitted where
   *  the platform has no Tauri commands for them yet; the tab disappears. */
  soundboardActions?: SoundboardAdminSectionActions;
  /** Present only on a hub advertising `stickers`. Each part is present only
   *  when the viewer holds the permission it needs (packs:
   *  `stickers.packs.manage`, storage: `stickers.moderate`, settings:
   *  `hub.settings`), and a tab appears for each part that is. */
  stickersAdmin?: {
    hubUrl: string;
    packs?: StickerPacksActions;
    storage?: StickerStorageActions;
    settings?: StickerSettingsActions;
  };
  /** Present only on a hub advertising `attachments.stored`, for a viewer holding `hub.settings`. */
  attachmentSettingsActions?: AttachmentSettingsActions;
  /** "Open with...": present only on a hub advertising `invite.clients`, for a viewer holding `hub.settings`. */
  inviteClientsActions?: InviteClientsActions;
  /** Present only on a hub advertising `hub.widgets`, for a viewer holding `hub.settings`. */
  widgetActions?: WidgetActions;
  /** Present only on a hub advertising `hub.themes`, for a viewer holding `hub.appearance`. */
  hubThemeActions?: HubThemeActions;
  /** Present only on a hub advertising `hub.languages`, for its owner. */
  hubLanguagesActions?: HubLanguagesActions;
  /** The client's own version, recorded on the translations the owner makes. */
  clientVersion: string;
  /** Which other hubs' crests show here; hubs with `hub.crest`, hub.settings only. */
  crestPolicyActions?: CrestPolicyActions;
  allianceActions: AlliancesSectionActions;
  hubIconActions: HubIconsSectionActions;
  /** Custom emoji: on a hub with `emojis.manage` for a viewer holding it,
   *  on an older hub for an admin. */
  emojiActions?: HubEmojiActions;
  surveyActions: SurveyAdminSectionActions;
  /** The join application's editor (join-forms.md). The tab shows only with
   *  these and a hub advertising `admission.application`. */
  applicationActions?: JoinFormActions;
  /** The hub has `admission.application`: the application tab, and the
   *  multi and consent kinds on both forms. */
  joinFormsCapable?: boolean;
  /** The hub has `emojis.manage`: the role page offers that permission. */
  emojisPermission?: boolean;

  /** Whether the viewer holds a hub permission; the menu shows a page only to
   *  someone who does (the owner holds them all). */
  canDo: (permission: string) => boolean;
  /** Reports and ban-list flags (Segnalazioni), the followed ban lists (Ban),
   *  the raid lock (Blocco raid). `lockdown` is present only on a hub
   *  advertising `hub.lockdown`, `banlistFlags` on one advertising
   *  `moderation.banlistflags`. */
  moderationActions?: {
    reports: ContentReportsActions;
    banlistFlags?: BanlistFlagsActions;
    lockdown?: LockdownActions;
    banlist: FederatedBanlistActions;
    /** A name for someone not on the roster (`GET /users/{pk}/profile`). */
    lookupName?: (pubkey: string) => Promise<string | null>;
    /** The hub has `moderation.pages`: report authors, list names and
     *  counts, the last lockdown, the staff-only log. */
    pages?: boolean;
  };

  /** Outgoing webhooks, for a viewer holding `webhooks.outgoing.manage`. */
  outgoingWebhookActions?: OutgoingWebhookActions;
  /** The programs and their needs: a hub with `apps.needs`, a viewer with `roles.manage`. */
  programsActions?: ProgramsActions;
  /** `apps.boundinvite`: a program seated by its bound invite skips the application and the approval. */
  boundSeatsApproved?: boolean;
  /** The recovery requests waiting for an admin, in Richieste; absent for anyone who cannot decide them. */
  recoveryQueue?: RecoveryQueueActions;
  /** Present on a hub advertising `recovery.admin.guardiantext` when the
   *  viewer may change its settings: the admins' own words on how they decide. */
  recoveryAdminTextActions?: RecoveryAdminTextActions;
}

export function HubAdminPage(props: HubAdminPageProps) {
  const { t } = useTranslation();
  // Programmi's "Ruoli ›" opens the program's own role.
  const [roleToOpen, setRoleToOpen] = useState<string | null>(null);
  useEffect(() => {
    if (props.tab !== "roles") setRoleToOpen(null);
  }, [props.tab]);
  const flagged = useFlaggedMembers(props.memberHistory?.listBanlistFlags);
  const historyCache = useRef(new Map<string, Promise<MemberHistoryEntry[]>>());
  const loadHistory = useCallback((pk: string) => {
    const cached = historyCache.current.get(pk);
    if (cached) return cached;
    const p = props.memberHistory!.fetchMemberHistory(pk);
    historyCache.current.set(pk, p);
    p.catch(() => historyCache.current.delete(pk));
    return p;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!props.memberHistory]);
  // Hub settings are a draft until Save (Wavvon-clients#567). These fields
  // live in the app's state and save together through `onSave`; the values
  // they had before the first edit are kept, so Cancel can put them back.
  const republishListing = useRef<(() => Promise<void>) | null>(null);
  const drafts = useDraftRegistry(async (savedIds) => {
    if (savedIds.includes("hub-card") || savedIds.includes("hub-overview")) await republishListing.current?.();
  });
  const fields: [unknown, (v: never) => void][] = [
    [props.hubName, props.onHubNameChange],
    [props.hubDescription, props.onHubDescriptionChange],
    [props.hubIcon, props.onHubIconChange],
    [props.timezone, props.onTimezoneChange],
    [props.birthdaysEnabled, props.onBirthdaysEnabledChange],
    [props.nameColorMode, props.onNameColorModeChange],
    [props.afkChannelId, props.onAfkChannelIdChange],
    [props.afkTimeoutSecs, props.onAfkTimeoutSecsChange],
    [props.maxChannelDepth, props.onMaxChannelDepthChange],
    [props.maxAttachmentBytes, props.onMaxAttachmentBytesChange],
    [props.requireApproval, props.onRequireApprovalChange],
    [props.minSecurityLevel, props.onMinSecurityLevelChange],
  ];
  const [savedFields, setSavedFields] = useState<unknown[] | null>(null);
  function edit<T>(fn: (value: T) => void) {
    return (value: T) => {
      setSavedFields((prev) => prev ?? fields.map(([v]) => v));
      fn(value);
    };
  }
  useDraftSection(
    "hub-overview",
    savedFields === null ? 0 : fields.filter(([v], i) => v !== savedFields[i]).length,
    async () => {
      await props.onSave();
      setSavedFields(null);
    },
    () => {
      if (savedFields) fields.forEach(([, set], i) => (set as (v: unknown) => void)(savedFields[i]));
      setSavedFields(null);
    },
    drafts.register,
  );
  const canCerts = props.canDo("certs.issue") || props.canDo("certs.settings");
  const [issuances, setIssuances] = useState<CertIssuance[]>([]);
  const [certTypes, setCertTypes] = useState<CertType[]>([]);
  const certActions = props.memberCertActions;
  const loadIssuances = useCallback(() => {
    certActions.listCertIssuances().then(setIssuances).catch(() => setIssuances([]));
  }, [certActions]);
  const loadCertTypes = useCallback(() => {
    certActions.listCertTypes().then(setCertTypes).catch(() => setCertTypes([]));
  }, [certActions]);
  useEffect(() => {
    if ((props.tab !== "members" && props.tab !== "certificates") || !canCerts) return;
    loadIssuances();
    loadCertTypes();
  }, [props.tab, canCerts, loadIssuances, loadCertTypes]);
  // A badge is a labelled certificate and belongs to the Badges section.
  const memberCerts = new Map<string, CertIssuance>();
  for (const c of issuances) {
    if (c.payload?.label) continue;
    const seen = memberCerts.get(c.subject_pubkey);
    if (!seen || c.issued_at > seen.issued_at) memberCerts.set(c.subject_pubkey, c);
  }
  const profiles = new Map((props.memberProfiles ?? []).map((u) => [u.public_key, u]));
  const knownNames = new Map<string, string>();
  for (const u of props.memberProfiles ?? []) if (u.display_name) knownNames.set(u.public_key, u.display_name);
  for (const m of props.members) if (m.display_name) knownNames.set(m.public_key, m.display_name);
  const names: NameSource = { known: knownNames, lookup: props.moderationActions?.lookupName };
  const memberMarks = new Map<string, ReactNode>();
  for (const [pk, entries] of flagged) {
    memberMarks.set(pk, (
      <MemberHistoryMark
        entries={entries.map((f) => ({ source_hub_pubkey: f.source_hub_pubkey, at: f.listed_at, reason: f.reason }))}
        hubName={props.memberHistory?.hubName}
      />
    ));
  }
  const can = props.canDo;
  const admin = props.isAdmin;
  const mod = props.moderationActions;
  // The tab holds the hub-scoped acts (alliances.manage) and the per-alliance
  // grant lists (roles.manage edits them); either is reason to reach it.
  const showAlliances = props.canManageHubAlliances || props.canManageRoles;
  const [reportCount, setReportCount] = useState(0);
  const [recoveryCount, setRecoveryCount] = useState(0);
  const listRecoveryRef = useRef(props.recoveryQueue?.list);
  listRecoveryRef.current = props.recoveryQueue?.list;
  const hasRecoveryQueue = !!props.recoveryQueue;
  useEffect(() => {
    if (!hasRecoveryQueue) return;
    let stale = false;
    listRecoveryRef.current?.().then((r) => { if (!stale) setRecoveryCount(waitingRecoveries(r)); }, () => {});
    return () => { stale = true; };
  }, [hasRecoveryQueue]);
  const listReportsRef = useRef(mod?.reports.listReports);
  listReportsRef.current = mod?.reports.listReports;
  const canReadReports = !!mod && can("moderation.reports.read");
  useEffect(() => {
    if (!canReadReports) return;
    let stale = false;
    listReportsRef.current?.("pending").then((r) => { if (!stale) setReportCount(groupReports(r).length); }, () => {});
    return () => { stale = true; };
  }, [canReadReports]);

  const [applicationOn, setApplicationOn] = useState(false);
  const getApplication = props.joinFormsCapable ? props.applicationActions?.getSurveyAdmin : undefined;
  useEffect(() => {
    if (props.tab !== "entry" || !getApplication) return;
    let stale = false;
    getApplication().then((a) => { if (!stale) setApplicationOn(!!a?.enabled); }, () => {});
    return () => { stale = true; };
  }, [props.tab, getApplication]);
  const [invitesInUse, setInvitesInUse] = useState<Map<string, string[]>>(new Map());
  const loadDirectoryForInvites = props.loadDirectoryListing;
  const listWidgetsForInvites = props.widgetActions?.list;
  useEffect(() => {
    if (props.tab !== "invites") return;
    let stale = false;
    Promise.all([
      loadDirectoryForInvites && props.discoveryUrl ? loadDirectoryForInvites().then((d) => d.listing?.invite_code ?? null, () => null) : null,
      listWidgetsForInvites ? listWidgetsForInvites().then((ws) => ws.map((w) => w.invite_code).filter((c): c is string => !!c), () => []) : [],
    ]).then(([directoryCode, widgetCodes]) => {
      if (stale) return;
      const m = new Map<string, string[]>();
      if (directoryCode) m.set(directoryCode, ["directory"]);
      for (const code of new Set(widgetCodes)) m.set(code, [...(m.get(code) ?? []), "widget"]);
      setInvitesInUse(m);
    });
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.tab, props.invites.length]);
  const { discoveryUrl, loadDirectoryListing, hubListed, onHubListedChange, submitToDirectory } = props;
  const cardSources = useRef(props);
  cardSources.current = props;
  /** The card as the hub holds it now: what the directory lists. */
  const readCard = async () => {
    const p = cardSources.current;
    const [landing, tags] = await Promise.all([
      p.inviteLandingActions?.load(),
      p.serverTagsActions.getDiscoveryTags().catch(() => null),
    ]);
    return { description: landing ? landing.description : p.hubDescription, tags: tags?.self_tags ?? [], languages: landing?.languages ?? [] };
  };
  const directory = useMemo(
    () =>
      discoveryUrl && loadDirectoryListing && can("directory.publish")
        ? {
            url: discoveryUrl,
            actions: {
              load: loadDirectoryListing,
              listed: hubListed,
              setListed: async (v: boolean) => { await onHubListedChange(v); },
              submit: async (invite: string | null) => {
                const l = cardListing(await readCard());
                await submitToDirectory(discoveryUrl, l.tags, l.languages, l.bio, invite);
              },
            },
          }
        : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [discoveryUrl, loadDirectoryListing, hubListed, can("directory.publish")],
  );
  const republish = directory && hubListed ? directory.actions.submit : null;
  const directoryInvite = loadDirectoryListing;
  useEffect(() => {
    republishListing.current = republish && directoryInvite
      ? async () => {
          try {
            const { listing } = await directoryInvite();
            await republish(listing?.invite_code ?? null);
          } catch (e) {
            throw new Error(t("hub.admin.visibility.republish_failed", { error: errorText(e) }));
          }
        }
      : null;
  }, [republish, directoryInvite, t]);
  const permLabel = (id: string) => t(`hub.admin.roles.perm.${id}`, { defaultValue: id });
  const needs = (...ids: string[]) =>
    ids.some(can)
      ? undefined
      : ids.length === 1
        ? t("hub.admin.locked.permission", { permission: permLabel(ids[0]) })
        : t("hub.admin.locked.permission_any", { permissions: ids.map(permLabel).join(", ") });
  const noCap = t("hub.admin.locked.capability");
  const adminOnly = t("hub.admin.locked.admin");
  const both = (a?: string, b?: string) => (a && b ? (a === b ? a : `${a} · ${b}`) : undefined);
  const directoryReason = directory
    ? undefined
    : !discoveryUrl ? t("directory.unavailable")
      : !loadDirectoryListing ? t("hub.admin.locked.no_directory")
        : needs("directory.publish");
  const widgetReason = props.widgetActions
    ? undefined
    : !props.hubSupports("hub.widgets") ? noCap : needs("hub.settings") ?? noCap;
  const inviteClientsReason = props.inviteClientsActions
    ? undefined
    : !props.hubSupports("invite.clients") ? noCap : needs("hub.settings") ?? noCap;
  const themeReason = props.hubThemeActions
    ? undefined
    : !props.hubSupports("hub.themes") ? noCap : needs("hub.appearance") ?? noCap;
  const languagesReason = props.hubLanguagesActions
    ? undefined
    : !props.hubSupports("hub.languages") ? noCap : admin ? noCap : adminOnly;
  const stickers = props.stickersAdmin;
  const mayInvite = invitePermissions(can);
  const invitePerms = props.hubSupports("invites.permissions") ? ["invites.create", "invites.revoke"] : ["invites.manage"];
  const programPerms = [props.programsActions && "roles.manage", props.supportsBoundInvites && invitePerms[0]].filter((p): p is string => !!p);
  const locked: Partial<Record<HubAdminTab, string>> = {
    card: needs("hub.settings") ?? (props.inviteLandingActions ? undefined : noCap),
    behaviour: needs("hub.settings"),
    theme: both(themeReason, languagesReason),
    visibility: both(directoryReason, widgetReason),
    entry: needs("hub.admission"),
    invites: needs(...invitePerms, "hub.settings"),
    survey: needs("surveys.manage"),
    requests: needs("hub.admission", "identity.recovery.approve"),
    members: needs("members.read"),
    roles: props.canManageRoles ? undefined : needs("roles.manage"),
    badges: needs("badges.manage"),
    certificates: needs("certs.settings", "certs.issue"),
    reports: !mod ? noCap : needs("moderation.reports.read"),
    bans: needs("moderation.ban.permanent", "moderation.ban.temporary", "banlist.read", ...(mod ? ["banlist.settings"] : [])),
    raid: !mod?.lockdown ? noCap : needs("moderation.settings"),
    audit: needs("audit.read"),
    emoji: props.emojiActions
      ? undefined
      : props.hubSupports("emojis.manage") ? needs("emojis.manage") ?? noCap : adminOnly,
    stickers: !stickers ? noCap : stickers.packs || stickers.settings || stickers.storage ? undefined : needs("stickers.packs.manage", "stickers.moderate", "hub.settings"),
    soundboard: props.canManageSoundboard ? (props.soundboardActions ? undefined : noCap) : needs("voice.soundboard.manage"),
    attachments: needs("hub.settings"),
    channelicons: needs("hub.appearance"),
    alliances: showAlliances ? undefined : needs("alliances.manage", "roles.manage"),
    otherhubs: props.crestPolicyActions ? undefined : needs("hub.settings", "badges.manage"),
    programs: (props.programsActions && props.canManageRoles) || (mayInvite.create && props.supportsBoundInvites)
      ? undefined
      : programPerms.length === 0 ? noCap : needs(...programPerms),
    integrations: needs("webhooks.incoming.manage", "webhooks.outgoing.manage"),
  };
  const open = (id: HubAdminTab) => locked[id] === undefined;
  const groups = hubAdminMenu(
    t,
    { requests: props.pendingMembers.length + recoveryCount, reports: reportCount },
    {
      card: [t("hub.admin.overview.name"), t("hub.admin.overview.description"), t("hub.admin.overview.icon"), t("hub.admin.landing.background"), t("hub.admin.landing.languages"), t("hub.admin.landing.tags"), t("hub.admin.card.button"), t("hub.admin.card.adult")],
      behaviour: [t("hub.admin.behaviour.timezone"), t("hub.admin.behaviour.birthdays"), t("hub.admin.behaviour.name_colors"), t("hub.admin.behaviour.afk_channel"), t("hub.admin.behaviour.max_depth"), ...(props.recoveryAdminTextActions ? [t("hub.admin.recovery_text.title")] : [])],
      theme: [t("hub.admin.look.theme_section"), t("translations.new_link")],
      visibility: [t("hub.admin.visibility.directory"), t("hub.admin.visibility.list"), t("hub.admin.visibility.share"), t("hub.admin.visibility.widget"), t("hub.admin.widgets.code"), t("hub.admin.widgets.new")],
      entry: [t("hub.admin.entry.min_level"), t("hub.admin.join.challenge"), t("hub.admin.join.lobby"), t("hub.admin.join.welcome"), t("hub.admin.entry.approval"), t("hub.admin.join.cert_hubs"), t("hub.admin.join.cert_types"), t("hub.admin.join.cert_invite"), t("hub.admin.join.others")],
      invites: [t("hub.admin.join.invites.code"), t("hub.admin.join.invites.uses"), t("hub.admin.join.invites.expires"), t("hub.admin.join.invites.role"), t("hub.admin.join.invites.bound"), t("hub.admin.join.invites.default_role"), t("hub.admin.invite_clients.title")],
      survey: [t("hub.admin.join.survey.before_toggle"), t("hub.admin.join.survey.after_toggle")],
      bans: [t("hub.admin.mod.bans.ours"), t("hub.admin.mod.bans.lists"), t("hub.admin.mod.bans.exceptions"), t("hub.admin.mod.bans.publish")],
      reports: [t("hub.admin.mod.reports.messages_label"), t("hub.admin.mod.reports.listed_label")],
      raid: [t("hub.admin.mod.raid.auto_on"), t("hub.admin.mod.raid.threshold"), t("hub.admin.mod.raid.lock_now")],
      requests: [t("hub.admin.join.requests.want_in", { count: 0 }), t("hub.admin.join.requests.want_back", { count: 0 })],
      stickers: [t("hub.admin.stickers.limits_title"), t("hub.admin.sticker_settings.export"), t("hub.admin.sticker_settings.external"), t("hub.admin.sticker_storage.title")],
      soundboard: [t("hub.admin.soundboard.max")],
      channelicons: [t("hub.admin.icons.add.title")],
      attachments: [t("hub.admin.attachment_settings.per_message"), t("hub.admin.attachment_settings.files"), t("hub.admin.attachment_settings.total"), t("hub.admin.attachment_settings.retention")],
      otherhubs: [t("hub.admin.links.other.crests"), t("hub.admin.links.other.received"), t("hub.admin.links.other.give")],
      alliances: [t("hub.admin.links.alliances.create"), t("hub.admin.links.alliances.join"), t("hub.admin.links.alliance.channels_word")],
      programs: [t("hub.admin.links.programs.add"), t("hub.admin.links.programs.needs")],
      integrations: [t("webhooks.section"), t("hub.admin.links.integrations.outgoing")],
      certificates: [t("hub.admin.members.certs.title")],
    },
    locked,
  );
  const active: HubAdminTab = open(props.tab) ? props.tab : (groups.flatMap((g) => g.items).find((i) => i.disabled === undefined)?.id ?? props.tab);
  const onTabRef = useRef(props.onTab);
  onTabRef.current = props.onTab;
  useEffect(() => {
    if (active !== props.tab) onTabRef.current(active);
  }, [active, props.tab]);
  const PAGES: Record<HubAdminTab, Part[]> = {
    card: ["card"],
    behaviour: ["behaviour"],
    theme: ["theme-languages"],
    visibility: ["visibility"],
    entry: ["requirements"],
    invites: ["invites"],
    survey: ["survey"],
    requests: ["admission"],
    members: ["members"],
    roles: ["roles"],
    badges: ["badges"],
    certificates: ["certificates"],
    reports: ["reports"],
    bans: ["bans"],
    raid: ["raid"],
    audit: ["audit-log"],
    emoji: ["emoji"],
    stickers: ["stickers"],
    soundboard: ["soundboard"],
    attachments: ["attachments"],
    channelicons: ["channel-icons"],
    alliances: ["alliances"],
    otherhubs: ["other-hubs"],
    programs: ["programs"],
    integrations: ["integrations"],
  };

  function renderPart(section: Part) {
    return (
      <>
        {section === "card" && props.inviteLandingActions && (
          <HubCardPage
            name={props.hubName}
            description={props.hubDescription}
            icon={props.hubIcon}
            hubId={props.hubId}
            onNameChange={edit(props.onHubNameChange)}
            onDescriptionChange={edit(props.onHubDescriptionChange)}
            onIconChange={edit(props.onHubIconChange)}
            actions={props.inviteLandingActions}
            tagsActions={props.serverTagsActions}
            crest={props.badgeActions.crest}
            tagEmoji={props.hubSupports("hub.tagemoji")}
            hubUrl={props.activeHubUrl}
            onOpenCrest={props.badgeActions.crest && can("badges.manage") ? () => props.onTab("badges") : undefined}
          />
        )}
        {section === "behaviour" && (
          <HubBehaviourPage
            channels={props.channels}
            timezone={props.timezone}
            onTimezoneChange={edit(props.onTimezoneChange)}
            birthdaysEnabled={props.birthdaysEnabled}
            onBirthdaysEnabledChange={edit(props.onBirthdaysEnabledChange)}
            nameColorMode={props.nameColorMode}
            onNameColorModeChange={edit(props.onNameColorModeChange)}
            afkChannelId={props.afkChannelId}
            onAfkChannelIdChange={edit(props.onAfkChannelIdChange)}
            afkTimeoutSecs={props.afkTimeoutSecs}
            onAfkTimeoutSecsChange={edit(props.onAfkTimeoutSecsChange)}
            maxChannelDepth={props.maxChannelDepth}
            onMaxChannelDepthChange={edit(props.onMaxChannelDepthChange)}
            recoveryText={props.recoveryAdminTextActions}
          />
        )}

        {section === "admission" && (
          <RequestsPage
            pending={props.pendingMembers}
            onApprove={props.onApproveMember}
            onReject={props.onRejectMember}
            rejectAny={!!props.rejectAny}
            loadApplication={props.loadApplication}
            loadHistory={props.memberHistory ? loadHistory : undefined}
            hubName={props.memberHistory?.hubName}
            names={names}
            recovery={props.recoveryQueue}
            admissionLocked={needs("hub.admission")}
            onLoaded={setRecoveryCount}
          />
        )}
        {section === "visibility" && (
          <HubVisibilityPage
            hubUrl={props.activeHubUrl}
            directory={directory}
            directoryReason={directoryReason}
            widget={props.widgetActions}
            widgetReason={widgetReason}
            voiceRooms={props.channels.filter((c) => c.channel_type === "voice").map((c) => ({ id: c.id, name: c.name }))}
            invites={props.invites}
            onCreateInvite={async () => (await props.onCreateInvite(null, null, null, null)) ?? undefined}
          />
        )}

        {section === "other-hubs" && (
          <OtherHubsPage
            crest={props.crestPolicyActions}
            crestReason={props.hubSupports("hub.crest") ? needs("hub.settings") ?? noCap : noCap}
            badges={props.serverTagsActions}
            badgesReason={needs("badges.manage")}
          />
        )}
        {section === "programs" && (
          <ProgramsPage
            actions={props.canManageRoles ? props.programsActions : undefined}
            createBoundInvite={mayInvite.create && props.supportsBoundInvites
              ? async (pk) => (await props.onCreateInvite(1, null, null, pk)) ?? undefined
              : undefined}
            boundSeatsApproved={!!props.boundSeatsApproved}
            onKick={can("moderation.kick") ? props.onKickMember : undefined}
            onOpenRoles={props.canManageRoles ? (roleId) => { setRoleToOpen(roleId); props.onTab("roles"); } : undefined}
            onOpenIntegrations={open("integrations") ? () => props.onTab("integrations") : undefined}
          />
        )}

        {section === "members" && (
          <MembersPage
            members={props.members}
            profiles={profiles}
            mutes={props.mutes}
            voiceMutedKeys={props.voiceMutedKeys}
            onSearchMembers={props.onSearchMembers}
            marks={memberMarks}
            listRoles={props.memberRoleActions.listRoles}
            roleEditing={props.canManageRoles ? {
              myMaxPriority: props.myMaxPriority,
              assign: props.memberRoleActions.assignRoleToUser,
              remove: props.memberRoleActions.removeRoleFromUser,
              onChanged: props.onMemberRolesChanged,
            } : undefined}
            moderation={{
              kick: props.onKickMember,
              ban: props.onBanMember,
              mute: props.onMuteMember,
              unmute: props.onUnmuteMember,
              timeout: props.onTimeoutMember,
              voiceMute: props.onVoiceMuteMember,
              voiceUnmute: props.onVoiceUnmuteMember,
            }}
            allianceRoles={props.allianceActions.roles ? { listAlliances: props.allianceActions.listAlliances, actions: props.allianceActions.roles } : undefined}
            certificates={can("certs.issue") ? {
              latest: memberCerts,
              types: certTypes,
              issue: async (pk, type) => { await certActions.issueCertManual(pk, type); loadIssuances(); },
              revoke: can("certs.revoke") ? async (pk) => { await certActions.revokeCert(pk); loadIssuances(); } : undefined,
            } : undefined}
          />
        )}

        {section === "bans" && (
          <BansPage
            bans={props.bans}
            onUnban={can("moderation.ban.permanent") ? props.onUnban : undefined}
            banlist={mod && can("banlist.settings") ? mod.banlist : undefined}
            names={names}
          />
        )}

        {section === "invites" && (mayInvite.create || mayInvite.revoke) && (
          <InviteManager
            may={mayInvite}
            invites={props.invites}
            usedBy={invitesInUse}
            activeHubUrl={props.activeHubUrl}
            myMaxPriority={props.myMaxPriority}
            isAdmin={props.isAdmin}
            supportsBoundInvites={props.supportsBoundInvites}
            supportsCustomInviteCode={props.supportsCustomInviteCode}
            onCreateInvite={async (...args) => { await props.onCreateInvite(...args); }}
            onRevokeInvite={props.onRevokeInvite}
            actions={props.inviteActions}
          />
        )}

        {section === "invites" && (
          <InviteClientsSection actions={props.inviteClientsActions} disabledReason={inviteClientsReason} />
        )}

        {section === "roles" && <RolesSection key={roleToOpen ?? "list"} initialOpenId={roleToOpen} actions={props.rolesActions} myMaxPriority={props.myMaxPriority} members={props.members} onMemberRolesChanged={props.onMemberRolesChanged} emojisPermission={props.emojisPermission} canGrant={can} />}

        {section === "integrations" && (
          <section>
            <h1>{t("settings.menu.hub.integrations")}</h1>
            <p className="st-lead">{t("hub.admin.links.integrations.lead")}</p>
            {can("webhooks.incoming.manage") && <WebhooksSection channels={props.channels} actions={props.webhookActions} hubUrl={props.activeHubUrl} />}
            {can("webhooks.outgoing.manage") && props.outgoingWebhookActions && (
              <OutgoingWebhooksSection channels={props.channels} actions={props.outgoingWebhookActions} />
            )}
          </section>
        )}

        {section === "requirements" && (
          <EntryRequirementsSection
            actions={props.entryActions}
            hubName={props.hubName}
            requireApproval={props.requireApproval}
            approvalByApplication={applicationOn}
            onRequireApprovalChange={edit(props.onRequireApprovalChange)}
            minSecurityLevel={props.minSecurityLevel}
            onMinSecurityLevelChange={edit(props.onMinSecurityLevelChange)}
          />
        )}

        {section === "badges" && (
          <BadgesSection actions={props.badgeActions} members={props.members} listRoles={props.rolesActions.listRoles} />
        )}

        {section === "soundboard" && props.canManageSoundboard && props.soundboardActions && (
          <SoundboardAdminSection actions={props.soundboardActions} names={names} />
        )}

        {section === "stickers" && props.stickersAdmin && (
          <StickersPage
            hubUrl={props.stickersAdmin.hubUrl}
            packs={props.stickersAdmin.packs}
            settings={props.stickersAdmin.settings}
            storage={props.stickersAdmin.storage}
            settingsReason={needs("hub.settings")}
            storageReason={needs("stickers.moderate")}
            rolesActions={props.rolesActions}
            canManageRoles={props.canManageRoles}
          />
        )}

        {section === "attachments" && (
          <AttachmentSettingsSection
            actions={props.attachmentSettingsActions}
            maxAttachmentBytes={props.maxAttachmentBytes}
            onMaxAttachmentBytesChange={edit(props.onMaxAttachmentBytesChange)}
          />
        )}

        {section === "emoji" && (
          <EmojiPage
            actions={props.emojiActions}
            hubUrl={props.activeHubUrl}
          />
        )}

        {section === "channel-icons" && <HubIconsSection actions={props.hubIconActions} />}

        {section === "reports" && mod && (
          <ReportsPage
            reports={mod.reports}
            flags={mod.banlistFlags}
            channels={props.channels}
            profiles={profiles}
            names={names}
            hubName={props.memberHistory?.hubName}
            ban={can("moderation.ban.permanent") ? props.onBanMember : undefined}
            canBanFromReport={!mod.pages || can("moderation.ban.permanent")}
            onLoaded={setReportCount}
            onOpenBans={open("bans") ? () => props.onTab("bans") : undefined}
            onOpenIntegrations={open("integrations") ? () => props.onTab("integrations") : undefined}
          />
        )}
        {section === "raid" && mod?.lockdown && <RaidPage actions={mod.lockdown} />}
        {section === "certificates" && (
          <CertificatesPage
            actions={certActions}
            issuances={issuances}
            types={certTypes}
            onTypesChanged={() => { loadCertTypes(); loadIssuances(); }}
            onOpenMembers={() => props.onTab("members")}
          />
        )}

        {section === "alliances" && showAlliances && (
          <AlliancesSection
            activeHubUrl={props.activeHubUrl}
            hubName={props.hubName}
            channels={props.channels}
            actions={props.allianceActions}
            managerRoles={{
              listRoles: props.rolesActions.listRoles,
              canManageRoles: props.canManageRoles,
              myMaxPriority: props.myMaxPriority,
            }}
            canManageHubAlliances={props.canManageHubAlliances}
          />
        )}
        {section === "theme-languages" && (
          <HubThemeLanguagesPage theme={props.hubThemeActions} themeReason={themeReason} languages={props.hubLanguagesActions} languagesReason={languagesReason} clientVersion={props.clientVersion} />
        )}
        {section === "survey" && (
          <SurveyPage survey={props.surveyActions} application={props.applicationActions} extendedKinds={!!props.joinFormsCapable} />
        )}
        {section === "audit-log" && (
          <AuditLogSection actions={props.auditLogActions} members={props.members} channels={props.channels} names={names} canFilterStaff={!!mod?.pages} />
        )}
      </>
    );
  }

  const menuName = props.hubName || props.joinedHubName;
  const iconNode = <Avatar src={props.hubIcon || null} name={menuName} pubkey={props.hubId} size={26} />;
  return (
    <DraftProvider value={drafts.register}>
    <DraftFlashContext.Provider value={drafts.state.flash}>
    <SettingsShell
      header={<>{iconNode}<span className="settings-menu-hub-name">{menuName}</span></>}
      groups={groups}
      active={active}
      onSelect={props.onTab}
      renderPage={(page) => PAGES[page].map((part) => <Fragment key={part}>{renderPart(part)}</Fragment>)}
      onClose={props.onClose}
      draft={drafts}
    />
    </DraftFlashContext.Provider>
    </DraftProvider>
  );
}
