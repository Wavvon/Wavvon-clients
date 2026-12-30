import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { fileKey, SendIds } from "@wavvon/core";
import type { ForumTagDef } from "../../types";
import { ForumTagPicker } from "./ForumTagPicker";
import { toggleTagSelection } from "../../utils/forumTags";
import { AutoGrowTextarea } from "../profile/AutoGrowTextarea";
import { EmojiPicker } from "../content/EmojiPicker";
import type { ForumActions } from "./ForumView";
import { CloseIcon } from "../Icons";
import { hubErrorText } from "../../utils/hubErrorText";
import { usePasteFiles } from "../../hooks/usePasteFiles";

// 5 text rows at the --leading-normal line-height (1.5 * 14px).
const COMPOSER_MIN_HEIGHT = 5 * 21;

interface Props {
  channelId: string;
  actions: Pick<ForumActions, "createPost" | "listTags" | "uploadAttachment">;
  onCreated: (postId: string) => void;
  onCancel: () => void;
  /** Channel setting (forum.md §10.1) -- block submit with no tags chosen. */
  forumRequireTag?: boolean;
  /** Admin-only discoverability hint: the tag picker renders nothing when the
   * forum has no tag definitions, which reads as "tagging doesn't exist". */
  showNoTagsHint?: boolean;
  canAttach?: boolean;
}

interface PendingFile {
  file: File;
  objectUrl: string;
}

export function ForumComposer({ channelId, actions, onCreated, onCancel, forumRequireTag, showNoTagsHint, canAttach }: Props) {
  const { t } = useTranslation();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [ids] = useState(() => new SendIds());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [tags, setTags] = useState<ForumTagDef[]>([]);
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);

  useEffect(() => {
    if (!actions.listTags) return;
    actions.listTags(channelId).then(setTags).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelId, actions.listTags]);

  function addFiles(picked: File[]) {
    const next = picked.map((f) => ({ file: f, objectUrl: URL.createObjectURL(f) }));
    setPendingFiles((prev) => [...prev, ...next]);
  }

  const rootRef = useRef<HTMLDivElement>(null);
  const pasteRefused = usePasteFiles(rootRef, canAttach && actions.uploadAttachment ? addFiles : undefined, t("errors.hub_too_old"));

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    addFiles(Array.from(e.target.files ?? []));
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function removeFile(objectUrl: string) {
    setPendingFiles((prev) => {
      const removed = prev.find((f) => f.objectUrl === objectUrl);
      if (removed) URL.revokeObjectURL(removed.objectUrl);
      return prev.filter((f) => f.objectUrl !== objectUrl);
    });
  }

  async function handleSubmit() {
    if (!title.trim() || !body.trim()) return;
    if (forumRequireTag && selectedTagIds.length === 0) {
      setError(t("forum.detail.require_tag_error"));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const what = [title.trim(), body.trim(), selectedTagIds, pendingFiles.map((f) => fileKey(f.file))];
      const result = await ids.send(channelId, what, async (id) => {
        // Upload every pending file before creating the post -- a partial
        // upload failure must not leave a post with some attachments missing.
        const attachmentIds = actions.uploadAttachment && canAttach && pendingFiles.length > 0
          ? (await Promise.all(pendingFiles.map((f) => actions.uploadAttachment!(channelId, f.file)))).map((a) => a.id)
          : undefined;
        return actions.createPost(channelId, title.trim(), body.trim(), id, selectedTagIds, attachmentIds);
      });
      pendingFiles.forEach((f) => URL.revokeObjectURL(f.objectUrl));
      onCreated(result.id);
    } catch (e) {
      setError(String(e));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="forum-composer" ref={rootRef}>
      <h2>{t("forum.composer.title")}</h2>
      <div className="settings-section">
        <label className="settings-label" htmlFor="forum-title">{t("forum.composer.title_label")}</label>
        <input
          id="forum-title"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t("forum.composer.title_placeholder")}
          maxLength={200}
          style={{ width: "100%" }}
        />
      </div>
      <div className="settings-section">
        <label className="settings-label" htmlFor="forum-body">{t("forum.composer.body_label")}</label>
        <AutoGrowTextarea
          id="forum-body"
          className="forum-composer-textarea"
          value={body}
          onChange={setBody}
          placeholder={t("forum.composer.body_placeholder")}
          minHeight={COMPOSER_MIN_HEIGHT}
        />
        <div className="settings-row" style={{ marginTop: 4 }}>
          <EmojiPicker buttonClassName="composer-btn" onPick={(emoji) => setBody((prev) => prev + emoji)} />
        </div>
      </div>
      <ForumTagPicker
        tags={tags}
        selected={selectedTagIds}
        onToggle={(id) => setSelectedTagIds((prev) => toggleTagSelection(prev, id))}
      />
      {showNoTagsHint && tags.length === 0 && (
        <div className="settings-section">
          <span className="settings-label">{t("forum.tags.title")}</span>
          <p className="muted">{t("forum.no_tags_hint")}</p>
        </div>
      )}
      {actions.uploadAttachment && canAttach && (
        <div className="settings-section">
          <label className="settings-label">{t("forum.composer.attachments")}</label>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            style={{ display: "none" }}
            onChange={handleFileChange}
          />
          <button
            type="button"
            className="btn-secondary"
            onClick={() => fileInputRef.current?.click()}
          >
            {t("forum.composer.attach")}
          </button>
          {pendingFiles.length > 0 && (
            <ul className="forum-pending-attachments">
              {pendingFiles.map((f) => (
                <li key={f.objectUrl} className="forum-pending-attachment-row">
                  <span>{f.file.name}</span>
                  <button
                    type="button"
                    className="btn-ghost danger"
                    onClick={() => removeFile(f.objectUrl)}
                    aria-label={`Remove ${f.file.name}`}
                  >
                    <CloseIcon size={13} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {pasteRefused && <p className="error-text" role="alert">{pasteRefused}</p>}
      {error && <p className="error-text">{hubErrorText(error)}</p>}
      <div className="settings-row" style={{ gap: 8 }}>
        <button
          className="btn-primary"
          onClick={handleSubmit}
          disabled={!title.trim() || !body.trim() || submitting}
        >
          {submitting ? t("forum.composer.posting") : t("forum.composer.post")}
        </button>
        <button className="btn-secondary" onClick={onCancel}>{t("forum.composer.cancel")}</button>
      </div>
    </div>
  );
}
