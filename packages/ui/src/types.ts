import type { GameLaunchCard } from "@wavvon/core";

// Referenced by the declarations further down, which is a separate thing from
// re-exporting them for consumers.
import type { Attachment, AttachmentRef, Reaction, FavoriteHub, RoleInfo } from "@wavvon/core";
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
  WsScreenShareChunkOut,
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


export interface ReplyContext {
  message_id: string;
  sender: string;
  sender_name: string | null;
  content_preview: string;
}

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

export interface Sticker {
  id: string;
  name: string;
  /** Relative to the hub that holds the message: `/stickers/{sha256}`. */
  url: string;
  sha256: string;
  width: number;
  height: number;
  origin_hub_url: string | null;
  origin_hub_name: string | null;
  state: StickerState;
}

export interface StickerPack {
  id: string;
  name: string;
  created_by: string;
  created_at: number;
  stickers: Sticker[];
}

export interface AdminSticker {
  id: string;
  sha256: string;
  name: string;
  size_bytes: number;
  width: number;
  height: number;
  pack_id: string | null;
  uploader: string;
  origin_hub_url: string | null;
  origin_hub_name: string | null;
  created_at: number;
  last_used_at: number;
  state: StickerState;
  message_count: number;
}

export interface StickerBudget {
  count: number;
  bytes: number;
  cap_bytes: number;
}

export interface StickerUsage {
  packs: StickerBudget;
  packs_warning: boolean;
  copies: StickerBudget;
  evictions: number;
}

export interface StickerBlockEntry {
  sha256: string;
  blocked_by: string;
  reason: string | null;
  created_at: number;
}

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

export interface Embed {
  title?: string;
  url?: string;
  description?: string;
  color?: string;
  fields?: EmbedField[];
  thumbnail_url?: string;
  image_url?: string;
  footer?: { text: string };
}

export interface EmbedField {
  name: string;
  value: string;
  inline?: boolean;
}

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

export interface SelectOption {
  label: string;
  value: string;
  description?: string;
}

/** A crest worn on this hub, drawn by another hub (hub-crest.md). The hub
 *  omits it when nothing is worn or its crest policy hides it. */
export interface WornCrest {
  hub_url: string;
  hub_name: string;
  level: number;
  level_name: string;
  kind: "editor" | "image";
  icon?: string;
  text?: string;
  colors: string[];
  /** Made absolute by the client on arrival; the hub sends a path. */
  image_url?: string;
  alt?: string;
  verified: boolean;
}

export interface User {
  public_key: string;
  display_name: string | null;
  avatar: string | null;
  online: boolean;
  /** Presence while online: absent/null = plain online, "away", "dnd". */
  status?: string | null;
  /** Optional short custom status text (only present while online). */
  status_custom?: string | null;
  group_role: string | null;
  /** Priority of `group_role`, to order the member list; absent on older hubs. */
  group_role_priority?: number | null;
  is_webhook?: boolean;
  /** MM-DD (never a year) — null/absent when unset or the hub has birthdays
   *  disabled (the server omits it entirely in that case). */
  birthday?: string | null;
  /** Final, server-resolved name color (`#rrggbb`) per the hub's
   *  `name_color_mode` — clients render it as-is, no priority logic. Null
   *  when nothing resolved (mode "none", or neither role nor user color set). */
  name_color: string | null;
  crest?: WornCrest | null;
  /** Set client-side on the context-menu stand-in for a sender the hub
   *  reports as no longer a member. Never sent by the hub. */
  former?: boolean;
}

export interface LinkPreview {
  url: string;
  title: string | null;
  description: string | null;
  image: string | null;
  domain: string;
}

export interface AppLaunchEvent {
  type: "app_launch";
  app_id: string;
  title: string;
  description: string;
  channel_id: string;
}

export interface AppCommandDef {
  name: string;
  description: string;
}

