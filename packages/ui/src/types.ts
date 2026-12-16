import type * as Sdk from "@wavvon/sdk";
import type { GameLaunchCard, AllianceSharedChannel, WsEventOf } from "@wavvon/core";

// Referenced by the declarations further down, which is a separate thing from
// re-exporting them for consumers.
import type { Attachment, Reaction, FavoriteHub } from "@wavvon/core";
// The hub's wire shapes live in @wavvon/core so there is one copy rather than
// three (Wavvon-clients#60). Re-exported here because every call site in this
// app already imports from this module.
export type {
  RoleInfo,
  RoleCategory,
  FavoriteHub,
  Attachment,
  AttachmentRef,
  PresenceStatus,
  Reaction,
  MemberAdminInfo,
  BanInfo,
  VoiceMuteInfo,
  MuteInfo,
  PendingUser,
  Conversation,
  DmMessage,
  DmMessageFull,
  AllianceInfo,
  AllianceMemberInfo,
  AllianceDetail,
  AllianceInvite,
  WsScreenShareStarted,
  WsScreenShareStopped,
  SyncResult,
  PendingAllianceInvite,
  LobbyStatus,
  ChallengePrompt,
  ChallengeResult,
  SurveyChoice,
  SurveyQuestion,
  Survey,
  SurveyAnswer,
  ApplicationStatus,
  SurveySubmitResult,
  SurveyChoiceAdmin,
  SurveyQuestionAdmin,
  SurveyAdmin,
  SurveyResponseAdmin,
  HubCertification,
  BlockEntry,
  AppOpenEvent,
  AppCloseEvent,
  CertPayload,
  MeInfo,
  InviteInfo,
  AllianceSharedChannel,
  BadgePayload,
  HubBadge,
  PendingBadgeOffer,
} from "@wavvon/core";


export type ReplyContext = Sdk.components["schemas"]["ReplyContext"];

export interface Message {
  id: string;
  channel_id: string;
  sender: string;
  sender_name: string | null;
  content: string;
  created_at: number;
  edited_at: number | null;
  attachments?: Attachment[];
  reactions?: Reaction[];
  reply_to?: ReplyContext | null;
  visible_to_pubkey?: string | null;
  embeds?: Embed[];
  components?: ComponentRow[];
  reply_count?: number;
  /** "Play" launch card; needs `apps.register` to author. */
  game?: GameLaunchCard | null;
  /** Shown instead of the sender's name (a bridge or webhook relaying
   *  someone); `sender` stays the real author and is shown beside it. */
  masquerade?: { name: string; avatar_url?: string } | null;
  /** The sticker sent with this message, held by this hub. */
  sticker?: Sticker | null;
}

export type StickerState = "ok" | "removed" | "evicted";

export type Sticker = Sdk.components["schemas"]["Sticker"];
export type StickerPack = Sdk.components["schemas"]["StickerPack"];
export type AdminSticker = Sdk.components["schemas"]["AdminSticker"];
export type StickerBudget = Sdk.components["schemas"]["StickerBudget"];
export type StickerUsage = Sdk.components["schemas"]["StickerUsage"];
export type StickerBlockEntry = Sdk.components["schemas"]["BlockedSticker"];

/** The attachment hub settings, as GET /hub/settings returns them. */
export interface AttachmentSettings {
  max_attachments_per_message: number;
  attachments_cap_bytes: number;
  attachments_warn_percent: number;
  attachments_retention_days: number;
  attachments_usage: { used_bytes: number; cap_bytes: number; warning: boolean; evictions: number };
}

/** The `stickers_*` hub settings, as GET /hub/settings returns them. */
export interface StickerSettings {
  stickers_max_file_bytes: number;
  stickers_packs_cap_bytes: number;
  stickers_packs_warn_percent: number;
  stickers_copies_cap_bytes: number;
  stickers_per_pack: number;
  sticker_packs_per_hub: number;
  stickers_orphan_gc_days: number;
  stickers_export: boolean;
}

export type Embed = Sdk.components["schemas"]["Embed"];
export type EmbedField = Sdk.components["schemas"]["EmbedField"];

export interface ComponentRow {
  type: "row";
  components: MessageComponent[];
}

