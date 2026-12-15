import React, { useRef } from "react";
import { useTranslation } from "react-i18next";
import type { DmMessage, Attachment, User, Conversation } from "../../types";
import { formatPubkey, meAction, colorForKey, formatFullTimestamp, formatRelative } from "@wavvon/core";
import { MessageAttachments, PendingAttachments } from "../Attachments";
import { MessageContent } from "../MessageContent";
import { TypingIndicator } from "../TypingIndicator";
import { dmPeerLabel } from "../../utils/dmPeerLabel";
import { PaperclipIcon, LockIcon } from "../Icons";
import { Avatar } from "../Avatar";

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
  onOpenImage: (src: string, alt: string) => void;
  /** The peer whose encryption key changed since it was first seen; sending
   *  stays off until the user accepts the new key. */
  keyChangedPeer?: string | null;
  onAcceptKeyChange?: () => void;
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
  onOpenImage,
  keyChangedPeer,
  onAcceptKeyChange,
}: Props) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const isComposing = useRef(false);

  function handleContainerClick(e: React.MouseEvent<HTMLElement>) {
    const target = e.target as HTMLElement;
    if (target.closest("button, a, input, textarea, select, label")) return;
    inputRef.current?.focus();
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
      </div>
      {keyChangedPeer && (
        <div className="dm-group-banner error-text" role="alert">
          <p>{t("dm.key_changed.body", { name: dmPeerLabel(keyChangedPeer, users, peerNames) })}</p>
          {onAcceptKeyChange && (
            <button className="btn-danger btn-small" onClick={onAcceptKeyChange}>{t("dm.key_changed.accept")}</button>
          )}
        </div>
      )}
      <div className="messages">
        {(dmMessages[selectedConversation.id] || [])
          .filter((m) => !blockedUsers.has(m.sender))
          .map((m) => {
            const senderLabel =
              users.find((u) => u.public_key === m.sender)?.display_name ||
              peerNames?.[m.sender] ||
              m.sender_name ||
              formatPubkey(m.sender);
            const showFailed = m.delivery_failed === true && m.sender === publicKey;
            const failedBadge = showFailed ? (
              <span
                className="dm-delivery-failed"
                title={t("dm.undelivered")}
              >
                {t("dm.delivery_failed")}
              </span>
            ) : null;
            const lockIcon = m.is_encrypted
              ? <span className="dm-lock-icon" title={t("dm.encrypted")}><LockIcon size={12} /></span>
              : null;
            const actionText = meAction(m.content);
            if (actionText !== null) {
              return (
                <div key={m.id ?? `${m.timestamp}-${m.sender}`} className="message message-action">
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
                  <span className="message-content">
                    <MessageContent content={m.content} knownNames={knownDisplayNames} myName={myDisplayName} />
                  </span>
                  {m.attachments && m.attachments.length > 0 && (
                    <MessageAttachments items={m.attachments} onImageClick={onOpenImage} />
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
      <div
        className="input-area"
        onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }}
        onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files.length > 0) onAttachFiles(e.dataTransfer.files); }}
        onClick={handleContainerClick}
      >
        <label className="btn-attach" title={t("composer.attach")}>
          <PaperclipIcon size={16} />
          <input
            type="file"
            multiple
            style={{ display: "none" }}
            onChange={(e) => { onAttachFiles(e.target.files); (e.target as HTMLInputElement).value = ""; }}
          />
        </label>
        <input
          ref={inputRef}
          type="text"
          value={inputText}
          onChange={(e) => {
            if (!isComposing.current) {
              onInputTextChange(e.target.value);
              if (e.target.value.length > 0) onPingDmTyping();
            }
          }}
          onCompositionStart={() => { isComposing.current = true; }}
          onCompositionEnd={(e) => {
            isComposing.current = false;
            onInputTextChange((e.target as HTMLInputElement).value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); onSendDm(); }
          }}
          placeholder={t("composer.dm_placeholder")}
        />
        <button onClick={onSendDm} disabled={!!keyChangedPeer}>{t("composer.send")}</button>
      </div>
    </>
  );
}
