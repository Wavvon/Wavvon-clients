import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Message, User, Hub, Poll, LinkPreview } from "../../types";
import {
  formatPubkey,
  meAction,
  mentionsName,
  dayKey,
  formatDayLabel,
  formatFullTimestamp,
  formatRelative,
  isBirthdayToday,
  parseGameLaunchCard,
} from "@wavvon/core";
import { MessageReactions } from "./MessageReactions";
import { ReactionPicker } from "./ReactionPicker";
import { useWritingOff } from "./WritingOff";
import { MessageEmbeds } from "./MessageEmbeds";
import { MessageComponents } from "./MessageComponents";
import { LinkPreviewInMessage } from "./LinkPreviewInMessage";
import { MessageContextMenu } from "./MessageContextMenu";
import { RemindAtModal } from "./RemindAtModal";
import { formatMuteEnd as formatRemindTime } from "../layout/MuteForItems";
import { Avatar } from "../Avatar";
import { FormerAvatar } from "../users/FormerAvatar";
import { FormerMemberPill, FormerMemberPillFor } from "../users/FormerMemberPill";
import { useFormerMember } from "../../hooks/useFormerMembers";
import { MessageAttachments } from "../Attachments";
import { StickerMessage } from "../stickers/StickerMessage";
import { CrestMark } from "../users/CrestMark";
import type { StickerActions } from "../stickers/stickerActions";
import { MessageContent } from "../MessageContent";
import { GameCard } from "../GameCard";
import { PollCard } from "../polls/PollCard";
import { nameColorStyle, safeRoleColor } from "../../utils/roleAppearance";
import { LinkIcon, PinIcon, FlagIcon, ReplyIcon, EditIcon, TrashIcon, CakeIcon } from "../Icons";
import type { MentionRole } from "../../utils/roleMentions";
import { cardText } from "../../utils/cardText";
import { pollOfCard } from "../../utils/pollCard";
import { markdownToPlain } from "../../utils/plainText";
import { alliedStickerSrc } from "../../utils/stickers";
import type { EmojisOf } from "../../hooks/useMessageEmojis";

/** Platform-calling operations a hoisted MessageRow needs — desktop wires
 * these to Tauri `invoke()`, web to its HTTP/WS `@platform` adapter.
 * `reportMessage` has no desktop-side hub route yet; `votePoll`/`deletePoll`
 * have no desktop-side channel-scoped poll listing yet (its `get_channel_polls`
 * command hits a route shape that doesn't match the hub's real one) so
 * inline poll-in-message rendering never has a matched poll to act on there.
 * Both stay optional; MessageRow hides the affected UI when unset. */
export interface MessageRowActions {
  pinMessage: (channelId: string, messageId: string) => Promise<void>;
  unpinMessage: (channelId: string, messageId: string) => Promise<void>;
  votePoll?: (pollId: string, optionId: string, channelId: string) => Promise<Poll>;
  deletePoll?: (pollId: string, channelId: string) => Promise<void>;
  sendAppJoin: (appId: string, channelId: string) => void;
  fetchLinkPreview: (hubUrl: string, url: string, token?: string | null) => Promise<LinkPreview>;
  muteUser: (pubkey: string) => Promise<void>;
  kickUser: (pubkey: string) => Promise<void>;
  /** For good, or for `seconds`. */
  banUser: (pubkey: string, seconds?: number) => Promise<void>;
  timeoutUser: (pubkey: string, seconds: number) => Promise<void>;
  reportMessage?: (messageId: string, reason: string, channelId: string) => Promise<void>;
  /** Move the reader's marker back to just before this message. Absent on a
   * hub without `channels.markunread`, which would mark the channel read. */
  markUnread?: (message: Message) => Promise<void>;
  /** The personal Saved list (personal axis, synced through the home hub). */
  isSaved?: (messageId: string) => boolean;
  toggleSaved?: (message: Message) => void;
  /** "Remind me": kept with the saved messages, due at an absolute time. */
  remind?: (message: Message, at: number) => void;
}