export interface AppProfile {
  pubkey: string;
  name: string;
  avatar_url: string | null;
  description: string | null;
  commands: AppCommandDef[];
  /** Profile-declared game descriptor: what a client needs to offer Play
   *  without a launch-card message in view. Absent = none declared. */
  game?: GameLaunchCard | null;
}

export interface HubEmoji {
  id: string;
  name: string;
  url: string;
}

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

export interface VoiceParticipant {
  public_key: string;
  display_name: string | null;
  /** Set only for an alliance-voice visitor: the hub that vouched for them
   *  (alliances.md). Their name is hub-asserted, not proven, so it is
   *  rendered as mediated — never as a plain member name. */
  visiting_from?: string | null;
  /** Self-mute and deafen as the participant reported them; only hubs with
   *  `voice.mute.state` send these, and absent means unknown, not unmuted. */
  muted?: boolean;
  deafened?: boolean;
}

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

export interface PollOption {
  id: string;
  text: string;
  vote_count: number;
  voted: boolean;
}

export interface Poll {
  id: string;
  channel_id: string;
  question: string;
  options: PollOption[];
  total_votes: number;
  created_by: string;
  created_at: number;
  ends_at: number | null;
  is_deleted: boolean;
}

export type RsvpStatus = "going" | "maybe" | "not_going";

// Matches the hub's RsvpEntry field name exactly (hub/src/routes/events.rs)
// — GET /events/:id/rsvps returns `user_pubkey`, not `pubkey`.
export interface EventRsvp {
  user_pubkey: string;
  status: RsvpStatus;
}

export interface EventSlot {
  id: string;
  name: string;
  capacity: number | null;
  position: number;
  claimed: number;
  claimants: string[];
}

export interface HubEvent {
  id: string;
  channel_id?: string;
  title: string;
  description: string | null;
  location: string | null;
  starts_at: number;
  // Matches the hub's `ends_at` field name (see hub/src/routes/events.rs).
  ends_at: number | null;
  creator_pubkey?: string;
  created_at: number;
  rsvp_counts: { going: number; maybe: number; not_going: number };
  my_rsvp?: RsvpStatus;
  slots: EventSlot[];
  reminder_minutes: number | null;
  reminder_sent_at: number | null;
  // events.md §5/§6: hub-level visibility and sub-channel card fan-out.
  // Both default false server-side and are always present on responses.
  hub_wide: boolean;
  propagate_to_children: boolean;
}

// A queued voice-move (events.md §7.3) — persisted when a staging-panel
// move targets a member who isn't in voice yet, applied on their next join.
export interface EventMoveAssignment {
  user_pubkey: string;
  target_channel_id: string;
  assigned_by: string;
  created_at: number;
  voice_only: boolean;
}

// ---- Forum ----

export interface ReactionCount {
  emoji: string;
  count: number;
  me: boolean;
}

/** Pre-`attachments.stored` hubs: a client-asserted URL stored verbatim. */
export interface ForumAttachment {
  url: string;
  name: string;
  mime: string;
  size: number;
}

/** Tag assignment as it rides along a post (forum.md §10.2) — just enough
 * to render a chip; the full definition (position, created_at) lives in
 * ForumTagDef and is only needed by the admin tag editor. */
export interface TagRef {
  id: string;
  label: string;
  color?: string | null;
}

/** A channel's tag vocabulary entry (forum.md §10.1), admin-curated via
 * `manage_posts`. `channel_id`/`position`/`created_at` matter to the admin
 * editor and list ordering; post-facing chips only need `TagRef`. */
export interface ForumTagDef {
  id: string;
  channel_id: string;
  label: string;
  color: string | null;
  position: number;
  created_at: number;
}

