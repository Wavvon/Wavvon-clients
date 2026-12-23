import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Message, AllianceSharedChannel, AlliancePerson, Poll, HubEvent, RsvpStatus } from "../../types";
import type { AllianceScrollback } from "../../hooks/useAlliances";
import type { PendingFilesState } from "../../hooks/usePendingFiles";
import { formatPubkey, colorForKey, formatFullTimestamp, formatRelative } from "@wavvon/core";
import { Avatar } from "../Avatar";
import { MessageContent } from "../MessageContent";
import { MessageAttachments } from "../Attachments";
import { MessageReactions } from "./MessageReactions";
import { MessageEmbeds } from "./MessageEmbeds";
import { AlliancePeoplePanel, type AlliancePeopleActions } from "./AlliancePeoplePanel";
import { allianceChannelIcon } from "../layout/channelSidebarLayout";
import { StickerMessage } from "../stickers/StickerMessage";
import type { StickerActions } from "../stickers/stickerActions";
import { chatStickerActions, type StickerToSend } from "../stickers/chatStickerActions";
import { ReplyIcon } from "../Icons";
import { ChannelComposer } from "./ChannelComposer";
import { markdownToPlain } from "../../utils/plainText";
import { PollCard } from "../polls/PollCard";
import { pollCardQuestion } from "../../utils/pollCard";
import { PollComposer } from "../polls/PollComposer";
import { EventsPanel } from "../events/EventsPanel";
import type { CreateEventPayload } from "../events/EventComposer";
import { FocusTrap } from "../FocusTrap";
import { useCloseOnEscape } from "../../hooks/useCloseOnEscape";

/** Polls and events in an alliance channel, as in any other chat
 *  (Wavvon-clients#843). Each half is absent where the caller's hub lacks its
 *  capability (`alliance.polls`, `alliance.events`): no control then. */
export interface AllianceChatActions {
  polls?: {
    list: (allianceId: string, channelId: string) => Promise<Poll[]>;
    create: (allianceId: string, channelId: string, question: string, options: string[]) => Promise<Poll>;
    vote: (allianceId: string, channelId: string, pollId: string, optionId: string) => Promise<Poll>;
  };
  events?: {
    list: (allianceId: string, channelId: string, params: { upcoming?: boolean; limit?: number }) => Promise<HubEvent[]>;
    create: (allianceId: string, channelId: string, payload: CreateEventPayload) => Promise<HubEvent>;
    rsvp: (allianceId: string, channelId: string, eventId: string, status: RsvpStatus, slotId?: string) => Promise<void>;
  };
}


/** The hub whose sticker bytes a message names. An allied channel is always
 *  another hub's, and a relaying hub that knows sends an absolute URL; an older
 *  one passes the owner's path on as is, and that path names no hub this view
 *  knows, so there is none to ask. */
export function stickerHub(url: string): string | undefined {
  const at = url.lastIndexOf("/stickers/");
  return /^https?:\/\//.test(url) && at > 0 ? url.slice(0, at) : undefined;
}

interface SelectedAllianceChannel {
  alliance_id: string;
  alliance_name: string;
  channel: AllianceSharedChannel;
}

interface Props {
  selectedAllianceChannel: SelectedAllianceChannel;
  hubUrl?: string;
  allianceMessages: Message[];
  /** The owning hub does not let this hub's visitors read the channel. The
   *  composer stays: sending is a separate permission. */
  readRefused?: boolean;
  inputText: string;
  knownDisplayNames: Set<string>;
  myDisplayName: string | null;
  onInputTextChange: (v: string) => void;
  onSendAllianceMessage: () => void;
  /** Files waiting to go with the next message; absent where the hubs cannot
   *  carry them (`alliance.attachments`). */
  files?: PendingFilesState;
  /** A recorded voice message, a message of its own. */
  onSendVoice?: (file: File) => Promise<void>;
  onVoiceError?: (msg: string) => void;
  /** The active hub's stickers, and sending one here; absent where the hubs
   *  cannot carry them (`alliance.stickers`). */
  stickers?: StickerActions;
  onSendSticker?: (sticker: StickerToSend) => Promise<void>;
  onOpenImage: (src: string, alt: string) => void;
  /** The live connection readout. Here as well as in ChannelHeader because a
   *  control with one fixed home has to be in every view that can be the
   *  active one — and an alliance channel is where a *voice* room on someone
   *  else's hub lives, so the inbound-loss row is the only thing in the app
   *  that says whether that room's audio is arriving at all. */
  connectionStatus?: React.ReactNode;
  scrollback: AllianceScrollback;
  /** Absent when the hub lacks `alliance.people`: no People control then. */
  people?: {
    actions: AlliancePeopleActions;
    ownHubId: string | null;
    onMessage: (person: AlliancePerson, hubUrl: string) => void;
  };
  chat?: AllianceChatActions;
  myPubkey?: string | null;
}

