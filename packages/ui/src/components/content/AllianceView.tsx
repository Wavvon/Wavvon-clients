import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Message, AllianceSharedChannel, AlliancePerson } from "../../types";
import type { AllianceScrollback } from "../../hooks/useAlliances";
import { formatPubkey, colorForKey, formatFullTimestamp, formatRelative } from "@wavvon/core";
import { Avatar } from "../Avatar";
import { MessageContent } from "../MessageContent";
import { MessageAttachments } from "../Attachments";
import { MessageReactions } from "./MessageReactions";
import { MessageEmbeds } from "./MessageEmbeds";
import { AlliancePeoplePanel, type AlliancePeopleActions } from "./AlliancePeoplePanel";
import { allianceChannelIcon } from "../layout/channelSidebarLayout";
import { StickerMessage } from "../stickers/StickerMessage";
import { ReplyIcon } from "../Icons";
import { markdownToPlain } from "../../utils/plainText";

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
  onOpenImage,
  connectionStatus,
  people,
  scrollback,
}: Props) {
  const { t } = useTranslation();
  const [showPeople, setShowPeople] = useState(false);
  useEffect(() => { setShowPeople(false); }, [selectedAllianceChannel.alliance_id]);
  const inputRef = useRef<HTMLInputElement>(null);

  function handleContainerClick(e: React.MouseEvent<HTMLElement>) {
    const target = e.target as HTMLElement;
    if (target.closest("button, a, input, textarea, select")) return;
    inputRef.current?.focus();
  }

  return (
    <>
      <div className="channel-header">
        <div className="channel-header-info">
          <h3>{allianceChannelIcon(selectedAllianceChannel.channel)} {selectedAllianceChannel.channel.channel_name}</h3>
          <p className="channel-description">
            🤝 {t("alliance.view.hosted_on", { alliance: selectedAllianceChannel.alliance_name, hub: selectedAllianceChannel.channel.hub_name })}
          </p>
        </div>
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
                {m.sticker && (stickerHub(m.sticker.url)
                  ? <StickerMessage sticker={m.sticker} hubUrl={stickerHub(m.sticker.url) as string} onError={() => undefined} />
                  : <span className="muted">{t("stickers.unavailable_now")}</span>)}
                {m.attachments && m.attachments.length > 0 && (
                  <MessageAttachments items={m.attachments} hubUrl={hubUrl} onImageClick={onOpenImage} />
                )}
                {m.reactions && m.reactions.length > 0 && <MessageReactions reactions={m.reactions} />}
                {m.embeds && m.embeds.length > 0 && <MessageEmbeds embeds={m.embeds} />}
              </span>
            </div>
          );
        })}
        {allianceMessages.length === 0 && (
          <p className="muted" style={{ padding: "1rem" }}>
            {readRefused ? t("alliance.view.read_not_granted") : t("alliance.view.empty")}
          </p>
        )}
      </div>
      <div className="input-area" onClick={handleContainerClick}>
        <input
          ref={inputRef}
          type="text"
          value={inputText}
          onChange={(e) => onInputTextChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); onSendAllianceMessage(); }
          }}
          placeholder={t("alliance.view.placeholder", { hub: selectedAllianceChannel.channel.hub_name, channel: selectedAllianceChannel.channel.channel_name })}
        />
        <button onClick={onSendAllianceMessage}>{t("composer.send")}</button>
      </div>
      </>)}
    </>
  );
}
