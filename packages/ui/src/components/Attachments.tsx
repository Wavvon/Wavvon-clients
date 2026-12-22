import type { Attachment, AttachmentRef } from "../types";
import { isAttachmentRef } from "../utils/attachments";
import { DownloadLink, StoredAttachment } from "./StoredAttachment";
import { VoiceMessagePlayer } from "./VoiceMessagePlayer";
import { isVoiceMessage } from "../utils/voiceMessage";
import { useTranslation } from "react-i18next";
import { CloseIcon } from "./Icons";

export function PendingAttachments({
  items,
  onRemove,
}: {
  items: Attachment[];
  onRemove: (i: number) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="pending-attachments">
      {items.map((a, i) => (
        <div key={a.name} className="pending-attachment">
          {a.mime.startsWith("image/") ? (
            <img
              src={`data:${a.mime};base64,${a.data_b64}`}
              alt={a.name}
              className="pending-attachment-thumb"
            />
          ) : (
            <span className="pending-attachment-file">📄 {a.name}</span>
          )}
          <button
            className="pending-attachment-remove"
            onClick={() => onRemove(i)}
            title={t("attachment.remove")}
            aria-label={t("attachment.remove")}
          >
            <CloseIcon size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}

export function MessageAttachments({
  items,
  hubUrl = "",
  onImageClick,
}: {
  items: (Attachment | AttachmentRef)[];
  hubUrl?: string;
  onImageClick?: (url: string, alt: string) => void;
}) {
  const { t } = useTranslation();
  if (!items || items.length === 0) return null;
  return (
    <div className="message-attachments">
      {items.map((a) => {
        if (isAttachmentRef(a)) {
          return <StoredAttachment key={a.id} a={a} hubUrl={hubUrl} onImageClick={onImageClick} />;
        }
        const url = `data:${a.mime};base64,${a.data_b64}`;
        if (a.mime.startsWith("image/")) {
          return (
            <button
              key={a.name}
              type="button"
              className="message-attachment-img-button"
              onClick={() => onImageClick?.(url, a.name)}
              title={t("attachment.enlarge")}
            >
              <img src={url} alt={a.name} className="message-attachment-img" />
            </button>
          );
        }
        if (isVoiceMessage(a.name)) return <VoiceMessagePlayer key={a.name} url={url} name={a.name} hubUrl={hubUrl} uploadId={null} />;
        return <DownloadLink key={a.name} href={url} name={a.name} />;
      })}
    </div>
  );
}