export interface PostSummary {
  id: string;
  channel_id: string;
  author_pubkey: string;
  title: string | null;
  /** Start of the body; absent on older hubs and deleted posts. */
  excerpt?: string;
  created_at: number;
  edited_at: number | null;
  is_pinned: boolean;
  is_locked: boolean;
  reply_count: number;
  last_activity_at: number;
  is_deleted: boolean;
  unread_reply_count?: number | null;
  reactions?: ReactionCount[];
  attachments?: (AttachmentRef | ForumAttachment)[];
  /** Origin hub public key hex when authored through the alliance forum
   * write-proxy (forum federation phase 2); absent for locally-authored posts. */
  author_hub?: string | null;
  /** Absent on older hubs that haven't shipped tags yet — default to []. */
  tags?: TagRef[];
}

export interface ReplyView {
  id: string;
  post_id: string;
  author_pubkey: string;
  body: string | null;
  created_at: number;
  edited_at: number | null;
  reply_to_id: string | null;
  is_deleted: boolean;
  reactions?: ReactionCount[];
  attachments?: (AttachmentRef | ForumAttachment)[];
  author_hub?: string | null;
}

export interface PostDetail extends PostSummary {
  body: string | null;
  replies: ReplyView[];
  reply_cursor?: string;
}

export interface PostListResponse {
  posts: PostSummary[];
  cursor?: string;
}

// ---- Hub admin: alliances, external bots, webhooks, hub icons, survey ----

/** A local role delegated to manage one alliance (`alliance.permissions`). */
export interface AllianceManager {
  role_id: string;
  role_name: string;
  granted_by: string;
  granted_at: number;
}

export interface Alliance {
  id: string;
  name: string;
  created_by: string;
  created_at: number;
  /** The other member hubs, oldest first (`links.names`). */
  member_hub_names?: string[];
}

export interface AllianceMember {
  hub_public_key: string;
  hub_name: string;
  hub_url: string;
  joined_at: number;
}

export interface AlliancePerson {
  public_key: string;
  master_pubkey: string;
  display_name: string | null;
  avatar: string | null;
}

export interface SharedChannel {
  channel_id: string;
  channel_name: string;
  hub_public_key: string;
  hub_name: string;
  channel_type: "text" | "voice" | "forum" | "banner" | "spawner";
  parent_id: string | null;
  is_category: boolean;
}

/** One role of an alliance's shared list (`alliance.roles`). The base role
 *  "Alleati" is `builtin`: every visitor holds it and it is never assigned. */
export interface AllianceRole {
  id: string;
  name: string;
  colour: string | null;
  builtin: boolean;
  /** This hub's members holding it. */
  holders_here: number;
  /** Every member hub that answered, this one included. */
  holders_total: number;
}

export interface AllianceRoleHolder {
  public_key: string;
  display_name: string | null;
}

export interface WebhookInfo {
  id: string;
  display_name: string;
  channel_id: string;
  channel_name: string | null;
  webhook_url: string;
  created_by: string;
  created_at: number;
}

export interface WebhookCreatedResult {
  id: string;
  webhook_url: string;
}

export interface HubIcon {
  id: string;
  name: string;
  svg_content: string;
  uploaded_by: string;
  created_at: number;
}

export interface SurveyResponseView {
  response_id: string;
  pubkey: string;
  display_name?: string;
  submitted_at: number;
  answers: { question_id: string; prompt: string; choice_label?: string; text_answer?: string }[];
}

export interface GlobalSearchResult {
  message_id: string;
  channel_id: string;
  channel_name: string;
  sender: string;
  sender_name: string | null;
  content_preview: string;
  created_at: number;
}

export interface LobbyStatusInfo {
  status: string;
  required_level: number;
  current_level: number;
  entered_at?: number | null;
  welcome_md?: string | null;
}

export interface LobbyWelcomeInfo {
  welcome_md: string;
  hub_name?: string;
  required_level?: number;
}

export interface SubmitPowResultInfo {
  promoted: boolean;
  new_level: number;
}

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

export interface Friend {
  public_key: string;
  display_name: string | null;
  /** When non-null, this friend lives on another hub. DMs to them will be
   *  routed to this hub via the federated DM outbox. */
  hub_url: string | null;
  since: number;
}

