// Shared type definitions for the Wavvon desktop client.
//
// The hub's shapes come from @wavvon/sdk, through @wavvon/core and @wavvon/ui.
// Re-exported here because every call site in this app imports from this module.
// Declared here is only what the Rust side answers on its own.
import type { WsEventOf } from "@wavvon/core";
export type {
  RoleInfo,
  RoleCategory,
  Attachment,
  PresenceStatus,
  MemberAdminInfo,
  BanInfo,
  VoiceMuteInfo,
  MuteInfo,
  PendingUser,
  Conversation,
  DmMessage,
  DmMessageFull,
  AllianceInfo,
  AllianceDetail,
  AllianceInvite,
  SyncResult,
  PendingAllianceInvite,
  LobbyStatus,
  ChallengePrompt,
  ChallengeResult,
  Survey,
  SurveyAnswer,
  SurveySubmitResult,
  SurveyAdmin,
  SurveyResponseAdmin,
  BlockEntry,
  AppOpenEvent,
  AppCloseEvent,
  MeInfo,
  InviteInfo,
  AllianceSharedChannel,
  HubBadge,
  PendingBadgeOffer,
} from "@wavvon/core";

export type { Channel } from "@wavvon/core";

export type { HubIcon } from "@wavvon/ui";

export type { Message, User } from "@wavvon/ui";

export type { NotifyMode } from "@wavvon/ui";
export type { SoundboardClip } from "@wavvon/ui";

export type { VoiceParticipant } from "@wavvon/ui";

export type { Hub } from "@wavvon/ui";

export type { Friend, UserProfile, PublicHubProfile } from "@wavvon/ui";

export type { HubStreamInfo } from "@wavvon/ui";

export type WsHubStreams = WsEventOf<"hub_streams">;

export type { ActiveStream } from "@wavvon/ui";

export type { ScreenShareOpts } from "@wavvon/ui";

// ---- App profile ----

export type { AppProfile } from "@wavvon/ui";

// ---- Webhooks ----

export type { WebhookInfo } from "@wavvon/ui";

export type { WebhookCreatedResult } from "@wavvon/ui";

// ---- Forum ----

export type {
  ForumTagDef,
  PostSummary,
  ReplyView,
  PostDetail,
} from "@wavvon/ui";

// ---- Device list ----

export interface PairedDevice {
  subkey_pubkey: string;
  device_label: string;
  issued_at: number;
  not_after: number | null;
  is_this_device: boolean;
}

// ---- Polls ----

export type { Poll, RsvpStatus, EventRsvp, HubEvent, EventMoveAssignment } from "@wavvon/ui";

// ---- Link preview ----

export type { LinkPreview } from "@wavvon/ui";

export interface TauriFile extends File {
  path?: string;
}

// ---- Mini-app events ----

export type { AppLaunchEvent } from "@wavvon/ui";
