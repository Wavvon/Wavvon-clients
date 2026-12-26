import { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { StoredAttachment } from "../StoredAttachment";
import { isAttachmentRef } from "../../utils/attachments";
import type { PostDetail, ReplyView, ReactionCount, ForumAttachment, AttachmentRef, ForumTagDef, User } from "../../types";
import { formatRelative, formatPubkey, isAllianceReadNotGranted, fileKey, SendIds } from "@wavvon/core";
import { describeForumWriteError } from "./forumErrors";
import { ForumTagPicker } from "./ForumTagPicker";
import { toggleTagSelection } from "../../utils/forumTags";
import { mergeReplies } from "../../utils/forumReplies";
import { MessageContent } from "../MessageContent";
import { AutoGrowTextarea } from "../profile/AutoGrowTextarea";
import { EmojiPicker } from "../content/EmojiPicker";
import type { ForumActions } from "./ForumView";
import { PinIcon, LockIcon, CloseIcon, ReactionAddIcon, PaperclipIcon } from "../Icons";
import { FormerMemberPillFor } from "../users/FormerMemberPill";
import { askConfirm } from "../ConfirmDialog";
import { hubErrorText } from "../../utils/hubErrorText";

const NO_MENTIONS = new Set<string>();
// Where a refusal is shown when it is not one reply's.
const AT_POST = "post";
const AT_REPLY_BOX = "reply-box";
// 5 text rows at the --leading-normal line-height (1.5 * 14px).
const COMPOSER_MIN_HEIGHT = 5 * 21;

function authorLabel(users: User[], pubkey: string): string {
  return users.find((u) => u.public_key === pubkey)?.display_name || formatPubkey(pubkey);
}

const QUICK_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🔥"];

interface Props {
  postId: string;
  channelId: string;
  publicKey: string | null;
  isAdmin: boolean;
  canManagePosts: boolean;
  actions: ForumActions;
  onBack: () => void;
  /** Set when this post lives in a read-through alliance-shared forum, not a
   * locally-owned channel -- routes the detail fetch, replies and reactions
   * through the alliance proxy. `readOnly` always disables moderation and
   * edit/delete, which have no alliance write-proxy. */
  allianceId?: string;
  /** The hub proxies removing a reaction and reacting to a reply. */
  allianceFullReactions?: boolean;
  readOnly?: boolean;
  hubUrl?: string;
  canAttach?: boolean;
  /** Channel setting (forum.md §10.1) -- block a retag-to-zero edit. */
  forumRequireTag?: boolean;
  /** Local hub roster, used to resolve `author_pubkey` to a display name
   * the same way MessageRow resolves message senders. */
  users: User[];
}

interface ReactionBarProps {
  reactions: ReactionCount[];
  onToggle: (emoji: string, me: boolean) => void;
  readOnly?: boolean;
  /** Set when this hub cannot do it: the control shows disabled, saying why. */
  addBlocked?: string;
  removeBlocked?: string;
}

function ReactionBar({ reactions, onToggle, readOnly, addBlocked, removeBlocked }: ReactionBarProps) {
  const { t } = useTranslation();
  const [pickerOpen, setPickerOpen] = useState(false);

  const shown = reactions.filter((r) => r.count > 0);

  if (readOnly) {
    if (!shown.length) return null;
    return (
      <div className="reaction-bar">
        {shown.map((r) => (
          <span key={r.emoji} className="reaction-chip">{r.emoji} {r.count}</span>
        ))}
      </div>
    );
  }

  return (
    <div className="reaction-bar">
      {shown.map((r) => {
        const blocked = r.me ? removeBlocked : addBlocked;
        return (
          <button
            key={r.emoji}
            className={`reaction-chip${r.me ? " active" : ""}`}
            onClick={() => onToggle(r.emoji, r.me)}
            disabled={!!blocked}
            title={blocked ?? (r.me ? t("forum.reaction.remove") : t("forum.reaction.add"))}
          >
            {r.emoji} {r.count}
          </button>
        );
      })}
      <div style={{ position: "relative", display: "inline-block" }}>
        <button
          className="btn-ghost reaction-add-btn"
          onClick={() => setPickerOpen((v) => !v)}
          disabled={!!addBlocked}
          title={addBlocked ?? t("forum.reaction.add")}
          aria-label={t("forum.reaction.add")}
        >
          <ReactionAddIcon size={15} />
        </button>
        {pickerOpen && (
          <div className="reaction-quick-picker">
            {QUICK_EMOJIS.map((e) => (
              <button
                key={e}
                className="btn-ghost"
                onClick={() => {
                  setPickerOpen(false);
                  const existing = reactions.find((r) => r.emoji === e);
                  onToggle(e, existing?.me ?? false);
                }}
              >
                {e}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface PendingFile {
  file: File;
  objectUrl: string;
}

function AttachmentList({ attachments, hubUrl = "" }: { attachments: (AttachmentRef | ForumAttachment)[]; hubUrl?: string }) {
  const { t } = useTranslation();
  if (!attachments.length) return null;
  return (
    <div className="forum-attachments">
      {attachments.map((a) => isAttachmentRef(a) ? (
        <StoredAttachment key={a.id} a={a} hubUrl={hubUrl} />
      ) : (
        <a
          key={a.url}
          href={a.url}
          target="_blank"
          rel="noreferrer"
          className="forum-attachment-link"
        >
          {a.name}
          <span className="muted" style={{ marginLeft: 4, fontSize: "var(--text-sm)" }}>
            {t("forum.attachment.size", { size: (a.size / 1024).toFixed(1) })}
          </span>
        </a>
      ))}
    </div>
  );
}

export function ForumPostDetail({
  postId, channelId, publicKey, isAdmin, canManagePosts, actions, onBack, allianceId, allianceFullReactions = false, readOnly,
  forumRequireTag, users, hubUrl, canAttach,
}: Props) {
  const { t } = useTranslation();
  const [post, setPost] = useState<PostDetail | null>(null);
  const [loading, setLoading] = useState(true);
  // The post could not be read, or could not be read again.
  const [error, setError] = useState<string | null>(null);
  // What was refused, shown where it was asked: the post, the reply box or a reply's id.
  const [refused, setRefused] = useState<{ at: string; text: string } | null>(null);
  const [readRefused, setReadRefused] = useState(false);
  const [ids] = useState(() => new SendIds());
  const [replyBody, setReplyBody] = useState("");
  const [replyTo, setReplyTo] = useState<string | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [editingPostBody, setEditingPostBody] = useState<string | null>(null);
  const [editingReplyId, setEditingReplyId] = useState<string | null>(null);
  const [editingReplyBody, setEditingReplyBody] = useState("");
  const [channelTags, setChannelTags] = useState<ForumTagDef[]>([]);
  // undefined = untouched -> editPost omits tagIds (unchanged, forum.md §10.2).
  const [editingTagIds, setEditingTagIds] = useState<string[] | undefined>(undefined);

  useEffect(() => {
    if (allianceId || !actions.listTags) return;
    actions.listTags(channelId).then(setChannelTags).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelId, allianceId, actions.listTags]);

  function fetchPage(after?: string) {
    return allianceId
      ? actions.getAlliancePost(allianceId, channelId, postId, after)
      : actions.getPost(channelId, postId, after);
  }

  // Re-walks as many pages as were already on screen, so a refresh after an
  // edit or a new reply does not collapse the list back to the first page.
  async function reload() {
    try {
      const shown = post?.id === postId ? post.replies.length : 0;
      const p = await fetchPage();
      while (p.reply_cursor && p.replies.length < shown) {
        const next = await fetchPage(p.reply_cursor);
        p.replies = mergeReplies(p.replies, next.replies);
        p.reply_cursor = next.reply_cursor;
      }
      setPost(p);
      setError(null);
      setReadRefused(false);
    } catch (e) {
      if (allianceId && isAllianceReadNotGranted(e)) setReadRefused(true);
      else setError(String(e));
    }
  }

  useEffect(() => {
    setLoading(true);
    reload().finally(() => {
      setLoading(false);
      // Read markers are local-only state on this hub's own channel rows --
      // an alliance-proxied channel id doesn't exist here, so skip it.
      if (!readOnly) void actions.markPostRead(channelId, postId).catch(() => undefined);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postId, channelId, allianceId]);

  function handleReplyFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files ?? []);
    if (!picked.length) return;
    const next = picked.map((f) => ({ file: f, objectUrl: URL.createObjectURL(f) }));
    setPendingFiles((prev) => [...prev, ...next]);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function removeReplyFile(objectUrl: string) {
    setPendingFiles((prev) => {
      const removed = prev.find((f) => f.objectUrl === objectUrl);
      if (removed) URL.revokeObjectURL(removed.objectUrl);
      return prev.filter((f) => f.objectUrl !== objectUrl);
    });
  }

  async function handleLoadMore() {
    if (!post?.reply_cursor) return;
    setLoadingMore(true);
    try {
      const next = await fetchPage(post.reply_cursor);
      setPost((cur) => cur && { ...cur, ...next, reply_cursor: next.reply_cursor, replies: mergeReplies(cur.replies, next.replies) });
    } catch (e) {
      setError(String(e));
    } finally {
      setLoadingMore(false);
    }
  }

  async function handleSendReply() {
    if (!post || !replyBody.trim()) return;
    setSubmitting(true);
    setRefused(null);
    try {
      await ids.send(post.id, [replyBody.trim(), replyTo, pendingFiles.map((f) => fileKey(f.file))], async (id) => {
        if (allianceId) return void (await actions.createAllianceReply(allianceId, channelId, post.id, replyBody.trim(), id, replyTo));
        // Upload every pending file before creating the reply -- a partial
        // upload failure must not leave a reply with some attachments missing.
        const attachmentIds = actions.uploadAttachment && canAttach && pendingFiles.length > 0
          ? (await Promise.all(pendingFiles.map((f) => actions.uploadAttachment!(channelId, f.file)))).map((a) => a.id)
          : undefined;
        await actions.createReply(channelId, post.id, replyBody.trim(), id, replyTo, attachmentIds);
      });
      pendingFiles.forEach((f) => URL.revokeObjectURL(f.objectUrl));
      setPendingFiles([]);
      setReplyBody("");
      setReplyTo(undefined);
      await reload();
    } catch (e) {
      setRefused({ at: AT_REPLY_BOX, text: describeForumWriteError(e, t, !!allianceId) });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSavePostEdit() {
    if (!post || editingPostBody === null) return;
    if (editingTagIds !== undefined && forumRequireTag && editingTagIds.length === 0) {
      setRefused({ at: AT_POST, text: t("forum.detail.require_tag_error") });
      return;
    }
    setRefused(null);
    try {
      await actions.editPost(channelId, post.id, post.title ?? undefined, editingPostBody, editingTagIds);
      setEditingPostBody(null);
      setEditingTagIds(undefined);
      await reload();
    } catch (e) {
      setRefused({ at: AT_POST, text: String(e) });
    }
  }

  async function handleDeletePost() {
    if (!post) return;
    if (!(await askConfirm({ title: t("forum.detail.delete_post_confirm"), confirmLabel: t("forum.detail.delete"), danger: true }))) return;
    setRefused(null);
    try {
      await actions.deletePost(channelId, post.id);
      onBack();
    } catch (e) {
      setRefused({ at: AT_POST, text: String(e) });
    }
  }

  async function handleSaveReplyEdit() {
    if (!post || !editingReplyId || !editingReplyBody.trim()) return;
    setRefused(null);
    try {
      await actions.editReply(channelId, post.id, editingReplyId, editingReplyBody.trim());
      setEditingReplyId(null);
      setEditingReplyBody("");
      await reload();
    } catch (e) {
      setRefused({ at: editingReplyId, text: String(e) });
    }
  }

  async function handleDeleteReply(replyId: string) {
    if (!post) return;
    if (!(await askConfirm({ title: t("forum.detail.delete_reply_confirm"), confirmLabel: t("forum.detail.delete"), danger: true }))) return;
    setRefused(null);
    try {
      await actions.deleteReply(channelId, post.id, replyId);
      await reload();
    } catch (e) {
      setRefused({ at: replyId, text: String(e) });
    }
  }

  async function handlePin() {
    if (!post) return;
    setRefused(null);
    try {
      await actions.pinPost(channelId, post.id, !post.is_pinned);
      await reload();
    } catch (e) {
      setRefused({ at: AT_POST, text: String(e) });
    }
  }

  async function handleLock() {
    if (!post) return;
    setRefused(null);
    try {
      await actions.lockPost(channelId, post.id, !post.is_locked);
      await reload();
    } catch (e) {
      setRefused({ at: AT_POST, text: String(e) });
    }
  }

  async function handlePostReaction(emoji: string, me: boolean) {
    if (!post) return;
    setRefused(null);
    try {
      if (allianceId) {
        await actions.reactAlliance(allianceId, channelId, post.id, null, emoji, !me);
      } else if (me) {
        await actions.removePostReaction(channelId, post.id, emoji);
      } else {
        await actions.addPostReaction(channelId, post.id, emoji);
      }
      await reload();
    } catch (e) {
      setRefused({ at: AT_POST, text: describeForumWriteError(e, t, !!allianceId) });
    }
  }

  async function handleReplyReaction(replyId: string, emoji: string, me: boolean) {
    if (!post) return;
    setRefused(null);
    try {
      if (allianceId) {
        await actions.reactAlliance(allianceId, channelId, post.id, replyId, emoji, !me);
      } else if (me) {
        await actions.removeReplyReaction(channelId, post.id, replyId, emoji);
      } else {
        await actions.addReplyReaction(channelId, post.id, replyId, emoji);
      }
      await reload();
    } catch (e) {
      setRefused({ at: replyId, text: describeForumWriteError(e, t, !!allianceId) });
    }
  }

  const canModerate = !readOnly && (isAdmin || canManagePosts);
  const hubCannotReact = allianceId && !allianceFullReactions ? t("forum.reaction.hub_cannot") : undefined;

  if (loading) return <div className="forum-detail"><p className="muted">{t("forum.detail.loading")}</p></div>;
  if (readRefused) {
    return (
      <div className="forum-detail">
        <div className="forum-detail-nav">
          <button className="btn-secondary" onClick={onBack}>{t("forum.detail.back")}</button>
        </div>
        <p className="muted">{t("forum.errors.read_not_granted")}</p>
      </div>
    );
  }
  if (!post) {
    return error && (
      <div className="forum-detail">
        <div className="forum-detail-nav">
          <button className="btn-secondary" onClick={onBack}>{t("forum.detail.back")}</button>
        </div>
        <p className="error-text" role="alert">{hubErrorText(error)}</p>
      </div>
    );
  }
  const refusedAt = (at: string) => refused?.at === at && <p className="error-text" role="alert">{hubErrorText(refused.text)}</p>;

  return (
    <div className="forum-detail">
      <div className="forum-detail-nav">
        <button className="btn-secondary" onClick={onBack}>{t("forum.detail.back")}</button>
      </div>
      {error && <p className="error-text" role="alert">{hubErrorText(error)}</p>}
      {refusedAt(AT_POST)}

      <div className="forum-post-header">
        <h1 className="forum-post-title">
          {post.is_deleted ? t("forum.detail.deleted_title") : (post.title || t("forum.detail.no_title"))}
          {post.is_pinned && <span className="forum-badge pin" title={t("forum.detail.pinned")}><PinIcon size={12} /></span>}
          {post.is_locked && <span className="forum-badge lock" title={t("forum.detail.locked")}><LockIcon size={12} /></span>}
        </h1>
        <div className="forum-post-submeta muted">
          {!post.is_deleted && post.author_pubkey && <span className="forum-post-author">{authorLabel(users, post.author_pubkey)} {!post.author_hub && <FormerMemberPillFor pubkey={post.author_pubkey} />} · </span>}
          {formatRelative(post.created_at)}
          {post.edited_at && ` ${t("forum.detail.edited_at", { when: formatRelative(post.edited_at) })}`}
          {post.author_hub && <span title={post.author_hub}> {t("forum.detail.via", { hub: formatPubkey(post.author_hub) })}</span>}
        </div>
        {!post.is_deleted && (canModerate || (!readOnly && post.author_pubkey === publicKey)) && (
          <div className="forum-post-actions">
            {canModerate && (
              <>
                <button className="btn-secondary" onClick={handlePin}>
                  {post.is_pinned ? t("forum.detail.unpin") : t("forum.detail.pin")}
                </button>
                <button className="btn-secondary" onClick={handleLock}>
                  {post.is_locked ? t("forum.detail.unlock") : t("forum.detail.lock")}
                </button>
              </>
            )}
            {!readOnly && (canModerate || post.author_pubkey === publicKey) && (
              <>
                <button
                  className="btn-secondary"
                  onClick={() => {
                    if (editingPostBody === null) {
                      setEditingPostBody(post.body ?? "");
                      setEditingTagIds(undefined);
                    } else {
                      setEditingPostBody(null);
                      setEditingTagIds(undefined);
                    }
                  }}
                >
                  {t("forum.detail.edit")}
                </button>
                <button className="btn-secondary danger" onClick={handleDeletePost}>{t("forum.detail.delete")}</button>
              </>
            )}
          </div>
        )}
      </div>

      {editingPostBody !== null ? (
        <div className="forum-edit-post">
          <AutoGrowTextarea
            className="forum-composer-textarea"
            value={editingPostBody}
            onChange={setEditingPostBody}
            minHeight={COMPOSER_MIN_HEIGHT}
          />
          {!allianceId && channelTags.length > 0 && (
            <ForumTagPicker
              tags={channelTags}
              selected={editingTagIds ?? (post.tags?.map((t) => t.id) ?? [])}
              onToggle={(id) =>
                setEditingTagIds((prev) =>
                  toggleTagSelection(prev ?? post.tags?.map((t) => t.id) ?? [], id),
                )
              }
            />
          )}
          <div className="forum-edit-actions">
            <button onClick={handleSavePostEdit}>{t("forum.detail.save")}</button>
            <button className="btn-secondary" onClick={() => { setEditingPostBody(null); setEditingTagIds(undefined); }}>{t("forum.detail.cancel")}</button>
          </div>
        </div>
      ) : (
        <div className="forum-post-body">
          {post.is_deleted ? (
            <p className="muted">{t("forum.detail.content_removed")}</p>
          ) : (
            <MessageContent content={post.body ?? ""} knownNames={NO_MENTIONS} myName={null} />
          )}
        </div>
      )}

      {!post.is_deleted && (
        <>
          <AttachmentList attachments={post.attachments ?? []} hubUrl={hubUrl} />
          <ReactionBar
            reactions={post.reactions ?? []}
            onToggle={(emoji, me) => void handlePostReaction(emoji, me)}
            removeBlocked={hubCannotReact}
          />
        </>
      )}

      <div className="forum-replies">
        <h3 className="forum-replies-title">{t("forum.detail.replies", { count: post.reply_count })}</h3>
        {post.replies.map((reply) => (
          <ForumReplyRow
            key={reply.id}
            hubUrl={hubUrl}
            reply={reply}
            replies={post.replies}
            publicKey={publicKey}
            canModerate={canModerate}
            editingId={editingReplyId}
            editingBody={editingReplyBody}
            onEditStart={(r) => { setEditingReplyId(r.id); setEditingReplyBody(r.body ?? ""); }}
            onEditSave={handleSaveReplyEdit}
            onEditCancel={() => { setEditingReplyId(null); setEditingReplyBody(""); }}
            onEditBodyChange={setEditingReplyBody}
            onDelete={handleDeleteReply}
            onReplyTo={(id) => setReplyTo(replyTo === id ? undefined : id)}
            replyingTo={replyTo}
            onReaction={(emoji, me) => void handleReplyReaction(reply.id, emoji, me)}
            reactionsBlocked={hubCannotReact}
            refused={refusedAt(reply.id)}
            readOnly={readOnly}
            users={users}
          />
        ))}
        {post.reply_cursor && (
          <button className="btn-ghost" onClick={() => void handleLoadMore()} disabled={loadingMore}>
            {t("forum.detail.load_more_replies")}
          </button>
        )}
      </div>

      {post.is_locked && !canModerate ? (
        <div className="forum-locked-banner">
          <span>{t("forum.detail.locked_banner")}</span>
        </div>
      ) : (
        <div className="forum-reply-composer">
          {replyTo && (
            <div className="forum-reply-to-hint muted">
              {t("forum.detail.replying_to")}
              <button className="btn-ghost" onClick={() => setReplyTo(undefined)} aria-label={t("forum.detail.clear_reply")} title={t("forum.detail.clear_reply")}><CloseIcon size={13} /></button>
            </div>
          )}
          <AutoGrowTextarea
            className="forum-composer-textarea"
            placeholder={t("forum.detail.reply_placeholder")}
            value={replyBody}
            onChange={setReplyBody}
            minHeight={3 * 21}
          />
          {!allianceId && canAttach && actions.uploadAttachment && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                style={{ display: "none" }}
                onChange={handleReplyFileChange}
              />
              {pendingFiles.length > 0 && (
                <ul className="forum-pending-attachments">
                  {pendingFiles.map((f) => (
                    <li key={f.objectUrl} className="forum-pending-attachment-row">
                      <span>{f.file.name}</span>
                      <button
                        type="button"
                        className="btn-ghost danger"
                        onClick={() => removeReplyFile(f.objectUrl)}
                        aria-label={t("forum.detail.remove_file", { name: f.file.name })}
                      >
                        <CloseIcon size={13} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          {refusedAt(AT_REPLY_BOX)}
          {/* One toolbar under the box, like the channel composer: tools on the
              left, the send action on the right. */}
          <div className="forum-reply-toolbar">
            <EmojiPicker buttonClassName="composer-btn" onPick={(emoji) => setReplyBody((prev) => prev + emoji)} />
            {!allianceId && canAttach && actions.uploadAttachment && (
              <button
                type="button"
                className="composer-btn"
                onClick={() => fileInputRef.current?.click()}
                aria-label={t("forum.detail.attach_file")}
                title={t("forum.detail.attach_file")}
              >
                <PaperclipIcon size={18} />
              </button>
            )}
            <button
              className="btn-primary forum-reply-send"
              onClick={handleSendReply}
              disabled={!replyBody.trim() || submitting}
            >
              {submitting ? t("forum.detail.sending") : t("forum.detail.reply")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

interface ReplyRowProps {
  hubUrl?: string;
  reply: ReplyView;
  replies: ReplyView[];
  publicKey: string | null;
  canModerate: boolean;
  editingId: string | null;
  editingBody: string;
  replyingTo: string | undefined;
  onEditStart: (r: ReplyView) => void;
  onEditSave: () => void;
  onEditCancel: () => void;
  onEditBodyChange: (v: string) => void;
  onDelete: (id: string) => void;
  onReplyTo: (id: string) => void;
  onReaction: (emoji: string, me: boolean) => void;
  /** Why this hub cannot react to replies here, if it cannot. */
  reactionsBlocked?: string;
  /** What the hub answered to the last thing tried on this reply. */
  refused?: React.ReactNode;
  readOnly?: boolean;
  users: User[];
}

function ForumReplyRow({
  reply, replies, publicKey, canModerate,
  editingId, editingBody, replyingTo,
  onEditStart, onEditSave, onEditCancel, onEditBodyChange, onDelete, onReplyTo, onReaction,
  reactionsBlocked, refused, readOnly, users, hubUrl,
}: ReplyRowProps) {
  const { t } = useTranslation();
  const quotedReply = reply.reply_to_id ? replies.find((r) => r.id === reply.reply_to_id) : null;
  const isEditing = editingId === reply.id;

  return (
    <div className={`forum-reply ${reply.is_deleted ? "deleted" : ""}`}>
      {quotedReply && !quotedReply.is_deleted && (
        <div className="forum-reply-quote muted">
          <span>↩ {quotedReply.body?.slice(0, 80)}{(quotedReply.body?.length ?? 0) > 80 ? "…" : ""}</span>
        </div>
      )}
      <div className="forum-reply-meta muted">
        {!reply.is_deleted && reply.author_pubkey && <span className="forum-post-author">{authorLabel(users, reply.author_pubkey)} {!reply.author_hub && <FormerMemberPillFor pubkey={reply.author_pubkey} />} · </span>}
        {formatRelative(reply.created_at)}
        {reply.edited_at && ` ${t("forum.detail.edited")}`}
        {reply.author_hub && <span title={reply.author_hub}> {t("forum.detail.via", { hub: formatPubkey(reply.author_hub) })}</span>}
      </div>
      {isEditing ? (
        <div className="forum-edit-reply">
          <AutoGrowTextarea
            className="forum-composer-textarea"
            value={editingBody}
            onChange={onEditBodyChange}
            minHeight={3 * 21}
          />
          <div className="forum-edit-actions">
            <button onClick={onEditSave}>{t("forum.detail.save")}</button>
            <button className="btn-secondary" onClick={onEditCancel}>{t("forum.detail.cancel")}</button>
          </div>
        </div>
      ) : (
        <div className="forum-reply-body">
          {reply.is_deleted ? (
            <p className="muted">{t("forum.detail.deleted_title")}</p>
          ) : (
            <MessageContent content={reply.body ?? ""} knownNames={NO_MENTIONS} myName={null} />
          )}
        </div>
      )}
      {!reply.is_deleted && !isEditing && (
        <>
          <AttachmentList attachments={reply.attachments ?? []} hubUrl={hubUrl} />
          <ReactionBar
            reactions={reply.reactions ?? []}
            onToggle={onReaction}
            addBlocked={reactionsBlocked}
            removeBlocked={reactionsBlocked}
          />
          <div className="forum-reply-actions">
            <button className="btn-ghost" onClick={() => onReplyTo(reply.id)}>
              {replyingTo === reply.id ? t("forum.detail.cancel_reply") : t("forum.detail.reply")}
            </button>
            {!readOnly && (canModerate || reply.author_pubkey === publicKey) && (
              <>
                <button className="btn-ghost" onClick={() => onEditStart(reply)}>{t("forum.detail.edit")}</button>
                <button className="btn-ghost danger" onClick={() => onDelete(reply.id)}>{t("forum.detail.delete")}</button>
              </>
            )}
          </div>
        </>
      )}
      {refused}
    </div>
  );
}