export type MessageComponent = MessageButton | MessageSelect;

export interface MessageButton {
  type: "button";
  custom_id: string;
  label: string;
  style?: "primary" | "secondary" | "danger";
  disabled?: boolean;
}

export interface MessageSelect {
  type: "select";
  custom_id: string;
  placeholder?: string;
  options: SelectOption[];
}

export type SelectOption = Sdk.components["schemas"]["SelectOption"];
export type WornCrest = Sdk.components["schemas"]["WornCrest"];

/** A member on the roster. Presence clears to null when a frame says so, and a
 *  stand-in built from a message has no birthday. */
export type User = Omit<Sdk.components["schemas"]["UserInfo"], "status" | "status_custom" | "birthday"> & {
  status?: string | null;
  status_custom?: string | null;
  birthday?: string | null;
  is_webhook?: boolean;
  /** Set client-side on the context-menu stand-in for a sender the hub
   *  reports as no longer a member. Never sent by the hub. */
  former?: boolean;
};

export interface LinkPreview {
  url: string;
  title: string | null;
  description: string | null;
  image: string | null;
  domain: string;
}

export type AppLaunchEvent = WsEventOf<"app_launch">;
export type AppCommandDef = Sdk.components["schemas"]["AppCommandSummary"];
export type AppProfile = Sdk.components["schemas"]["AppListEntry"];
export type HubEmoji = Sdk.components["schemas"]["Emoji"];

/** A claimant's current voice standing relative to an event (events.md §7.5).
 *  Computed by the caller — this component never inspects voice/assignment
 *  state itself, only renders what it's told. */
export type ClaimantVoiceStatus =
  | { kind: "in_voice"; channelName: string }
  | { kind: "assigned"; channelName: string; voiceOnly: boolean }
  | { kind: "none" };

/** One staging-panel bucket: an event slot's claimants, or the synthesized
 *  "Unassigned" bucket (`id: null`) for plain "going" RSVPs with no slot. */
export interface StagingGroup {
  id: string | null;
  name: string;
  capacity: number | null;
  claimed: number | null;
  claimants: string[];
}

export interface Hub {
  hub_id: string;
  hub_name: string;
  hub_url: string;
  hub_icon: string | null;
  is_active: boolean;
}

export type NotifyMode = "all" | "mentions" | "silent";

export type VoiceParticipant = Sdk.components["schemas"]["VoiceParticipant"];

export interface WhisperTarget {
  type: "user" | "channel" | "role";
  id: string;
  label: string;
}

/** The dedicated whisper-reply key: press to whisper straight back at the
 *  most recent inbound whisperer. Distinct from any per-list keybind. */
export interface WhisperReplyBind {
  key?: string;
  mode: "hold" | "toggle";
}

export interface WhisperList {
  id: string;
  name: string;
  targets: WhisperTarget[];
  keybind?: string;
  /** Hold-to-whisper vs. toggle-on-keydown while `keybind` is set. Defaults
   *  to "hold" when absent (lists saved before this shipped). */
  keybindMode?: "hold" | "toggle";
}

/** Ephemeral "X played Y" attribution chip shown near the soundboard trigger. */
export interface SoundboardChip {
  id: string;
  public_key: string;
  clip_name: string;
  emoji?: string | null;
}

export type PollOption = Sdk.components["schemas"]["PollListOption"];
export type Poll = Sdk.components["schemas"]["PollListItem"];

export type RsvpStatus = EventRsvp["status"];

export type EventRsvp = Sdk.components["schemas"]["EventRsvp"];
export type EventSlot = Sdk.components["schemas"]["EventSlot"];
export type HubEvent = Sdk.components["schemas"]["EventDetail"];
export type EventMoveAssignment = Sdk.components["schemas"]["EventMoveAssignment"];

// ---- Forum ----

export type ReactionCount = Sdk.components["schemas"]["Reaction"];

/** Pre-`attachments.stored` hubs: a client-asserted URL stored verbatim. */
export interface ForumAttachment {
  url: string;
  name: string;
  mime: string;
  size: number;
}

export type TagRef = NonNullable<PostSummary["tags"]>[number];

