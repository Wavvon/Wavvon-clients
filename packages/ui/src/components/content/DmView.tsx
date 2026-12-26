import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DmMessage, Attachment, User, Conversation, DmPoll, DmEvent, DmSticker, Poll, RsvpStatus } from "../../types";
import type { StickerActions } from "../stickers/stickerActions";
import { StickerMessage } from "../stickers/StickerMessage";
import { chatStickerActions, dmStickerOf, stickerOfDm } from "../stickers/chatStickerActions";
import type { DmNotice, DmSecurityState } from "../../identityTypes";
import { formatPubkey, meAction, colorForKey, formatFullTimestamp, formatRelative } from "@wavvon/core";
import { MessageAttachments, PendingAttachments } from "../Attachments";
import { MessageContent } from "../MessageContent";
import { TypingIndicator } from "../TypingIndicator";
import { dmPeerLabel } from "../../utils/dmPeerLabel";
import { LockIcon } from "../Icons";
import { ChannelComposer } from "./ChannelComposer";
import { Avatar } from "../Avatar";
import { GuardianInviteCard } from "../identity/GuardianInviteCard";
import { answerTo, type GuardianAnswer } from "../../identityTypes";
import { PollCard } from "../polls/PollCard";
import { PollComposer } from "../polls/PollComposer";
import { EventCard } from "../events/EventCard";
import { EventComposer } from "../events/EventComposer";
import { dmMessageKey, tallyDmItems } from "../../utils/dmItems";

/** What a DM carries besides text: a poll, a vote, an event or an answer
 *  (wire-format.md, "DM plaintext"), with `content` the sentence an app that
 *  cannot show it reads. Sent encrypted or not at all. */
export interface DmItemMessage {
  content: string;
  poll?: DmPoll;
  event?: DmEvent;
  sticker?: DmSticker;
  /** Ids of messages this device could not open. */
  unopened?: string[];
}

const RSVP_LABEL = {
  going: "events.rsvp.going",
  maybe: "events.rsvp.maybe",
  not_going: "events.rsvp.not_going",
} as const;

interface TypingEntry { name: string; ts: number }

interface Props {
  selectedConversation: Conversation;
  dmMessages: Record<string, DmMessage[]>;
  publicKey: string | null;
  blockedUsers: Set<string>;
  users: User[];
  /** Names learned where a conversation was started, for peers who are not
   *  members of this hub (see dmPeerLabel). */
  peerNames?: Record<string, string>;
  knownDisplayNames: Set<string>;
  myDisplayName: string | null;
  pendingAttachments: Attachment[];
  inputText: string;
  dmTypingByKey: Record<string, TypingEntry>;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
  onSetPendingAttachments: (items: Attachment[]) => void;
  onAttachFiles: (files: FileList | null) => void;
  onInputTextChange: (v: string) => void;
  onPingDmTyping: () => void;
  onSendDm: () => void;
  /** A message is on its way; the box keeps it until it has gone. */
  sending?: boolean;
  /** A recorded voice message, sealed into a message of its own like any attachment. */
  onSendVoice?: (file: File) => Promise<void>;
  onVoiceError?: (msg: string) => void;
  onOpenImage: (src: string, alt: string) => void;
  /** What the conversation shows about devices: an identity conflict blocks
   *  it whole until accepted; a device whose key changed is left out until
   *  accepted; notices are lines in the conversation. */
  security?: DmSecurityState | null;
  onAcceptIdentity?: (identityId: string) => void;
  onAcceptDevice?: (identityId: string, deviceId: string) => void;
  /** How this identity answered each friend who asked it to be a recovery guardian. */
  guardianAnswers?: Record<string, GuardianAnswer[]>;
  /** Answers the invitation of `inviterId`; without it an invitation reads as its text only. */
  onGuardianAnswer?: (inviterId: string, accept: boolean, invitedAt: number) => Promise<void>;
  /** Sends a poll, vote, event or answer into the conversation; without it a
   *  DM offers neither and shows them as their text. */
  onSendItem?: (conversationId: string, item: DmItemMessage) => Promise<void>;
  /** The active hub's stickers: the picker, and saving one seen here. A
   *  sticker sent here is sealed into the message with its bytes. */
  stickers?: StickerActions;
  onStickerError?: (msg: string) => void;
}

