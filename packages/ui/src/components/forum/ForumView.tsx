import { useState } from "react";
import type { PostDetail, PostListResponse, ForumTagDef, AttachmentRef, User } from "../../types";
import { ForumComposer } from "./ForumComposer";
import { ForumPostDetail } from "./ForumPostDetail";
import { ForumPostList } from "./ForumPostList";

/** Data-access surface for the forum area, supplied by the app so this
 * package stays platform-free -- desktop wires these to invoke(), web wires
 * them to its SDK-based platform layer. Every op takes
 * channelId (the hub's REST routes are channel-scoped) even where the
 * caller already knows it locally, so a single consistent shape works for
 * both platforms. */
export interface ForumActions {
  listPosts: (channelId: string, cursor?: string, tagId?: string) => Promise<PostListResponse>;
  /** `after` is the previous page's `reply_cursor`. */
  getPost: (channelId: string, postId: string, after?: string) => Promise<PostDetail>;
  createPost: (
    channelId: string,
    title: string,
    body: string,
    id: string,
    tagIds?: string[],
    attachmentIds?: string[],
  ) => Promise<{ id: string }>;
  createReply: (
    channelId: string,
    postId: string,
    body: string,
    id: string,
    replyToId?: string,
    attachmentIds?: string[],
  ) => Promise<{ id: string }>;
  /** Uploads a single file to the channel's attachment storage before post
   * creation; ForumComposer hides the attach UI when this is absent. */
  uploadAttachment?: (channelId: string, file: File) => Promise<AttachmentRef>;
  /** `tagIds` omitted means "unchanged" (the omitted-vs-null trap, CLAUDE.md)
   * -- only pass it when the user actually touched the tag picker. */
  editPost: (
    channelId: string,
    postId: string,
    title: string | undefined,
    body: string,
    tagIds?: string[],
  ) => Promise<void>;
  deletePost: (channelId: string, postId: string) => Promise<void>;
  /** Tag definitions for the channel (forum.md §10.2). */
  listTags?: (channelId: string) => Promise<ForumTagDef[]>;
  createTag?: (channelId: string, label: string, color?: string | null, position?: number) => Promise<ForumTagDef>;
  editTag?: (
    tagId: string,
    updates: { label?: string; color?: string | null; position?: number },
  ) => Promise<ForumTagDef>;
  deleteTag?: (tagId: string) => Promise<void>;
  editReply: (channelId: string, postId: string, replyId: string, body: string) => Promise<void>;
  deleteReply: (channelId: string, postId: string, replyId: string) => Promise<void>;
  pinPost: (channelId: string, postId: string, pin: boolean) => Promise<void>;
  lockPost: (channelId: string, postId: string, lock: boolean) => Promise<void>;
  markPostRead: (channelId: string, postId: string) => Promise<void>;
  addPostReaction: (channelId: string, postId: string, emoji: string) => Promise<void>;
  removePostReaction: (channelId: string, postId: string, emoji: string) => Promise<void>;
  addReplyReaction: (channelId: string, postId: string, replyId: string, emoji: string) => Promise<void>;
  removeReplyReaction: (channelId: string, postId: string, replyId: string, emoji: string) => Promise<void>;
}

interface Props {
  channelId: string;
  /** Shown in the forum's header, as a text channel shows its own. */
  channelName?: string;
  channelDescription?: string | null;
  /** Whether the reader holds a permission in this channel. */
  can: (permission: string) => boolean;
  myPubkey: string | null;
  isAdmin: boolean;
  actions: ForumActions;
  /** Forum channel setting (forum.md §10.1) -- block a post/edit with no
   * tags when true. */
  forumRequireTag?: boolean;
  /** Local hub roster, used to resolve post/reply `author_pubkey` to a
   * display name the same way MessageRow resolves message senders. */
  users: User[];
  /** The hub holding the posts; stored attachment URLs are relative to it. */
  hubUrl?: string;
  /** The hub advertises `attachments.stored`: show the attach controls. */
  canAttach?: boolean;
}

export function ForumView({ channelId, channelName, channelDescription, can, myPubkey, isAdmin, actions, forumRequireTag, users, hubUrl, canAttach }: Props) {
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const canCreatePost = can("forum.posts.create");
  const canManagePosts = can("forum.posts.manage");

  return (
    <div className="forum-area">
      {composing ? (
        <ForumComposer
          channelId={channelId}
          forumRequireTag={forumRequireTag}
          showNoTagsHint={isAdmin}
          canAttach={canAttach}
          actions={actions}
          onCreated={(postId) => { setComposing(false); setSelectedPostId(postId); }}
          onCancel={() => setComposing(false)}
        />
      ) : selectedPostId ? (
        <ForumPostDetail
          postId={selectedPostId}
          channelId={channelId}
          publicKey={myPubkey}
          isAdmin={isAdmin}
          canManagePosts={canManagePosts}
          canReply={can("messages.send")}
          forumRequireTag={forumRequireTag}
          actions={actions}
          users={users}
          hubUrl={hubUrl}
          canAttach={canAttach}
          onBack={() => setSelectedPostId(null)}
        />
      ) : (
        <ForumPostList
          channelId={channelId}
          channelName={channelName}
          channelDescription={channelDescription}
          canCreatePost={canCreatePost}
          publicKey={myPubkey}
          actions={actions}
          users={users}
          onOpenPost={(post) => setSelectedPostId(post.id)}
          onNewPost={() => setComposing(true)}
        />
      )}
    </div>
  );
}