export type ForumTagDef = Sdk.components["schemas"]["ForumTag"];
export type PostSummary = Sdk.components["schemas"]["PostSummary"];
export type ReplyView = Sdk.components["schemas"]["ReplyView"];
export type PostDetail = Sdk.components["schemas"]["PostDetail"];

export interface PostListResponse {
  posts: PostSummary[];
  cursor?: string;
}

// ---- Hub admin: alliances, external bots, webhooks, hub icons, survey ----

export type AllianceManager = Sdk.components["schemas"]["AllianceManager"];
export type Alliance = Sdk.components["schemas"]["AllianceInfo"];
export type AllianceMember = Sdk.components["schemas"]["AllianceMember"];
export type AlliancePerson = Sdk.components["schemas"]["AlliancePerson"];

export type SharedChannel = AllianceSharedChannel;

export type AllianceRole = Sdk.components["schemas"]["AllianceRole"];
export type AllianceRoleHolder = Sdk.components["schemas"]["AllianceRoleHolder"];
export type WebhookInfo = Sdk.components["schemas"]["Webhook"];
export type WebhookCreatedResult = Sdk.components["schemas"]["WebhookSecretUrl"];
export type HubIcon = Sdk.components["schemas"]["HubIcon"];
export type SurveyResponseView = Sdk.components["schemas"]["SurveyResponse"];
export type GlobalSearchResult = Sdk.components["schemas"]["SearchResult"];
export type LobbyStatusInfo = Sdk.components["schemas"]["LobbyStatus"];
export type LobbyWelcomeInfo = Sdk.components["schemas"]["LobbyWelcome"];
export type SubmitPowResultInfo = Sdk.components["schemas"]["LobbyPowResult"];

export interface HubListing {
  hub_pubkey: string;
  hub_url: string;
  name: string;
  description: string | null;
  icon: string | null;
  invite_only: boolean;
  min_security_level: number;
  invite_code: string | null;
  bio: string;
  tags: string[];
  language: string;
  nsfw?: boolean;
  /** Counts the directory last scraped; null when the hub hides them. */
  member_count?: number | null;
  online_count?: number | null;
  badges?: { payload: { label: string; issuer_url: string; issuer_pubkey: string }; signature: string }[];
}

export type Friend = Sdk.components["schemas"]["Friend"];

export type BadgeSummary = Sdk.components["schemas"]["BadgeSummary"] & {
  /** The program's declared name (`GET /apps`), resolved by the client. */
  program_name?: string | null;
};

// ---------------------------------------------------------------------------
// Shared profile editor (settings-ia.md §5 — the 2026-07-12 converged model:
// one local default + per-hub /me card). Account is generalized down to
// {id, account_label} so both web's IndexedDB IdentityRecord and desktop's
// Rust-backed AccountSummary satisfy it without either platform's account
// model leaking into packages/ui.
// ---------------------------------------------------------------------------

export interface ProfileAccountRef {
  id: string;
  account_label?: string;
}

// Props shared by every settings tab that can act on a non-active local
// account. Generic over the platform's own account shape (web's IndexedDB
// IdentityRecord, desktop's Rust-backed AccountSummary) — packages/ui only
// needs `id` and `account_label` (ProfileAccountRef), so this stays platform-
// free while each app's account type satisfies it structurally.
export interface PerAccountProps<TAccount extends ProfileAccountRef = ProfileAccountRef> {
  accounts: TAccount[] | null;
  activeId: string | null;
  managing: TAccount | null;
  onManagingChange: (id: string) => void;
}

export interface ProfileDraftFields {
  display_name: string;
  avatar: string | null;
  bio: string | null;
  pronouns: string | null;
  status_message: string | null;
  activities: string | null;
  accent_color: string | null;
  /** The member's raw name-color choice (hex `#rrggbb`, or null/unset). The
   *  hub resolves this against `name_color_mode` into `User.name_color`/
   *  `UserProfile.name_color` for rendering — this is only the write side. */
  name_color: string | null;
  cover: string | null;
  favorite_hubs: FavoriteHub[];
  show_hubs: boolean;
  /** MM-DD, never a year. null = unset/cleared. */
  birthday: string | null;
  /** Ids of the hub badges this card hides from other members (`badges.hide`).
   *  The default profile keeps the shared card's list across every hub; a
   *  hub's card holds only its own. Absent = leave the hub's list unchanged. */
  hidden_badges?: string[];
}

