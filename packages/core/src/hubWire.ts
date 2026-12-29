// What a hub sends and takes, as the SDK types it: generated from the hub's API
// spec, so a shape is corrected there and not here. The names are the clients'
// own; `ui` and both apps re-export them. Declared in full below is only what
// the client builds itself, or what the spec does not name yet.
import type { components, KnownEvent } from "@wavvon/sdk";

type S = components["schemas"];
/** One frame of the hub's WebSocket. */
export type WsEventOf<T extends KnownEvent["type"]> = Extract<KnownEvent, { type: T }>;
export type ChannelKind = "text" | "voice" | "forum" | "banner" | "spawner";

export type RoleInfo = S["Role"];
export type RoleCategory = S["RoleCategory"];
export type FavoriteHub = S["FavoriteHub"];
export type Attachment = S["Attachment"];
export type AttachmentRef = S["AttachmentRef"];

// Own presence state. "invisible" = connected but shown offline to others.
export type PresenceStatus = "online" | "away" | "dnd" | "invisible";

export type Reaction = S["Reaction"];
export type MemberAdminInfo = S["MemberAdminInfo"];
export type BanInfo = S["Ban"];
export type VoiceMuteInfo = S["VoiceMute"];
export type MuteInfo = S["Mute"];
export type PendingUser = S["PendingUser"];
/** `member_names` is absent on a hub older than Wavvon-server#736. */
export type Conversation = S["Conversation"] & { member_names?: Record<string, string> };

/** A recovery guardian invitation or its answer, riding an encrypted DM
 *  (wire-format.md, "DM plaintext"). Nothing in it is trusted as received. */
export type DmGuardian =
  | { type: "invitation"; identity_id: string }
  | { type: "acceptance"; acceptance: { identity_id: string; friend_id: string } }
  | { type: "decline"; identity_id: string };

/** A poll or a vote riding an encrypted DM (wire-format.md, "DM plaintext").
 *  The hub cannot read it: the tally is the reader's (dmItems.ts). */
export type DmPoll =
  | { type: "poll"; id: string; question: string; options: { id: string; text: string }[]; max_choices: number; ends_at?: number }
  | { type: "vote"; poll_id: string; option_ids: string[] };

/** An event or an answer to one, riding an encrypted DM like a poll. */
export type DmEvent =
  | { type: "event"; id: string; title: string; starts_at: number; description?: string; ends_at?: number; location?: string }
  | { type: "rsvp"; event_id: string; status: "going" | "maybe" | "not_going" };

/** A sticker sealed into a DM with its bytes and origin (wire-format.md,
 *  "DM plaintext"); the SDK checks the hash before it gets here. */
export interface DmSticker {
  name: string;
  mime: string;
  data_b64: string;
  sha256: string;
  origin_hub_url: string;
  origin_hub_name: string;
}

export interface DmMessage {
  id?: string;
  /** The id, as the live event names it. */
  message_id?: string | null;
  sender: string;
  sender_name: string | null;
  content: string;
  timestamp: number;
  attachments?: Attachment[];
  is_encrypted?: boolean;
  /** True when at least one outbox row for this message has bounced
   *  (retries exhausted). Renders a delivery-failed mark next to the
   *  message. False/missing for received messages and not-yet-bounced sends. */
  delivery_failed?: boolean;
  guardian?: DmGuardian;
  poll?: DmPoll;
  event?: DmEvent;
  sticker?: DmSticker;
  /** Ids of our messages the sender's device could not open. */
  unopened?: string[];
  /** Encrypted for this device, and it could not open it. */
  open_failed?: boolean;
}

export interface DmMessageFull {
  id: string;
  conversation_id: string;
  sender: string;
  sender_name: string | null;
  content: string;
  created_at: number;
  attachments?: Attachment[];
  is_encrypted?: boolean;
  delivery_failed?: boolean;
  guardian?: DmGuardian;
  poll?: DmPoll;
  event?: DmEvent;
  sticker?: DmSticker;
  /** Ids of our messages the sender's device could not open. */
  unopened?: string[];
  /** Encrypted for this device, and it could not open it. */
  open_failed?: boolean;
}

export type AllianceInfo = S["AllianceInfo"];
export type AllianceMemberInfo = S["AllianceMember"];
export type AllianceDetail = S["AllianceDetail"];
export type AllianceInvite = S["AllianceInvite"];
export type WsScreenShareStarted = WsEventOf<"screen_share_started">;
export type WsScreenShareStopped = WsEventOf<"screen_share_stopped">;

export interface SyncResult {
  synced: boolean;
  error: string | null;
}

export type PendingAllianceInvite = S["PendingAllianceInvite"];
export type LobbyStatus = S["LobbyStatus"];
export type ChallengePrompt = S["ChallengePrompt"];
export type ChallengeResult = S["ChallengeResult"];
export type SurveyChoice = S["SurveyChoice"];
export type SurveyQuestion = S["SurveyQuestion"];
export type Survey = S["Survey"];
export type SurveyAnswer = S["SurveyAnswerInput"];
export type ApplicationStatus = S["ApplicationStatus"];
export type SurveySubmitResult = S["SurveySubmitResult"];
export type SurveyChoiceAdmin = S["SurveyChoiceAdmin"];
export type SurveyQuestionAdmin = S["SurveyQuestionAdmin"];
export type SurveyAdmin = S["SurveyAdmin"];
export type SurveyResponseAdmin = S["SurveyResponse"];
export type HubCertification = S["Certification"];

export interface BlockEntry {
  pubkey: string;
  since: number;
}

export type AppOpenEvent = WsEventOf<"app_open">;
export type AppCloseEvent = WsEventOf<"app_close">;


// --- Reconciled: the copies disagreed, these are what the hub serves --------

export type CertPayload = S["CertPayload"];
export type MeInfo = S["MeInfo"];
export type InviteInfo = S["Invite"];

export type AllianceSharedChannel = Omit<S["AllianceSharedChannel"], "channel_type"> & { channel_type: ChannelKind };

// --- Badges: both copies were wrong ----------------------------------------

export type BadgePayload = S["BadgePayload"];
export type HubBadge = S["HeldBadge"];
export type PendingBadgeOffer = S["PendingBadge"];

