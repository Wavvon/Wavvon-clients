import React, { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Message, User, HubEmoji } from "../../types";
import type { PendingFilesState } from "../../hooks/usePendingFiles";
import { formatPubkey } from "@wavvon/core";
import { EmojiPicker } from "./EmojiPicker";
import { PendingFiles } from "../PendingFiles";
import { CloseIcon, SendIcon } from "../Icons";
import { StickerButtonUnavailable, StickerPicker } from "../stickers/StickerPicker";
import { VoiceRecordButton } from "./VoiceRecordButton";
import { safeRoleColor } from "../../utils/roleAppearance";
import { usePasteFiles } from "../../hooks/usePasteFiles";
import type { MentionSuggestion } from "../../utils/roleMentions";
import type { StickerActions } from "../stickers/stickerActions";
import { markdownToPlain } from "../../utils/plainText";

interface SlashCommandEntry {
  command: string;
  description: string;
  app_name: string;
}

interface Props {
  channelName: string;
  activeHubUrl: string | undefined;
  inputText: string;
  replyTarget: Message | null;
  /** Absent when the hub cannot store attachments (`attachments.stored`): no attach control then. */
  files?: PendingFilesState;
  /** Attachments a place keeps itself (a DM seals them into the message):
   *  the composer only adds to them; the place lists what is pending. */
  attach?: { add: (files: ArrayLike<File> | null) => void; count: number };
  users: User[];
  slashSuggestions?: SlashCommandEntry[];
  slashSelectedIdx?: number;
  mentionSuggestions?: MentionSuggestion[];
  mentionSelectedIdx?: number;
  mentionQuery?: string | null;
  /** Overrides "Message #channel", for a place that is not a channel. */
  placeholder?: string;
  /** Why nothing can be written here at all: every control shows disabled with it. */
  disabledReason?: string;
  /** Sending is not possible right now (a DM blocked by an identity conflict). */
  sendDisabled?: boolean;
  /** Pending files stay listed but no more can be added (the place cannot
   *  take them right now); the attach button shows `unsupportedReason`. */
  attachDisabled?: boolean;
  /** Tracks IME (CJK input method) composition so an in-progress composition
   * isn't reset mid-character — folded in from desktop's copy. */
  isComposing?: React.RefObject<boolean>;
  messageInputRef: React.RefObject<HTMLInputElement | null>;
  /** Absent where the hub's own emoji would not render: the standard set only. */
  loadHubEmojis?: () => Promise<HubEmoji[]>;
  onInputTextChange: (v: string) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onSend: () => void;
  onPingTyping: () => void;
  onSetReplyTarget: (msg: Message | null) => void;
  onFillMention?: (displayName: string) => void;
  onFillSlashCommand?: (command: string) => void;
  /** Absent where polls cannot be posted yet: no "Create poll" then. */
  onShowPollComposer?: () => void;
  /** Present on a hub advertising `stickers`. */
  stickers?: { channelId: string; actions: StickerActions; onError: (msg: string) => void };
  /** Why an absent attach, poll or sticker control is absent (the hub does
   *  not support it here): given, those show disabled with this reason
   *  instead of disappearing. */
  unsupportedReason?: string;
  /** Hold-to-record voice messages, sent as an attachment. Shown only where
   *  attachments are (`files` or `attach`). */
  onSendVoice?: (file: File) => Promise<void>;
  onVoiceError?: (msg: string) => void;
}