export interface BadgeSummary {
  id: string;
  label: string;
  color?: string;
  icon?: string | null;
  /** Set on a badge a program created and gives out (`badges.earned`). */
  program_pubkey?: string | null;
  /** The program's declared name (`GET /apps`), resolved by the client. */
  program_name?: string | null;
}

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
export interface MyCertification {
  payload: {
    subject_kind: string;
    issuer_pubkey: string;
    issuer_url: string;
    subject_pubkey: string;
    member_since: number;
    standing: "good" | "revoked";
    pow_level: number | null;
    issued_at: number;
    expires_at: number;
    capabilities: string[];
    label?: string | null;
    description?: string | null;
    icon?: string | null;
  };
  signature: string;
  /** Which hub this cert was read from (client-side annotation). */
  hub_url?: string;
}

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

export interface UserProfile {
  pubkey: string;
  display_name: string | null;
  avatar: string | null;
  bio: string | null;
  pronouns: string | null;
  status_message: string | null;
  activities: string | null;
  accent_color: string | null;
  cover: string | null;
  favorite_hubs: FavoriteHub[];
  show_hubs: boolean;
  joined_at: number;
  roles: RoleInfo[];
  badges: BadgeSummary[];
  birthday: string | null;
  /** Final, server-resolved name color — see User.name_color. */
  name_color: string | null;
  crest?: WornCrest | null;
  /** Hubs with `members.former`: true when this key is no longer a member.
   *  Everything else on the profile is then empty or absent. */
  former_member?: boolean;
  /** Only for a viewer holding moderation.kick or moderation.ban. */
  exit?: MemberExit;
}

export interface MemberExit {
  kind: "left" | "kicked" | "banned";
  at: number;
  by: string | null;
  reason: string | null;
}

export interface PublicHubEntry {
  hub_url: string;
  hub_name: string;
  joined_at: number;
}

export interface PublicHubProfile {
  pubkey: string;
  display_name: string;
  avatar: string | null;
  public_hubs: PublicHubEntry[];
  issued_at: number;
  signature: string;
}

export interface HubStreamInfo {
  channel_id: string;
  stream_id: string;
  sharer_pubkey: string;
  kind: "screen" | "webcam";
  mime: string;
  has_audio: boolean;
}

export interface ActiveStream {
  stream_id: string;
  sharer_pubkey: string;
  kind: "screen" | "webcam";
  mime: string;
  has_audio: boolean;
}

// ---------------------------------------------------------------------------
// Channel permission overwrites (Nested Channels §3.6) — ChannelSettingsModal
// ---------------------------------------------------------------------------

export interface ChannelRoleOverwrites {
  allow: string[];
  deny: string[];
}

export interface ChannelRolePermissions {
  role_id: string;
  role_name: string;
  overwrites: ChannelRoleOverwrites;
  inherited: string[];
  effective: string[];
}

/** An alliance role as a channel's permissions list it (`alliance.roles`). */
export interface ChannelAllianceRolePermissions extends ChannelRolePermissions {
  alliance_id: string;
  alliance_name: string;
  builtin: boolean;
}

export interface ChannelPermissionsResponse {
  channel_id: string;
  roles: ChannelRolePermissions[];
  /** For each alliance the channel is shared into: "Alleati" and the
   *  alliance's roles. Absent on a hub without `alliance.roles`. */
  alliance_roles?: ChannelAllianceRolePermissions[];
}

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

export interface SoundboardClip {
  id: string;
  name: string;
  emoji: string | null;
  uploader: string;
  duration_ms: number;
  size_bytes: number;
  created_at: number;
}

export interface AuditLogEntry {
  seq: number;
  event_type: string;
  at: number;
  actor_pubkey: string | null;
  target_pubkey: string | null;
  channel_id?: string | null;
  payload?: unknown;
}

