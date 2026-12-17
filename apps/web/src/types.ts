// Type definitions for the Wavvon web client.
//
// The hub's shapes come from @wavvon/sdk, through @wavvon/core and @wavvon/ui.
// Re-exported here because every call site in this app imports from this module.
import type * as Sdk from "@wavvon/sdk";
export type {
  RoleInfo,
  RoleCategory,
  FavoriteHub,
  Attachment,
  AttachmentRef,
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
  PendingAllianceInvite,
  LobbyStatus,
  ChallengePrompt,
  ChallengeResult,
  SurveyChoice,
  SurveyQuestion,
  Survey,
  SurveyAnswer,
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

export type { PinnedMessageEntry as PinnedMessage } from "@wavvon/ui";

import type { UserProfile } from "@wavvon/ui";
export type { UserProfile };

export type {
  Poll,
  RsvpStatus,
  EventRsvp,
  EventSlot,
  HubEvent,
  EventMoveAssignment,
  VoiceParticipant,
} from "@wavvon/ui";

export type { Message, User } from "@wavvon/ui";

export type { NotifyMode } from "@wavvon/ui";

export type { Hub } from "@wavvon/ui";

export type { ChannelRoleOverwrites, ChannelRolePermissions, ChannelPermissionsResponse } from "@wavvon/ui";

export type { SoundboardClip } from "@wavvon/ui";

export type { Friend } from "@wavvon/ui";

export type HomeHubList = Sdk.components["schemas"]["HomeHubList"];
export type SubkeyCert = Sdk.SubkeyCert;
export type RevocationEntry = Sdk.components["schemas"]["RevocationEntry"];
export type SignedPrefsBlob = Sdk.components["schemas"]["SignedPrefsBlob"];

export type { PublicHubProfile } from "@wavvon/ui";

export type { ActiveStream } from "@wavvon/ui";

export type { HubStreamInfo } from "@wavvon/ui";

export interface ScreenShareOpts {
  includeAudio: boolean;
  includeWebcam: boolean;
  webcamDeviceId: string;
}

// ---- Webhooks ----

export type { WebhookInfo, WebhookCreatedResult } from "@wavvon/ui";

// ---- Event subscriptions + outgoing webhooks ----
//
// Shared, since the manager moved into packages/ui for desktop parity.

export type {
  EventSubscription,
  OutgoingWebhookSummary,
  OutgoingWebhookCreatedResult,
  OutgoingWebhookDelivery,
} from "@wavvon/ui";

// ---- Forum ----

export type {
  ForumTagDef,
  PostSummary,
  ReplyView,
  PostDetail,
  PostListResponse,
} from "@wavvon/ui";

// ---- Server Tags / Badges ----

export type { HubSelfTagSettings } from "@wavvon/ui";

// ---- Hub Certifications ----

export type { CertIssuance, CertAdmissionSettings } from "@wavvon/ui";

// ---- Identity Recovery ----

export type { RecoveryAdminRequest } from "@wavvon/ui";

// ---- Link Preview ----

export type { LinkPreview } from "@wavvon/ui";

// ---- Mini-app events ----

export type { AppLaunchEvent } from "@wavvon/ui";

// ---- Moderation (ME1 / ME2 / ME3) ----

export type { Report } from "@wavvon/ui";

export type { BanlistSource } from "@wavvon/ui";

export type { FederatedBanEntry } from "@wavvon/ui";

export type { BanlistOverride } from "@wavvon/ui";