export function AllianceView({
  selectedAllianceChannel,
  hubUrl,
  allianceMessages,
  readRefused,
  inputText,
  knownDisplayNames,
  myDisplayName,
  onInputTextChange,
  onSendAllianceMessage,
  files,
  onSendVoice,
  onVoiceError,
  stickers,
  onSendSticker,
  onOpenImage,
  connectionStatus,
  people,
  scrollback,
  chat,
  myPubkey = null,
}: Props) {
  const { t } = useTranslation();
  const [showPeople, setShowPeople] = useState(false);
  useEffect(() => { setShowPeople(false); }, [selectedAllianceChannel.alliance_id]);
  const inputRef = useRef<HTMLInputElement>(null);
  const allianceId = selectedAllianceChannel.alliance_id;
  const channelId = selectedAllianceChannel.channel.channel_id;
  const unreachable = !!selectedAllianceChannel.channel.unreachable;
  // A sticker seen here can be saved; it is in no pack of this hub.
  const readStickers = stickers ? { ...stickers, canManagePacks: false } : undefined;
  const [polls, setPolls] = useState<Poll[]>([]);
  const [showPollComposer, setShowPollComposer] = useState(false);
  const [showEvents, setShowEvents] = useState(false);
  useCloseOnEscape(() => setShowEvents(false), showEvents);
  const pollActions = chat?.polls;
  // A new poll's card arrives as a message; its totals come from the list.
  const pollCards = allianceMessages.filter((m) => pollCardQuestion(m.content) !== null).length;
  useEffect(() => {
    setPolls([]);
    if (!pollActions) return;
    let live = true;
    pollActions.list(allianceId, channelId).then((p) => { if (live) setPolls(p); }).catch(() => {});
    return () => { live = false; };
  }, [pollActions, allianceId, channelId, pollCards]);


  return (
    <>
      <div className="channel-header">
        <div className="channel-header-info">
          <h3>{allianceChannelIcon(selectedAllianceChannel.channel)} {selectedAllianceChannel.channel.channel_name}</h3>
          <p className="channel-description">
            🤝 {t("alliance.view.hosted_on", { alliance: selectedAllianceChannel.alliance_name, hub: selectedAllianceChannel.channel.hub_name })}
          </p>
        </div>
        {chat?.events && (
          <button className="btn-small btn-secondary" onClick={() => setShowEvents(true)}>
            {t("events.panel.title")}
          </button>
        )}
        {people && (
          <button
            className="btn-small btn-secondary"
            aria-pressed={showPeople}
            onClick={() => setShowPeople((v) => !v)}
          >
            {t("alliance.people.tab")}
          </button>
        )}
        {connectionStatus}
      </div>
      {people && showPeople ? (
        <AlliancePeoplePanel
          allianceId={selectedAllianceChannel.alliance_id}
          ownHubId={people.ownHubId}
          actions={people.actions}
          onMessage={people.onMessage}
        />
      ) : (<>
      <div className="messages" ref={scrollback.ref} onScroll={scrollback.onScroll}>
        {allianceMessages.map((m) => {
          const senderLabel = m.sender_name || formatPubkey(m.sender);
          return (
            // The channel row's anatomy: avatar column, then who/when above
            // the body. A flat row in .message's grid put the text in the
            // 54px avatar column, one word per line.
            <div key={m.id} className="message">
              {m.reply_to && (
                <div className="message-reply-preview">
                  <span className="reply-arrow" aria-hidden="true"><ReplyIcon size={12} /></span>
                  <span className="reply-author">{m.reply_to.sender_name || formatPubkey(m.reply_to.sender)}</span>
                  <span className="reply-snippet">{markdownToPlain(m.reply_to.content_preview)}</span>
                </div>
              )}
              <span className="message-avatar">
                <Avatar src={null} name={senderLabel} pubkey={m.sender} size={40} />
              </span>
              <span className="message-meta">
                <span className="message-sender">{senderLabel}</span>
                <span className="message-time" title={formatFullTimestamp(m.created_at)}>
                  {formatRelative(m.created_at)}
                </span>
              </span>
              <span className="message-main">
                {m.content && (
                  <span className="message-content">
                    <MessageContent content={m.content} knownNames={knownDisplayNames} myName={myDisplayName} />
                  </span>
                )}
                {pollActions && (() => {
                  const poll = pollCardQuestion(m.content) !== null
                    ? polls.find((p) => p.question === pollCardQuestion(m.content))
                    : undefined;
                  // Deleting is the owning hub's moderators' to do there.
                  return poll ? (
                    <PollCard
                      poll={poll}
                      isAdmin={false}
                      onVote={(pollId, optionId) => pollActions.vote(allianceId, channelId, pollId, optionId)}
                      onUpdate={(p) => setPolls((prev) => prev.map((x) => x.id === p.id ? p : x))}
                      onDeletePoll={() => Promise.resolve()}
                      onDelete={() => {}}
                    />
                  ) : null;
                })()}
                {m.sticker && <AllianceSticker sticker={m.sticker} hubUrl={hubUrl} actions={readStickers} onError={onVoiceError} />}
                {m.attachments && m.attachments.length > 0 && (
                  <MessageAttachments items={m.attachments} hubUrl={hubUrl} onImageClick={onOpenImage} />
                )}
                {m.reactions && m.reactions.length > 0 && <MessageReactions reactions={m.reactions} />}
                {m.embeds && m.embeds.length > 0 && <MessageEmbeds embeds={m.embeds} />}
              </span>
            </div>
          );
        })}
        {selectedAllianceChannel.channel.unreachable && (
          <p className="muted alliance-unreachable-note" role="alert">
            {t("alliance.view.owner_unreachable", { hub: selectedAllianceChannel.channel.hub_name })}
          </p>
        )}
        {allianceMessages.length === 0 && !selectedAllianceChannel.channel.unreachable && (
          <p className="muted" style={{ padding: "1rem" }}>
            {readRefused ? t("alliance.view.read_not_granted") : t("alliance.view.empty")}
          </p>
        )}
      </div>
      {/* The same composer as a channel's (Wavvon-clients#843). */}
      <ChannelComposer
        channelName={selectedAllianceChannel.channel.channel_name}
        placeholder={selectedAllianceChannel.channel.unreachable
          ? t("alliance.channel.unreachable", { hub: selectedAllianceChannel.channel.hub_name })
          : t("alliance.view.placeholder", { hub: selectedAllianceChannel.channel.hub_name, channel: selectedAllianceChannel.channel.channel_name })}
        sendDisabled={selectedAllianceChannel.channel.unreachable}
        activeHubUrl={undefined}
        inputText={inputText}
        replyTarget={null}
        users={[]}
        messageInputRef={inputRef}
        onInputTextChange={onInputTextChange}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); onSendAllianceMessage(); }
        }}
        onSend={onSendAllianceMessage}
        onPingTyping={() => {}}
        onSetReplyTarget={() => {}}
        // With the owner not answering, every control shows disabled with
        // that reason, not the older-hub one (Wavvon-clients#1095).
        onShowPollComposer={pollActions && !unreachable ? () => setShowPollComposer(true) : undefined}
        // A file a failed send put back stays listed (Wavvon-clients#1106).
        files={files}
        attachDisabled={unreachable}
        onSendVoice={unreachable ? undefined : onSendVoice}
        onVoiceError={onVoiceError}
        stickers={stickers && onSendSticker && onVoiceError && !unreachable ? { channelId, actions: chatStickerActions(stickers, onSendSticker), onError: onVoiceError } : undefined}
        unsupportedReason={unreachable
          ? t("alliance.channel.unreachable", { hub: selectedAllianceChannel.channel.hub_name })
          : t("errors.hub_too_old")}
      />
      </>)}
      {showPollComposer && pollActions && (
        <PollComposer
          channelId={channelId}
          onCreatePoll={(_, question, options) => pollActions.create(allianceId, channelId, question, options)}
          onCreated={(poll) => {
            setPolls((prev) => [...prev, poll]);
            setShowPollComposer(false);
          }}
          onClose={() => setShowPollComposer(false)}
        />
      )}
      {showEvents && chat?.events && (
        <div
          className="modal-overlay"
          onClick={() => setShowEvents(false)}
          role="dialog"
          aria-modal="true"
          aria-label={t("events.panel.title")}
        >
          <FocusTrap>
            <div className="modal" style={{ maxWidth: 640, width: "100%", padding: 0 }} onClick={(e) => e.stopPropagation()}>
              <EventsPanel
                key={`${allianceId}:${channelId}`}
                channelId={channelId}
                myPubkey={myPubkey}
                isAdmin={false}
                canCreate
                channels={[]}
                getEvents={(params) => chat.events!.list(allianceId, channelId, { upcoming: params?.upcoming, limit: params?.limit })}
                deleteEvent={() => Promise.resolve()}
                rsvpEvent={(eventId, status, slotId) => chat.events!.rsvp(allianceId, channelId, eventId, status, slotId)}
                createEvent={(payload) => chat.events!.create(allianceId, channelId, payload)}
                onClose={() => setShowEvents(false)}
              />
            </div>
          </FocusTrap>
        </div>
      )}
    </>
  );
}

/** A sticker in a shared channel: read through this hub (a relative
 *  `/alliances/...` url) or, from an older hub, at its origin. */
function AllianceSticker({ sticker, hubUrl, actions, onError }: { sticker: NonNullable<Message["sticker"]>; hubUrl?: string; actions?: StickerActions; onError?: (msg: string) => void }) {
  const { t } = useTranslation();
  if (sticker.url.startsWith("/alliances/") && hubUrl) {
    return <StickerMessage sticker={sticker} hubUrl={hubUrl} src={hubUrl.replace(/\/$/, "") + sticker.url} actions={actions} onError={onError ?? (() => undefined)} />;
  }
  const origin = stickerHub(sticker.url);
  if (!origin) return <span className="muted">{t("stickers.unavailable_now")}</span>;
  return <StickerMessage sticker={sticker} hubUrl={origin} actions={actions} onError={onError ?? (() => undefined)} />;
}