export interface AuditLogPage {
  entries: AuditLogEntry[];
  next_cursor: number | null;
  /** False for a hub without `audit.newest`: oldest first, no filters. */
  newestFirst: boolean;
}

export interface CertIssuance {
  id: string;
  subject_pubkey: string;
  issued_at: number;
  expires_at: number;
  standing: "good" | "revoked";
  revoked_at?: number | null;
  /** What was signed: a type from the hub's catalogue, or a badge's label. */
  payload?: { cert_type?: string | null; label?: string | null };
}

/** A type from a hub's certificate catalogue (`GET /certs/types`). */
export interface CertType {
  id: string;
  name: string;
  description?: string | null;
}

export interface TrustedCertType {
  issuer: string;
  cert_type: string;
}

export interface CertAdmissionSettings {
  /** Certified admission: present on hubs that have it. */
  cert_trusted_types?: TrustedCertType[];
  cert_others?: "lobby" | "refuse";
  cert_replaces_invite?: boolean;
  cert_auto_issue: boolean;
  cert_min_age_days: number;
  cert_validity_days: number;
  cert_trusted_issuers: string[];
  /** issuer pubkey → base URL, for issuers this hub can pull a portfolio
   *  from (hub-certifications.md §11). Sparse: an issuer without an
   *  address is still trusted, just not pullable. Absent from hubs that
   *  predate the field. */
  cert_issuer_urls?: Record<string, string>;
}

export type ChallengeMode = "off" | "click" | "puzzle" | "both";
export type ChallengeDifficulty = "easy" | "medium";

// ---- Recovery contacts / rotation-attestation (recovery-attestation.md) ----

export interface RecoveryContactItem {
  pubkey: string;
  added_at: number;
  display_name?: string | null;
}

/** `GET /recovery/requests/to-attest`: an open request naming you as a contact. */
export interface RecoveryRequestToAttest {
  id: string;
  old_pubkey: string;
  new_pubkey: string;
  reason: string | null;
  created_at: number;
  attestation_count: number;
  threshold: number;
}

/** Someone who can be picked as a recovery contact, or as the account you
 *  were: this hub's members and your friends. */
export interface RecoveryPerson {
  pubkey: string;
  display_name: string | null;
  avatar?: string | null;
}

export interface RecoveryAdminRequest {
  id: string;
  old_pubkey: string;
  new_pubkey: string;
  status: string;
  reason: string | null;
  created_at: number;
  attestation_count: number;
  /** Attestations the old key's contacts must give; 0 when it has no recovery settings. `settings.readback`. */
  threshold?: number;
}

/** GET /recovery/rotation-request/:id — the bundle a reviewing contact signs,
 *  plus progress. Also what a requester polls for its own open request. */
export interface RecoveryRequestBundle {
  id: string;
  hub_pubkey: string;
  old_pubkey: string;
  new_pubkey: string;
  nonce: string;
  status: string;
  attestation_count: number;
  threshold: number;
}

/**
 * What another hub has said about a member, from the federated ban lists this
 * hub subscribes to.
 *
 * `policy` is the half that makes it readable: `hard-reject` means the entry
 * would have refused admission, `soft-flag` that it did not and is here to be
 * read. Without it the two are indistinguishable and mean opposite things.
 * `unknown` is an entry whose source is no longer subscribed — inert, kept
 * visible rather than hidden.
 *
 * Deliberately not a verdict. Another hub's ban is another hub's decision,
 * made for reasons this one cannot see; a moderator gets the source, the
 * reason and the date, and makes their own.
 */
export interface MemberHistoryEntry {
  source_hub_pubkey: string;
  policy: "hard-reject" | "soft-flag" | "unknown";
  reason?: string | null;
  added_at: number;
}

/** A member-filed report about one message, as the hub returns it from
 *  `GET /admin/reports`. */