/** A badge earned on one hub, as that hub's own profile read returns it. */
export interface EarnedHubBadge {
  id: string;
  label: string;
  /** Hidden from other members; only the holder's own read carries it. */
  hidden?: boolean;
  icon?: string | null;
  program_pubkey?: string | null;
  program_name?: string | null;
}

export interface HubProfileSnapshot extends Omit<ProfileDraftFields, "display_name"> {
  // Unlike ProfileDraftFields (a write payload, where display_name is
  // required), a hub's read response can have no display_name set yet.
  display_name: string | null;
  /** Earned on that hub, shown in the editor card as members see them. */
  badges: EarnedHubBadge[];
  /** The hub advertises `badges.hide`: its badges can be hidden from everyone,
   *  and `hidden_badges` is what the hub holds. */
  hides_badges: boolean;
  /** The hub advertises `badges.earned`: `badges` are the member's own
   *  catalogue awards, which the portfolio also holds as certificates. */
  lists_earned_badges?: boolean;
}

// A member's own earned hub certifications + achievement badges, aggregated
// from every hub they're on.
export type MyCertification = Sdk.components["schemas"]["Certification"] & {
  /** Which hub it was read from; set by the client. */
  hub_url?: string;
};

export interface ProfileEditorActions {
  getMyProfileOnHub: (hubId: string, publicKey: string) => Promise<HubProfileSnapshot>;
  updateMyProfileOnHub: (hubId: string, profile: ProfileDraftFields) => Promise<void>;
  /** Sentinel error message thrown by getMyProfileOnHub/updateMyProfileOnHub
   *  when the hub has no live session this run (saved but never connected,
   *  or offline) — shown as a friendly note instead of a raw error. */
  noHubSessionError: string;
  loadDefaultProfile: (accountId: string) => ProfileDraftFields | null;
  saveDefaultProfile: (profile: ProfileDraftFields, accountId: string) => void;
  loadFollowsDefault: (accountId: string) => string[];
  saveFollowsDefault: (hubIds: string[], accountId: string) => void;
  /** Identity-wide badges shown live in the Bio tab's default context —
   *  the same read MyCertificationsSection uses for its full list. */
  listMyCertifications: (pubkey: string) => Promise<MyCertification[]>;
  /** Per-hub "findable by allies" switch. Both omitted where the platform has
   *  no wrapper; `loadFindableByAllies` resolves null for a hub without the
   *  `alliance.people` capability, which hides the control. */
  loadFindableByAllies?: (hubId: string) => Promise<boolean | null>;
  saveFindableByAllies?: (hubId: string, value: boolean) => Promise<void>;
  /** Per-hub "leave me out of the online widget" switch; null where the hub
   *  has no widget, which hides the control. */
  loadWidgetHidden?: (hubId: string) => Promise<boolean | null>;
  saveWidgetHidden?: (hubId: string, value: boolean) => Promise<void>;
}

/** A hub profile; the clients call its key `pubkey`. */
export type UserProfile = Omit<Sdk.components["schemas"]["UserProfile"], "public_key" | "badges"> & {
  pubkey: string;
  badges: BadgeSummary[];
};

export type MemberExit = Sdk.components["schemas"]["MemberExit"];
export type PublicHubEntry = Sdk.components["schemas"]["PublicHubEntry"];
export type PublicHubProfile = Sdk.components["schemas"]["PublicHubProfile"];
export type HubStreamInfo = Sdk.HubStreamInfo;

export type ActiveStream = Omit<HubStreamInfo, "channel_id">;

// ---------------------------------------------------------------------------
// Channel permission overwrites (Nested Channels §3.6) — ChannelSettingsModal
// ---------------------------------------------------------------------------

export type ChannelRoleOverwrites = Sdk.components["schemas"]["PermissionOverwrites"];
export type ChannelRolePermissions = Sdk.components["schemas"]["RolePermissions"];
export type ChannelAllianceRolePermissions = Sdk.components["schemas"]["AllianceRolePermissions"];
export type ChannelPermissionsResponse = Sdk.components["schemas"]["ChannelPermissions"];