const NOTICE_KEY = {
  own: {
    device_added: "dm.notice.own.device_added",
    device_detached: "dm.notice.own.device_detached",
    device_removed: "dm.notice.own.device_removed",
    key_changed: "dm.notice.own.key_changed",
    recovered: "dm.notice.own.recovered",
  },
  peer: {
    device_added: "dm.notice.peer.device_added",
    device_detached: "dm.notice.peer.device_detached",
    device_removed: "dm.notice.peer.device_removed",
    key_changed: "dm.notice.peer.key_changed",
    recovered: "dm.notice.peer.recovered",
  },
} as const;

function noticeText(t: (k: string, o?: Record<string, unknown>) => string, n: DmNotice, name: string): string {
  const keys = NOTICE_KEY[n.own ? "own" : "peer"];
  switch (n.kind) {
    case "device_added":
      return t(keys.device_added, { name, device: n.label ?? "" });
    case "device_removed":
      return n.reason === "detached"
        ? t(keys.device_detached, { name, device: n.label ?? "", days: n.idleDays ?? 0 })
        : t(keys.device_removed, { name, device: n.label ?? "" });
    case "key_changed":
      return t(keys.key_changed, { name, device: n.label ?? "" });
    case "recovered":
      return t(keys.recovered, { name, hub: n.vouchedByName ?? (n.vouchedBy ? formatPubkey(n.vouchedBy) : "") });
  }
}