interface Props {
  message: Message;
  index: number;
  prevMessage: Message | undefined;
  publicKey: string | null;
  myDisplayName: string | null;
  users: User[];
  knownDisplayNames: Set<string>;
  /** Hub roles, for highlighting `@role` (`mentions.roles`). */
  mentionRoles?: MentionRole[];
  editingMessageId: string | null;
  editingDraft: string;
  focusedMessageIndex: number;
  expandedThreads: Set<string>;
  threadReplies: Record<string, Message[]>;
  hubs: Hub[];
  activeHubId: string | null;
  /** Whether the viewer holds a permission on this hub. */
  can: (permission: string) => boolean;
  pinnedMessageIds?: Set<string>;
  sessionHubUrl: string | null;
  sessionToken?: string | null;
  /** Viewer opt-out from the 🎂 badge next to a birthday author's name. */
  hideBirthdays?: boolean;
  /** Hub custom-emoji `:name:` shortcode resolution — desktop feature web
   * lacked, so a custom emoji inserted via the composer rendered as literal
   * text instead of an image. Omit to skip substitution. */
  emojisOf?: EmojisOf;
  /** Set when an allied hub owns the channel: it is who holds its stickers. */
  ownerAllianceId?: string;
  hubBaseUrl?: string;
  displayedMessages: Message[];
  messageRowRef: (el: HTMLLIElement | null) => void;
  actions: MessageRowActions;
  stickerActions?: StickerActions;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onSetReplyTarget: (message: Message | null) => void;
  onSaveEdit: () => void;
  onCancelEdit: () => void;
  onStartEdit: (message: Message) => void;
  /** Why the member's own messages cannot be edited now: shown disabled with it. */
  editDisabledReason?: string;
  onDeleteMessage: (messageId: string) => void;
  onSetEditingDraft: (v: string) => void;
  onScrollToMessage: (id: string) => void;
  onToast: (msg: string) => void;
  onError: (msg: string) => void;
  onToggleThread: (messageId: string) => void;
  onOpenImage: (src: string, alt: string) => void;
  /** `e` is unset when triggered from the message context menu's "View
   * profile" item, which has no originating click to anchor a positioned
   * popover to — desktop's rect-based profile card skips opening in that
   * path; web's modal-style card doesn't need the event at all. */
  onAuthorClick: (pubkey: string, e?: React.MouseEvent) => void;
  onAuthorContextMenu: (e: React.MouseEvent, pubkey: string, fallbackName: string | null) => void;
  onPinToggle?: (messageId: string, isPinned: boolean) => void;
  onMessageKeyDown: (e: React.KeyboardEvent<HTMLLIElement>, index: number, displayedMessages: Message[]) => void;
  onComponentInteract: (messageId: string, customId: string, values: string[]) => void;
  channelPolls?: Poll[];
  onPollUpdate: (poll: Poll) => void;
  onPollDelete: (pollId: string) => void;
}