export function ChannelComposer({
  channelName,
  activeHubUrl,
  inputText,
  replyTarget,
  files,
  attach,
  unsupportedReason: missingReason,
  disabledReason,
  users,
  slashSuggestions = [],
  slashSelectedIdx = 0,
  mentionSuggestions = [],
  mentionSelectedIdx = 0,
  mentionQuery = null,
  placeholder,
  sendDisabled,
  attachDisabled,
  isComposing,
  messageInputRef,
  loadHubEmojis,
  onInputTextChange,
  onKeyDown,
  onSend,
  onPingTyping,
  onSetReplyTarget,
  onFillMention,
  onFillSlashCommand,
  onShowPollComposer: showPollComposer,
  stickers,
  onSendVoice,
  onVoiceError,
}: Props) {
  const unsupportedReason = disabledReason ?? missingReason;
  const onShowPollComposer = disabledReason ? undefined : showPollComposer;
  const { t } = useTranslation();
  const [moreOpen, setMoreOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canSend = !sendDisabled && !disabledReason && (inputText.trim().length > 0 || (files?.files.length ?? attach?.count ?? 0) > 0);
  const addFiles = attachDisabled || disabledReason ? undefined : files ? (l: ArrayLike<File> | null) => files.add(l) : attach?.add;

  const formRef = useRef<HTMLFormElement>(null);
  const pasteRefused = usePasteFiles(formRef, addFiles, unsupportedReason ?? t("errors.hub_too_old"));

  function closeMore() {
    setMoreOpen(false);
    messageInputRef.current?.focus();
  }

  function handleAttachClick() {
    closeMore();
    fileInputRef.current?.click();
  }

  function handleCreatePoll() {
    closeMore();
    onShowPollComposer?.();
  }

  function handleShellKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape" && moreOpen) {
      e.stopPropagation();
      closeMore();
    }
  }

  // Clicking any empty area of the composer (padding, the shell background,
  // the mention/slash popups' gutters) should drop focus into the text
  // input, like clicking a native single-field form. Interactive
  // descendants (buttons, the file input, popup items) handle their own
  // clicks and are excluded so this doesn't fight them.
  function handleContainerClick(e: React.MouseEvent<HTMLElement>) {
    const target = e.target as HTMLElement;
    if (target.closest("button, a, input, textarea, select, [role='menuitem']")) return;
    messageInputRef.current?.focus();
  }

  return (
    <>
      {replyTarget && (
        <div className="reply-banner">
          <span className="muted">{t("composer.reply_banner.replying_to")} </span>
          <strong>
            {users.find((u) => u.public_key === replyTarget.sender)?.display_name ||
              replyTarget.sender_name ||
              formatPubkey(replyTarget.sender)}
          </strong>
          <span className="reply-snippet">{markdownToPlain(replyTarget.content).slice(0, 80)}</span>
          <button className="reply-banner-close" onClick={() => onSetReplyTarget(null)} title={t("composer.reply_banner.cancel")}>
            <CloseIcon size={13} />
          </button>
        </div>
      )}
      {files && files.files.length > 0 && <PendingFiles state={files} />}
      {pasteRefused && <p className="error-text composer-refused" role="alert">{pasteRefused}</p>}
      <form
        ref={formRef}
        aria-label={t("composer.form.aria")}
        className="input-area"
        onSubmit={(e) => { e.preventDefault(); onSend(); }}
        onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }}
        onDrop={(e) => { e.preventDefault(); addFiles?.(e.dataTransfer.files); }}
        onKeyDown={handleShellKeyDown}
        onClick={handleContainerClick}
      >
        {addFiles && (
          <input
            ref={fileInputRef}
            type="file"
            multiple
            style={{ display: "none" }}
            onChange={(e) => { addFiles(e.target.files); (e.target as HTMLInputElement).value = ""; }}
          />
        )}
        <div className="composer-shell">
          {(addFiles || onShowPollComposer || unsupportedReason) && <div className="composer-more">
            <button
              type="button"
              className={`composer-btn${moreOpen ? " open" : ""}`}
              title={t("composer.more_actions")}
              aria-label={t("composer.more_actions")}
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((v) => !v)}
            >
              <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <line x1="10" y1="4" x2="10" y2="16" />
                <line x1="4" y1="10" x2="16" y2="10" />
              </svg>
            </button>
            {moreOpen && (
              <>
                <div
                  style={{ position: "fixed", inset: 0, zIndex: 199 }}
                  onClick={closeMore}
                  aria-hidden="true"
                />
                <div className="composer-more-menu" role="menu">
                  {(addFiles || unsupportedReason) && <button
                    type="button"
                    className="composer-more-item"
                    role="menuitem"
                    disabled={!addFiles}
                    title={addFiles ? undefined : unsupportedReason}
                    onClick={handleAttachClick}
                  >
                    <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M16 10l-5 5a4 4 0 0 1-5.66-5.66l6-6a2.5 2.5 0 0 1 3.54 3.54l-6.01 6a1 1 0 0 1-1.41-1.41L13 5.5" />
                    </svg>
                    {t("composer.attach")}
                  </button>}
                  {(onShowPollComposer || unsupportedReason) && <button
                    type="button"
                    className="composer-more-item"
                    role="menuitem"
                    disabled={!onShowPollComposer}
                    title={onShowPollComposer ? undefined : unsupportedReason}
                    onClick={handleCreatePoll}
                  >
                    <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="2" y="13" width="4" height="5" rx="1" />
                      <rect x="8" y="8" width="4" height="10" rx="1" />
                      <rect x="14" y="3" width="4" height="15" rx="1" />
                    </svg>
                    {t("composer.create_poll")}
                  </button>}
                </div>
              </>
            )}
          </div>}
          <div style={{ position: "relative", flex: 1 }}>
            {mentionSuggestions.length > 0 && mentionQuery !== null && (
              <div className="mention-popup">
                {mentionSuggestions.map((s, i) => (
                  <div
                    key={s.key}
                    className={`mention-popup-item${i === mentionSelectedIdx ? " selected" : ""}`}
                    onMouseDown={(e) => { e.preventDefault(); onFillMention?.(s.name); }}
                  >
                    {s.kind === "role" && <span className="mention-popup-role-dot" style={{ background: safeRoleColor(s.color) ?? undefined }} aria-hidden="true" />}
                    <span className="mention-popup-name">{s.kind === "user" ? s.name : `@${s.name}`}</span>
                    {s.kind === "role" && <span className="mention-popup-hint">{t("composer.mention.role")}</span>}
                    {s.kind === "everyone" && <span className="mention-popup-hint">{t("composer.mention.everyone")}</span>}
                  </div>
                ))}
              </div>
            )}
            {slashSuggestions.length > 0 && (
              <div className="slash-command-popup">
                {slashSuggestions.map((s, i) => (
                  <div
                    key={s.command}
                    className={`slash-command-item${i === slashSelectedIdx ? " selected" : ""}`}
                    onMouseDown={(e) => { e.preventDefault(); onFillSlashCommand?.(s.command); }}
                  >
                    <span className="slash-command-name">/{s.command}</span>
                    <span className="slash-command-desc">{s.description}</span>
                    <span className="slash-command-app">{s.app_name}</span>
                  </div>
                ))}
              </div>
            )}
            <input
              ref={messageInputRef}
              type="text"
              disabled={!!disabledReason}
              title={disabledReason}
              value={inputText}
              onChange={(e) => {
                if (isComposing?.current) return;
                onInputTextChange(e.target.value);
                if (e.target.value.length > 0) onPingTyping();
              }}
              onCompositionStart={() => { if (isComposing) isComposing.current = true; }}
              onCompositionEnd={(e) => {
                if (isComposing) isComposing.current = false;
                onInputTextChange((e.target as HTMLInputElement).value);
              }}
              onKeyDown={onKeyDown}
              placeholder={
                disabledReason ?? placeholder ?? (replyTarget
                  ? t("composer.placeholder.reply", { name: users.find((u) => u.public_key === replyTarget.sender)?.display_name ?? "user" })
                  : t("composer.placeholder", { channel: channelName }))
              }
            />
          </div>
          <div className="composer-actions">
            {(files || attach) && onSendVoice && !disabledReason ? (
              <VoiceRecordButton onSend={onSendVoice} onError={onVoiceError ?? (() => {})} disabled={sendDisabled} />
            ) : unsupportedReason && (
              <VoiceRecordButton onSend={() => {}} onError={() => {}} disabledReason={unsupportedReason} />
            )}
            {stickers && !disabledReason ? <StickerPicker {...stickers} /> : unsupportedReason && <StickerButtonUnavailable reason={unsupportedReason} />}
            <EmojiPicker
              hubUrl={activeHubUrl}
              buttonClassName="composer-btn"
              shortcut={!disabledReason}
              disabledReason={disabledReason}
              loadHubEmojis={loadHubEmojis}
              onPick={(emoji) => {
                onInputTextChange(inputText + emoji);
                messageInputRef.current?.focus();
              }}
            />
          </div>
        </div>
        <button
          type="submit"
          className="composer-send"
          disabled={!canSend}
          aria-label={t("composer.send.aria")}
          title={t("composer.send")}
        >
          <SendIcon size={18} />
        </button>
      </form>
    </>
  );
}