export function DmView({
  selectedConversation,
  dmMessages,
  publicKey,
  blockedUsers,
  users,
  peerNames,
  knownDisplayNames,
  myDisplayName,
  pendingAttachments,
  inputText,
  dmTypingByKey,
  messagesEndRef,
  onSetPendingAttachments,
  onAttachFiles,
  onInputTextChange,
  onPingDmTyping,
  onSendDm,
  sending = false,
  onSendVoice,
  onVoiceError,
  onOpenImage,
  security,
  onAcceptIdentity,
  onAcceptDevice,
  guardianAnswers,
  onGuardianAnswer,
  onSendItem,
  stickers,
  onStickerError,
}: Props) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const isComposing = useRef(false);
  const [showPollComposer, setShowPollComposer] = useState(false);
  const [showEventComposer, setShowEventComposer] = useState(false);
  const conversationId = selectedConversation.id;
  const messages = useMemo(() => dmMessages[conversationId] ?? [], [dmMessages, conversationId]);
  // The newest message shows on opening and as one arrives, unless the reader
  // scrolled up; one of ours always does.
  const atEnd = useRef(true);
  const newest = messages[messages.length - 1];
  const newestKey = newest && dmMessageKey(newest);
  const newestIsOurs = newest?.sender === publicKey;
  useEffect(() => { atEnd.current = true; }, [conversationId]);
  useEffect(() => {
    if (atEnd.current || newestIsOurs) messagesEndRef.current?.scrollIntoView({ block: "end" });
  }, [conversationId, newestKey, newestIsOurs, messagesEndRef]);
  const items = useMemo(
    () => (onSendItem ? tallyDmItems(messages, publicKey, conversationId) : null),
    [onSendItem, messages, publicKey, conversationId],
  );

  const send = (item: DmItemMessage) => onSendItem!(conversationId, item);
  const dmStickers = stickers && onSendItem
    ? chatStickerActions(stickers, async (s) => {
        const sticker = await dmStickerOf(s, stickers.hubUrl, stickers.joinedHubUrls);
        await send({ content: t("dm.items.sticker_content", { name: s.name }), sticker });
      })
    : undefined;
  // A sticker seen in a DM can be saved; it is in no pack of this hub.
  const readStickers = stickers ? { ...stickers, canManagePacks: false } : undefined;

  async function vote(poll: Poll, optionId: string): Promise<Poll> {
    await send({
      content: t("dm.items.vote_content", { question: poll.question, options: poll.options.find((o) => o.id === optionId)?.text ?? "" }),
      poll: { type: "vote", poll_id: poll.id, option_ids: [optionId] },
    });
    const was = poll.options.some((o) => o.voted);
    return {
      ...poll,
      total_votes: poll.total_votes + (was ? 0 : 1),
      options: poll.options.map((o) => ({
        ...o,
        voted: o.id === optionId,
        vote_count: o.vote_count + (o.id === optionId ? 1 : 0) - (o.voted && o.id !== optionId ? 1 : 0),
      })),
    };
  }

  async function answer(title: string, eventId: string, status: RsvpStatus) {
    await send({
      content: t("dm.items.rsvp_content", { title, status: t(RSVP_LABEL[status]) }),
      event: { type: "rsvp", event_id: eventId, status },
    });
  }


  return (
    <>
      <div className="channel-header">
        <h3 className="dm-view-title">
          @{" "}
          {selectedConversation.members
            .filter((m) => m !== publicKey)
            .map((k) => dmPeerLabel(k, users, peerNames))
            .join(", ")}
        </h3>
        {onSendItem && (
          <button className="btn-small btn-secondary" disabled={!!security?.conflict} onClick={() => setShowEventComposer(true)}>
            {t("events.panel.create")}
          </button>
        )}
      </div>
      {security?.conflict && security.peer && (
        <div className="dm-group-banner error-text" role="alert">
          <p>{t("dm.identity_conflict.body", { name: dmPeerLabel(security.peer, users, peerNames) })}</p>
          {onAcceptIdentity && (
            <button className="btn-danger btn-small" onClick={() => onAcceptIdentity(security.peer!)}>{t("dm.identity_conflict.accept")}</button>
          )}
        </div>
      )}
      {security?.blockedDevices.map((d) => (
        <div key={`${d.identityId}:${d.deviceId}`} className="dm-group-banner error-text" role="alert">
          <p>
            {d.own
              ? t("dm.key_changed.own_body", { device: d.label })
              : t("dm.key_changed.device_body", { name: dmPeerLabel(d.identityId, users, peerNames), device: d.label })}
          </p>
          {onAcceptDevice && (
            <button className="btn-danger btn-small" onClick={() => onAcceptDevice(d.identityId, d.deviceId)}>{t("dm.key_changed.accept")}</button>
          )}
        </div>
      ))}
      {!!security?.notices.length && (
        <ul className="dm-notices" aria-label={t("dm.notice.aria")}>
          {security.notices.map((n) => (
            <li key={n.id} className="dm-notice muted">
              {noticeText(t, n, n.own ? (myDisplayName ?? "") : dmPeerLabel(security.peer ?? "", users, peerNames))}
              <span className="message-time" title={formatFullTimestamp(n.at)}>
                {formatRelative(n.at)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div
        className="messages"
        onScroll={(e) => {
          const { scrollHeight, scrollTop, clientHeight } = e.currentTarget;
          atEnd.current = scrollHeight - scrollTop - clientHeight < 60;
        }}
      >
        {messages
          .filter((m) => !blockedUsers.has(m.sender) && !items?.hidden.has(dmMessageKey(m)))
          .map((m) => {
            const poll = items?.pollOf.get(dmMessageKey(m));
            const event = items?.eventOf.get(dmMessageKey(m));
            const senderLabel =
              users.find((u) => u.public_key === m.sender)?.display_name ||
              peerNames?.[m.sender] ||
              m.sender_name ||
              formatPubkey(m.sender);
            const failed = m.sender !== publicKey ? null
              : m.delivery_failed ? { label: t("dm.delivery_failed"), why: t("dm.undelivered") }
              : m.id && items?.unopened.has(m.id) ? { label: t("dm.not_opened"), why: t("dm.not_opened_hint") }
              : null;
            const failedBadge = failed && <span className="dm-delivery-failed" title={failed.why}>{failed.label}</span>;
            const lockIcon = m.is_encrypted
              ? <span className="dm-lock-icon" title={t("dm.encrypted")}><LockIcon size={12} /></span>
              : null;
            const actionText = meAction(m.content);
            if (actionText !== null) {
              return (
                <div key={m.id ?? `${m.timestamp}-${m.sender}`} className="message message-me">
                  <span className="action-asterisk">*</span>
                  <span className="message-sender">
                    {senderLabel}
                  </span>
                  <span className="action-text">
                    <MessageContent content={actionText} knownNames={knownDisplayNames} myName={myDisplayName} />
                  </span>
                  <span className="message-time" title={formatFullTimestamp(m.timestamp)}>
                    {formatRelative(m.timestamp)}
                  </span>
                  {lockIcon}
                  {failedBadge}
                </div>
              );
            }
            return (
              // The channel row's anatomy: a flat row in .message's grid put
              // the text in the 54px avatar column, one word per line.
              <div key={m.id ?? `${m.timestamp}-${m.sender}`} className="message">
                <span className="message-avatar">
                  <Avatar
                    src={users.find((u) => u.public_key === m.sender)?.avatar}
                    name={senderLabel}
                    pubkey={m.sender}
                    size={40}
                    self={m.sender === publicKey}
                  />
                </span>
                <span className="message-meta">
                  <span className="message-sender">{senderLabel}</span>
                  <span className="message-time" title={formatFullTimestamp(m.timestamp)}>
                    {formatRelative(m.timestamp)}
                  </span>
                  {lockIcon}
                </span>
                <span className="message-main">
                  {m.sticker ? (
                    <DmStickerItem sticker={m.sticker} hubUrl={stickers?.hubUrl ?? ""} actions={readStickers} onError={onStickerError ?? (() => {})} />
                  ) : (
                    <span className="message-content">
                      <MessageContent content={m.content} knownNames={knownDisplayNames} myName={myDisplayName} />
                    </span>
                  )}
                  {m.attachments && m.attachments.length > 0 && (
                    <MessageAttachments items={m.attachments} onImageClick={onOpenImage} />
                  )}
                  {/* An invitation counts only from the identity it names: anyone
                      else's would ask us to guard a third person. */}
                  {onGuardianAnswer && m.is_encrypted && m.guardian?.type === "invitation" && m.sender !== publicKey && m.guardian.identity_id === m.sender && (
                    <GuardianInviteCard
                      name={senderLabel}
                      answered={answerTo(guardianAnswers?.[m.sender], m.timestamp)}
                      onAnswer={(accept) => onGuardianAnswer(m.sender, accept, m.timestamp)}
                    />
                  )}
                  {poll && (
                    <PollCard
                      poll={poll}
                      canDelete={false}
                      onVote={(_, optionId) => vote(poll, optionId)}
                      onUpdate={() => {}}
                      onDeletePoll={() => Promise.resolve()}
                      onDelete={() => {}}
                    />
                  )}
                  {event && (
                    <EventCard
                      event={event}
                      myPubkey={publicKey}
                      canManage={false}
                      onRsvp={(eventId, status) => answer(event.title, eventId, status)}
                      onUpdate={() => {}}
                      onDelete={() => {}}
                    />
                  )}
                  {failedBadge}
                </span>
              </div>
            );
          })}
        <div ref={messagesEndRef} />
      </div>
      <TypingIndicator typers={Object.values(dmTypingByKey)} />
      {pendingAttachments.length > 0 && (
        <PendingAttachments
          items={pendingAttachments}
          onRemove={(i) => onSetPendingAttachments(pendingAttachments.filter((_, idx) => idx !== i))}
        />
      )}
      {sending && <p className="dm-sending muted" role="status">{t("dm.sending")}</p>}
      {/* The same composer as a channel's (Wavvon-clients#843), with what a
          DM can carry: attachments and voice messages sealed into the
          message, emoji. */}
      <ChannelComposer
        channelName=""
        placeholder={t("composer.dm_placeholder")}
        activeHubUrl={undefined}
        inputText={inputText}
        replyTarget={null}
        attach={{ add: onAttachFiles, count: pendingAttachments.length }}
        users={users}
        isComposing={isComposing}
        messageInputRef={inputRef}
        onInputTextChange={onInputTextChange}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (!security?.conflict) onSendDm(); }
        }}
        onSend={() => { if (!security?.conflict) onSendDm(); }}
        onPingTyping={onPingDmTyping}
        onSetReplyTarget={() => {}}
        sendDisabled={sending || !!security?.conflict}
        onShowPollComposer={onSendItem && !security?.conflict ? () => setShowPollComposer(true) : undefined}
        onSendVoice={onSendVoice}
        onVoiceError={onVoiceError}
        stickers={dmStickers && !security?.conflict && onStickerError ? { channelId: conversationId, actions: dmStickers, onError: onStickerError } : undefined}
      />
      {showPollComposer && onSendItem && (
        <PollComposer
          channelId={conversationId}
          onCreatePoll={async (_, question, options) => {
            const poll: DmPoll = {
              type: "poll",
              id: crypto.randomUUID(),
              question,
              options: options.map((text, i) => ({ id: String(i), text })),
              max_choices: 1,
            };
            await send({ content: t("dm.items.poll_content", { question }), poll });
            return {
              id: poll.id,
              channel_id: conversationId,
              question,
              options: poll.options.map((o) => ({ ...o, vote_count: 0, voted: false })),
              total_votes: 0,
              created_by: publicKey ?? "",
              created_at: Math.floor(Date.now() / 1000),
              ends_at: null,
              is_deleted: false,
            };
          }}
          onCreated={() => setShowPollComposer(false)}
          onClose={() => setShowPollComposer(false)}
        />
      )}
      {showEventComposer && onSendItem && (
        <EventComposer
          channelId={conversationId}
          channels={[]}
          canHubWide={false}
          onSubmit={async (payload) => {
            const event: DmEvent = {
              type: "event",
              id: crypto.randomUUID(),
              title: payload.title,
              starts_at: payload.starts_at,
              ...(payload.description ? { description: payload.description } : {}),
              ...(payload.ends_at ? { ends_at: payload.ends_at } : {}),
              ...(payload.location ? { location: payload.location } : {}),
            };
            // Read by an app that shows only text, maybe in another time zone: name the zone.
            const when = new Date(payload.starts_at * 1000).toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short" });
            await send({ content: t("dm.items.event_content", { title: payload.title, when }), event });
            return {
              id: event.id, channel_id: conversationId, creator_pubkey: publicKey ?? "", title: payload.title,
              description: payload.description ?? "", starts_at: payload.starts_at, ends_at: payload.ends_at ?? null,
              location: payload.location ?? null, created_at: Math.floor(Date.now() / 1000), reminder_minutes: null,
              reminder_sent_at: null, hub_wide: false, propagate_to_children: false,
              rsvp_counts: { going: 0, maybe: 0, not_going: 0 }, slots: [],
            };
          }}
          onCreated={() => setShowEventComposer(false)}
          onClose={() => setShowEventComposer(false)}
        />
      )}
    </>
  );
}

function DmStickerItem({ sticker, hubUrl, actions, onError }: { sticker: DmSticker; hubUrl: string; actions?: StickerActions; onError: (msg: string) => void }) {
  const shown = stickerOfDm(sticker);
  return <StickerMessage sticker={shown} hubUrl={hubUrl} src={shown.url} actions={actions} onError={onError} />;
}