// ---------------------------------------------------------------------------
// HubAdminPage (parity hoist, 2026-07-20)
// ---------------------------------------------------------------------------

/** Hub-wide policy for resolving a member's name color when both a role
 *  color and a user-chosen name_color are present. Default "role_over_user". */
export type NameColorMode = "user_over_role" | "role_over_user" | "role_only" | "user_only" | "none";

export interface HubSelfTagSettings {
  self_tags: string[];
  nsfw: boolean;
  /** Present on a hub with `hub.tagemoji`. */
  emoji?: Record<string, string>;
}

export type SoundboardClip = Sdk.components["schemas"]["SoundboardClip"];
export type AuditLogEntry = Sdk.components["schemas"]["AuditLogEntry"];

export interface AuditLogPage {
  entries: AuditLogEntry[];
  next_cursor: number | null;
  /** False for a hub without `audit.newest`: oldest first, no filters. */
  newestFirst: boolean;
}

export type CertIssuance = Sdk.components["schemas"]["CertIssuance"];
export type CertType = Sdk.components["schemas"]["CertType"];
export type TrustedCertType = Sdk.components["schemas"]["TrustedCertType"];
export type CertAdmissionSettings = Sdk.components["schemas"]["CertSettings"];

export type ChallengeMode = "off" | "click" | "puzzle" | "both";
export type ChallengeDifficulty = "easy" | "medium";

// ---- Recovery contacts / rotation-attestation (recovery-attestation.md) ----

export type RecoveryContactItem = Sdk.RecoveryContact;
export type RecoveryRequestToAttest = Sdk.RecoveryRequestToAttest;

/** Someone who can be picked as a recovery contact, or as the account you
 *  were: this hub's members and your friends. */
export interface RecoveryPerson {
  pubkey: string;
  display_name: string | null;
  avatar?: string | null;
}

export type RecoveryAdminRequest = Sdk.components["schemas"]["PendingRotationRequest"];
export type RecoveryRequestBundle = Sdk.RecoveryRequestBundle;
export type MemberHistoryEntry = Sdk.components["schemas"]["ModerationHistoryEntry"];
export type Report = Sdk.components["schemas"]["Report"];

export type ReportAction = "dismiss" | "delete_message" | "ban_user";

export type BanlistSource = Sdk.components["schemas"]["BanlistSource"];
export type FederatedBanEntry = Sdk.components["schemas"]["FederatedBan"];
export type BanlistOverride = Sdk.components["schemas"]["BanlistOverride"];

// ---- Event subscriptions (shared shape: bots and outgoing webhooks) ----

export type EventSubscription = Sdk.components["schemas"]["AppSubscription"];

// ---- Outgoing webhooks ----

export type OutgoingWebhookSummary = Sdk.components["schemas"]["OutgoingWebhook"];
export type OutgoingWebhookCreatedResult = Sdk.components["schemas"]["CreatedOutgoingWebhook"];
export type OutgoingWebhookDelivery = Sdk.components["schemas"]["WebhookDelivery"];

export type BadgeRule = "manual" | "member_age" | "online" | "messages" | "active_days" | "voice" | "role_held";

export type BadgeLevel = Sdk.components["schemas"]["BadgeLevel"];
export type BadgeDef = Sdk.components["schemas"]["BadgeDef"];
export type BadgeDefRequest = Sdk.components["schemas"]["BadgeDefRequest"];
export type BadgeAward = Sdk.components["schemas"]["BadgeAward"];
export type BanlistFlag = Sdk.components["schemas"]["BanlistFlag"];

/** Moderation-history reads for the Members list and approval queue. Omitted
 *  when the viewer lacks the permission; `listBanlistFlags` also when the hub
 *  lacks `moderation.banlistflags`. */
export interface MemberHistoryActions {
  fetchMemberHistory: (pubkey: string) => Promise<MemberHistoryEntry[]>;
  listBanlistFlags?: (status: "pending", cursor?: string) => Promise<BanlistFlag[]>;
  /** Hub name by pubkey when the client knows that hub. */
  hubName?: (pubkey: string) => string | undefined;
}