export function MessageRow({
  message: m,
  index: i,
  prevMessage,
  publicKey,
  myDisplayName,
  users,
  knownDisplayNames,
  mentionRoles,
  editingMessageId,
  editingDraft,
  focusedMessageIndex,
  expandedThreads,
  threadReplies,
  hubs,
  activeHubId,
  can,
  pinnedMessageIds = new Set<string>(),
  sessionHubUrl,
  sessionToken,
  hideBirthdays,
  emojisOf,
  ownerAllianceId,
  hubBaseUrl,
  displayedMessages,
  messageRowRef,
  actions,
  stickerActions,
  onToggleReaction,
  onSetReplyTarget,
  onSaveEdit,
  onCancelEdit,
  onStartEdit,
  editDisabledReason,
  onDeleteMessage,
  onSetEditingDraft,
  onScrollToMessage,
  onToast,
  onError,
  onToggleThread,
  onOpenImage,
  onAuthorClick,
  onAuthorContextMenu,
  onPinToggle,
  onMessageKeyDown,
  onComponentInteract,
  channelPolls = [],
  onPollUpdate,
  onPollDelete,
}: Props) {
  const { t } = useTranslation();
  const off = useWritingOff();
  const [reporting, setReporting] = useState(false);
  const [reportDraft, setReportDraft] = useState("");
  const [reported, setReported] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const [pickingRemind, setPickingRemind] = useState(false);

  const showSeparator = !prevMessage || dayKey(m.created_at) !== dayKey(prevMessage.created_at);
  const isMine = m.sender === publicKey;
  const canDelete =
    isMine ||
    can("messages.manage");
  const isEditing = editingMessageId === m.id;
  const senderUser = users.find((u) => u.public_key === m.sender);
  const former = useFormerMember(m.masquerade ? null : m.sender);
  const senderLabel = senderUser?.display_name || m.sender_name || formatPubkey(m.sender);
  // A masquerade shows another name and, when the hub keeps its own copy, an
  // avatar. Only a hub path is loaded: a third-party URL (a hub that predates
  // hosting them) would hand that host every reader's address, so the avatar
  // is then drawn from the name. The real sender stays on the row as "via ...".
  const shownName = m.masquerade?.name || senderLabel;
  const masqueradeAvatar = m.masquerade?.avatar_url?.startsWith("/")
    ? `${hubBaseUrl ?? hubs.find((h) => h.hub_id === activeHubId)?.hub_url ?? ""}${m.masquerade.avatar_url}`
    : undefined;
  // Server-resolved name color from the roster; falls back to the per-pubkey
  // deterministic color when the sender has none (or isn't in the roster —
  // e.g. an alliance-proxied message).
  const senderNameColor = safeRoleColor(senderUser?.name_color);
  const senderNameStyle = senderNameColor ? nameColorStyle(senderNameColor) : undefined;
  const senderNameClass = `message-sender${senderNameColor ? " name-colored" : ""}${m.sender === publicKey && !senderNameColor ? " self" : ""}`;
  const showBirthdayBadge = !hideBirthdays && isBirthdayToday(senderUser?.birthday);
  const isMentioned = m.sender !== publicKey && mentionsName(m.content, myDisplayName, knownDisplayNames);
  const isEphemeral = !!m.visible_to_pubkey && m.visible_to_pubkey === publicKey;
  const actionText = meAction(m.content);
  const activeHub = hubs.find((h) => h.hub_id === activeHubId);

  // The author name/avatar already open the user menu on right-click
  // (their handler calls preventDefault) — only claim the event when it
  // bubbled from anywhere else on the row.
  function handleRowContextMenu(e: React.MouseEvent) {
    if (e.defaultPrevented) return;
    e.preventDefault();
    setCtxMenu({ x: e.clientX, y: e.clientY });
  }

  async function copyMessageLink() {
    const hub = hubs.find((h) => h.hub_id === activeHubId);
    if (!hub) return;
    const link = `wavvon://${hub.hub_url.replace(/^https?:\/\//, "")}/channel/${m.channel_id}/message/${m.id}`;
    try {
      await navigator.clipboard.writeText(link);
      onToast(t("message.action.link_copied"));
    } catch (e) {
      onError(String(e));
    }
  }

  async function copyMessageText() {
    try {
      await navigator.clipboard.writeText(m.content);
      onToast(t("message.action.text_copied"));
    } catch (e) {
      onError(String(e));
    }
  }

  function remindAt(at: number) {
    actions.remind?.(m, at);
    onToast(t("remind.set_toast", { time: formatRemindTime(at) }));
  }

  async function markUnread() {
    try {
      await actions.markUnread?.(m);
      onToast(t("message.action.marked_unread"));
    } catch (e) {
      onError(String(e));
    }
  }

  async function togglePin() {
    const isPinned = pinnedMessageIds.has(m.id);
    try {
      if (isPinned) {
        await actions.unpinMessage(m.channel_id, m.id);
      } else {
        await actions.pinMessage(m.channel_id, m.id);
      }
      onPinToggle?.(m.id, !isPinned);
    } catch (e) {
      onError(String(e));
    }
  }

  const contextMenu = ctxMenu ? (
    <MessageContextMenu
      position={ctxMenu}
      senderLabel={senderLabel}
      senderPubkey={m.sender}
      senderFormer={former}
      isMine={isMine}
      canDelete={canDelete}
      can={can}
      isPinned={pinnedMessageIds.has(m.id)}
      onClose={() => setCtxMenu(null)}
      onReply={() => onSetReplyTarget(m)}
      onCopyText={() => void copyMessageText()}
      onCopyLink={() => void copyMessageLink()}
      onMarkUnread={actions.markUnread ? () => void markUnread() : undefined}
      isSaved={actions.isSaved?.(m.id) ?? false}
      onToggleSave={actions.toggleSaved ? () => {
        const was = actions.isSaved?.(m.id) ?? false;
        actions.toggleSaved!(m);
        onToast(t(was ? "message.action.unsaved" : "message.action.saved"));
      } : undefined}
      onRemind={actions.remind ? (at) => remindAt(at) : undefined}
      onRemindCustom={actions.remind ? () => setPickingRemind(true) : undefined}
      onPinToggle={() => void togglePin()}
      onEdit={() => onStartEdit(m)}
      editDisabledReason={editDisabledReason}
      onDelete={() => onDeleteMessage(m.id)}
      onReport={actions.reportMessage ? () => setReporting(true) : undefined}
      onViewProfile={() => onAuthorClick(m.sender)}
      onToast={onToast}
      onMute={actions.muteUser}
      onKick={actions.kickUser}
      onBan={actions.banUser}
      onTimeout={actions.timeoutUser}
    />
  ) : null;

  const matchedPoll = pollOfCard(channelPolls, m);

  const msgAriaLabelParts = [`${shownName} at ${formatRelative(m.created_at)}: ${m.content}`];
  if (m.reply_to) msgAriaLabelParts.push(`${t("message.action.reply")} ${m.reply_to.sender_name || formatPubkey(m.reply_to.sender)}.`);
  if (m.reactions && m.reactions.length > 0) {
    const total = m.reactions.reduce((n, r) => n + r.count, 0);
    msgAriaLabelParts.push(`${total} ${total === 1 ? "reaction" : "reactions"}: ${m.reactions.map(r => r.emoji).join(", ")}.`);
  }
  if (m.attachments && m.attachments.length > 0) {
    msgAriaLabelParts.push(`${m.attachments.length} ${m.attachments.length === 1 ? "attachment" : "attachments"}: ${m.attachments.map(a => a.name).join(", ")}.`);
  }
  const msgAriaLabel = msgAriaLabelParts.join(" ");

  const separator = showSeparator ? (
    <li className="day-separator" aria-hidden="true">
      <span className="day-separator-label">{formatDayLabel(m.created_at)}</span>
    </li>
  ) : null;

  if (actionText !== null) {
    return (
      <React.Fragment key={m.id}>
        {separator}
        <li
          ref={messageRowRef}
          id={`msg-${m.id}`}
          tabIndex={focusedMessageIndex === i ? 0 : -1}
          onKeyDown={(e) => onMessageKeyDown(e, i, displayedMessages)}
          onContextMenu={handleRowContextMenu}
          aria-label={msgAriaLabel}
          className={`message message-me message-row ${isMentioned ? "message-mentioned" : ""}`}
        >
          <span className="action-asterisk" aria-hidden="true">*</span>
          <span
            className={senderNameClass}
            style={senderNameStyle}
            onContextMenu={(e) => onAuthorContextMenu(e, m.sender, senderLabel)}
          >
            {shownName}
          </span>
          {former && <FormerMemberPill />}
          {senderUser?.crest && <CrestMark crest={senderUser.crest} />}
          {m.masquerade && <span className="app-badge">{t("message.via", { name: senderLabel })}</span>}
          {showBirthdayBadge && <span className="birthday-badge" title={t("message.birthday")} aria-label={t("message.birthday")}><CakeIcon size={13} /></span>}
          <span className="action-text">
            <MessageContent content={actionText} knownNames={knownDisplayNames} myName={myDisplayName} hubEmojiMap={emojisOf?.(m.sender)} hubBaseUrl={hubBaseUrl ?? activeHub?.hub_url} roles={mentionRoles} />
          </span>
          {contextMenu}{pickingRemind && <RemindAtModal onPick={remindAt} onClose={() => setPickingRemind(false)} />}
        </li>
      </React.Fragment>
    );
  }

  return (
    <React.Fragment key={m.id}>
      {separator}
      <li
        ref={messageRowRef}
        id={`msg-${m.id}`}
        tabIndex={focusedMessageIndex === i ? 0 : -1}
        onKeyDown={(e) => onMessageKeyDown(e, i, displayedMessages)}
        onContextMenu={handleRowContextMenu}
        aria-label={msgAriaLabel}
        className={`message message-row ${isMentioned ? "message-mentioned" : ""} ${isEphemeral ? "message-ephemeral" : ""}`}
      >
        {m.reply_to && (
          <div
            className="message-reply-preview"
            onClick={() => m.reply_to && onScrollToMessage(m.reply_to.message_id)}
            title={t("message.reply.jump")}
          >
            <span className="reply-arrow" aria-hidden="true"><ReplyIcon size={12} /></span>
            <span className="reply-author">
              {m.reply_to.sender_name || formatPubkey(m.reply_to.sender)}
            </span>
            <span className="reply-snippet">{markdownToPlain(m.reply_to.content_preview)}</span>
          </div>
        )}
        <span className="message-avatar" onContextMenu={(e) => onAuthorContextMenu(e, m.sender, senderLabel)}>
          {former
            ? <FormerAvatar size={40} />
            : <Avatar src={m.masquerade ? masqueradeAvatar : senderUser?.avatar} name={shownName} pubkey={m.sender} size={40} self={m.sender === publicKey && !m.masquerade} />}
        </span>
        {/* Who and when sit on their own line above the message, so the body
            can be the largest type in the stream. A flat row put the name at
            the same weight as what the person actually said. */}
        <span className="message-meta">
          <span
            className={senderNameClass}
            style={{ ...senderNameStyle, cursor: "pointer" }}
            onClick={(e) => onAuthorClick(m.sender, e)}
            onContextMenu={(e) => onAuthorContextMenu(e, m.sender, senderLabel)}
          >
            {shownName}
          </span>
          {former && <FormerMemberPill />}
          {senderUser?.crest && <CrestMark crest={senderUser.crest} />}
          {m.masquerade && <span className="app-badge">{t("message.via", { name: senderLabel })}</span>}
          {showBirthdayBadge && <span className="birthday-badge" title={t("message.birthday")} aria-label={t("message.birthday")}><CakeIcon size={13} /></span>}
          {senderUser?.is_webhook && (
            <span className="app-badge" aria-hidden="true">{t("app.badge")}</span>
          )}
          <span className="message-time" title={formatFullTimestamp(m.created_at)}>
            {formatRelative(m.created_at)}
          </span>
        </span>
        {isEditing ? (
          <span className="message-edit">
            <input
              type="text"
              value={editingDraft}
              onChange={(e) => onSetEditingDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") onSaveEdit();
                if (e.key === "Escape") { e.preventDefault(); onCancelEdit(); }
              }}
              autoFocus
            />
            <button onClick={onSaveEdit} className="btn-small">{t("message.edit.save")}</button>
            <button onClick={onCancelEdit} className="btn-small btn-secondary-small">{t("message.edit.cancel")}</button>
          </span>
        ) : (
          <span className="message-main">
            <span className="message-content">
              <MessageContent content={cardText(m.content)} knownNames={knownDisplayNames} myName={myDisplayName} hubEmojiMap={emojisOf?.(m.sender)} hubBaseUrl={hubBaseUrl ?? activeHub?.hub_url} roles={mentionRoles} />
            </span>
            {matchedPoll && actions.votePoll && actions.deletePoll && (
              <PollCard
                poll={matchedPoll}
                canDelete={can("messages.manage") || matchedPoll.created_by === publicKey}
                onVote={(pollId, optionId) => actions.votePoll!(pollId, optionId, m.channel_id)}
                onUpdate={onPollUpdate}
                onDeletePoll={(pollId) => actions.deletePoll!(pollId, m.channel_id)}
                onDelete={onPollDelete}
              />
            )}
            {sessionHubUrl && (
              <LinkPreviewInMessage
                text={m.content}
                hubUrl={sessionHubUrl}
                token={sessionToken}
                fetchLinkPreview={actions.fetchLinkPreview}
              />
            )}
            {m.attachments && m.attachments.length > 0 && (
              <MessageAttachments items={m.attachments} hubUrl={hubBaseUrl ?? activeHub?.hub_url} onImageClick={onOpenImage} />
            )}
            {m.sticker && (hubBaseUrl ?? activeHub?.hub_url) && (
              <StickerMessage
                sticker={m.sticker}
                hubUrl={(hubBaseUrl ?? activeHub?.hub_url) as string}
                src={ownerAllianceId && alliedStickerSrc((hubBaseUrl ?? activeHub?.hub_url) as string, ownerAllianceId, m.sticker.sha256)}
                actions={stickerActions}
                onError={onError}
              />
            )}
            {m.edited_at && (
              <span
                className="message-edited-tag"
                title={t("message.edited_at", { time: formatFullTimestamp(m.edited_at) })}
              >
                {t("message.edited")}
              </span>
            )}
            <div role="toolbar" aria-label={t("message.actions.aria")} className="message-actions">
              <ReactionPicker onPick={(emoji) => onToggleReaction(m.id, emoji)} />
              <button className="message-action" disabled={!!editDisabledReason} onClick={() => onSetReplyTarget(m)} title={editDisabledReason ?? t("message.action.reply")} aria-label={t("message.action.reply")}>
                <ReplyIcon size={14} />
              </button>
              <button
                className="message-action"
                onClick={() => void copyMessageLink()}
                title={t("message.action.copy_link")}
                aria-label={t("message.action.copy_link")}
              >
                <LinkIcon size={14} />
              </button>
              {can("messages.manage") && (
                <button
                  className="message-action"
                  onClick={() => void togglePin()}
                  {...off(pinnedMessageIds.has(m.id) ? t("message.action.unpin") : t("message.action.pin"))}
                  aria-label={pinnedMessageIds.has(m.id) ? t("message.action.unpin") : t("message.action.pin")}
                >
                  <PinIcon size={14} />
                </button>
              )}
              {isMine && (
                <button className="message-action" disabled={!!editDisabledReason} onClick={() => onStartEdit(m)} title={editDisabledReason ?? t("message.action.edit")} aria-label={t("message.action.edit")}>
                  <EditIcon size={14} />
                </button>
              )}
              {canDelete && (
                <button
                  className="message-action danger"
                  onClick={() => onDeleteMessage(m.id)}
                  {...off(t("message.action.delete"))}
                  aria-label={t("message.action.delete")}
                >
                  <TrashIcon size={14} />
                </button>
              )}
              {!isMine && actions.reportMessage && (
                reported ? (
                  <span className="message-action muted" style={{ fontSize: "var(--text-xs)" }}>
                    {t("message.report.reported")}
                  </span>
                ) : (
                  <button
                    className="message-action"
                    {...off(t("message.report.button"))}
                    aria-label={t("message.report.button")}
                    onClick={() => setReporting((v) => !v)}
                  >
                    <FlagIcon size={14} />
                  </button>
                )
              )}
            </div>
            {reporting && !reported && actions.reportMessage && (
              <div className="settings-row" style={{ marginTop: "var(--space-1)" }}>
                <input
                  type="text"
                  placeholder={t("message.report.placeholder")}
                  value={reportDraft}
                  onChange={(e) => setReportDraft(e.target.value)}
                  style={{ flex: 1 }}
                  autoFocus
                />
                <button
                  className="btn-small"
                  disabled={!reportDraft.trim()}
                  onClick={async () => {
                    try {
                      await actions.reportMessage!(m.id, reportDraft.trim(), m.channel_id);
                      setReporting(false);
                      setReportDraft("");
                      setReported(true);
                      setTimeout(() => setReported(false), 2000);
                    } catch (e) {
                      onError(String(e));
                    }
                  }}
                >
                  {t("message.report.submit")}
                </button>
                <button
                  className="btn-small btn-secondary"
                  onClick={() => { setReporting(false); setReportDraft(""); }}
                >
                  {t("message.report.cancel")}
                </button>
              </div>
            )}
            {m.reactions && m.reactions.length > 0 && (
              <MessageReactions
                reactions={m.reactions}
                onToggle={(emoji) => onToggleReaction(m.id, emoji)}
              />
            )}
            {m.embeds && m.embeds.length > 0 && (
              <MessageEmbeds embeds={m.embeds} />
            )}
            {m.components && m.components.length > 0 && (
              <MessageComponents
                rows={m.components}
                messageId={m.id}
                onInteract={onComponentInteract}
              />
            )}
            {(() => {
              // Written by whoever authored the message, so parsed
              // defensively rather than trusted outright. A result embed
              // patched onto this same message means the game already ended —
              // there is no PATCH shape that clears `game` itself, so the
              // launch card is hidden client-side instead of leaving a dead
              // "Play" button pointing at a session that is over.
              const game = m.embeds && m.embeds.length > 0 ? null : parseGameLaunchCard(m.game);
              return game && <GameCard game={game} appId={m.sender} channelId={m.channel_id} onPlay={actions.sendAppJoin} />;
            })()}
            {isEphemeral && (
              <div className="message-ephemeral-label">{t("message.ephemeral")}</div>
            )}
            {(m.reply_count ?? 0) > 0 && (
              <div>
                <button
                  className="thread-chip"
                  onClick={() => onToggleThread(m.id)}
                  aria-expanded={expandedThreads.has(m.id)}
                >
                  {expandedThreads.has(m.id) ? "▾" : "▸"} {t("message.thread.replies", { count: m.reply_count })}
                </button>
              </div>
            )}
            {expandedThreads.has(m.id) && (
              <div className="thread-replies">
                {(threadReplies[m.id] ?? []).map((reply) => {
                  const rSenderUser = users.find((u) => u.public_key === reply.sender);
                  const rLabel = rSenderUser?.display_name || reply.sender_name || formatPubkey(reply.sender);
                  const rNameColor = safeRoleColor(rSenderUser?.name_color);
                  return (
                    <div key={reply.id} className="message" style={{ paddingTop: 2, paddingBottom: 2 }}>
                      <span
                        className={`message-sender${rNameColor ? " name-colored" : ""}`}
                        style={rNameColor ? nameColorStyle(rNameColor) : undefined}
                      >
                        {rLabel}
                      </span>
                      <FormerMemberPillFor pubkey={reply.sender} />
                      {rSenderUser?.crest && <CrestMark crest={rSenderUser.crest} />}
                      <span className="message-time" title={formatFullTimestamp(reply.created_at)}>
                        {formatRelative(reply.created_at)}
                      </span>
                      <span className="message-content">
                        <MessageContent content={reply.content} knownNames={knownDisplayNames} myName={myDisplayName} hubEmojiMap={emojisOf?.(reply.sender)} hubBaseUrl={hubBaseUrl ?? activeHub?.hub_url} roles={mentionRoles} />
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </span>
        )}
        {contextMenu}{pickingRemind && <RemindAtModal onPick={remindAt} onClose={() => setPickingRemind(false)} />}
      </li>
    </React.Fragment>
  );
}