export interface Report {
  id: string;
  message_id: string;
  message_content: string | null;
  channel_id: string;
  /** Who wrote the message; on a hub with `moderation.pages`. */
  message_author_pubkey?: string;
  reporter_pubkey: string;
  reason: string;
  reported_at: number;
  status: string;
}

export type ReportAction = "dismiss" | "delete_message" | "ban_user";

/** Federated ban lists (`federated-bans.md`): a hub this one subscribes to,
 *  what it publishes, and the local overrides that win over both. */
export interface BanlistSource {
  url: string;
  policy: "hard-reject" | "soft-flag";
  added_at: number;
  issuer_pubkey?: string;
  /** The source hub's name, once a sync reached it (`moderation.pages`). */
  name?: string | null;
  /** Entries its last sync left (`moderation.pages`). */
  entry_count?: number;
}

export interface FederatedBanEntry {
  source_hub_pubkey: string;
  target_master_pubkey: string;
  reason?: string;
  added_at: number;
  synced_at: number;
}

export interface BanlistOverride {
  target_pubkey: string;
  override_type: "whitelist" | "blacklist";
  reason?: string;
  created_at: number;
}

// ---- Event subscriptions (shared shape: bots and outgoing webhooks) ----

export interface EventSubscription {
  event: string;
  channels?: string[];
}

// ---- Outgoing webhooks ----

export interface OutgoingWebhookSummary {
  id: string;
  url: string;
  display_name: string | null;
  active: boolean;
  failure_count: number;
  last_delivery_at: number | null;
  last_failure_at: number | null;
  created_at: number;
  created_by_pubkey: string;
  subscription_count: number;
}

export interface OutgoingWebhookCreatedResult {
  id: string;
  url: string;
  display_name: string | null;
  secret: string;
}

export interface OutgoingWebhookDelivery {
  id: string;
  webhook_id: string;
  event_type: string;
  event_seq: number | null;
  attempted_at: number;
  attempt_number: number;
  status_code: number | null;
  success: boolean;
  error_msg: string | null;
}

export type BadgeRule = "manual" | "member_age" | "online" | "messages" | "active_days" | "voice" | "role_held";

export interface BadgeLevel {
  level: number;
  name: string;
  /** Seconds for member_age, online, voice and role_held; a count for messages and active_days. */
  threshold: number;
}

export interface BadgeDef {
  id: string;
  name: string;
  icon?: string | null;
  description?: string | null;
  rule: string;
  role_id?: string | null;
  keep_while: boolean;
  program_pubkey?: string | null;
  declared_rule?: string | null;
  hidden: boolean;
  levels: BadgeLevel[];
  /** Members per level number. */
  holders: Record<string, number>;
}

export interface BadgeDefRequest {
  name: string;
  icon?: string;
  description?: string;
  rule: BadgeRule;
  role_id?: string;
  keep_while?: boolean;
  levels: BadgeLevel[];
}

export interface BadgeAward {
  subject_pubkey: string;
  level: number;
  awarded_at: number;
}

/** A member a `soft-flag` ban-list source lists, as `GET /moderation/banlist-flags`
 *  returns it. Advisory: the hub does nothing to the member. */
export interface BanlistFlag {
  id: string;
  subject_pubkey: string;
  source_hub_pubkey: string;
  /** The followed source's name (`moderation.pages`). */
  source_name?: string | null;
  reason: string | null;
  listed_at: number;
  raised_at: number;
  status: "pending" | "dismissed";
}

/** Moderation-history reads for the Members list and approval queue. Omitted
 *  when the viewer lacks the permission; `listBanlistFlags` also when the hub
 *  lacks `moderation.banlistflags`. */
export interface MemberHistoryActions {
  fetchMemberHistory: (pubkey: string) => Promise<MemberHistoryEntry[]>;
  listBanlistFlags?: (status: "pending", cursor?: string) => Promise<BanlistFlag[]>;
  /** Hub name by pubkey when the client knows that hub. */
  hubName?: (pubkey: string) => string | undefined;
}
