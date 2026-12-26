import { useState } from "react";
import type { PostDetail, PostListResponse, ReplyView, ForumTagDef, AttachmentRef, User } from "../../types";
import { ForumComposer } from "./ForumComposer";
import { ForumPostDetail } from "./ForumPostDetail";
import { ForumPostList } from "./ForumPostList";

/** Set when rendering an alliance-shared forum channel read through from
 * another hub (forum.md §9). What a visitor may write there is the owning
 * hub's channel permissions for its alliance roles, which this client cannot
 * read: posting and replying are offered, and the owning hub's refusal is
 * shown as such. Moderation (pin/lock/edit/delete) stays disabled. */
export interface ForumAllianceContext {
  allianceId: string;
  allianceName: string;
  hubName: string;
  /** This hub proxies taking a reaction back and reacting to a reply
   *  (`alliance.forumreactions`); without it only adding to a post works. */
  fullReactions?: boolean;
}

/** Data-access surface for the forum area, supplied by the app so this
 * package stays platform-free -- desktop wires these to invoke(), web wires
 * them to its SDK-based platform layer. Every non-alliance op takes
 * channelId (the hub's REST routes are channel-scoped) even where the
 * caller already knows it locally, so a single consistent shape works for
 * both platforms. */
export interface ForumActions {
  listPosts: (channelId: string, cursor?: string, tagId?: string) => Promise<PostListResponse>;
  listAlliancePosts: (allianceId: string, channelId: string, cursor?: string, tagId?: string) => Promise<PostListResponse>;
  /** `after` is the previous page's `reply_cursor`. */
  getPost: (channelId: string, postId: string, after?: string) => Promise<PostDetail>;
  getAlliancePost: (allianceId: string, channelId: string, postId: string, after?: string) => Promise<PostDetail>;
  createPost: (
    channelId: string,
    title: string,
    body: string,
    id: string,
    tagIds?: string[],
    attachmentIds?: string[],
  ) => Promise<{ id: string }>;
  createAlliancePost: (allianceId: string, channelId: string, title: string, body: string, id: string) => Promise<{ id: string }>;
  createReply: (
    channelId: string,
    postId: string,
    body: string,
    id: string,
    replyToId?: string,
    attachmentIds?: string[],
  ) => Promise<{ id: string }>;
  /** Uploads a single file to the channel's attachment storage before post
   * creation; unset where no upload endpoint is wired
   * (the alliance write-proxy) -- ForumComposer hides the
   * attach UI entirely when this is absent. */
  uploadAttachment?: (channelId: string, file: File) => Promise<AttachmentRef>;
  createAllianceReply: (
    allianceId: string,
    channelId: string,
    postId: string,
    body: string,
    id: string,
    replyToId?: string,
  ) => Promise<ReplyView>;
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
  /** Tag definitions for the channel (forum.md §10.2); unset for alliance
   * read-through forums, which have no tag-definitions proxy in v1. */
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
  /** Alliance forum reactions, through this hub's proxy. Adding to a post
   *  works on every hub; removing and replies need `allianceForumReactions`. */
  reactAlliance: (
    allianceId: string, channelId: string, postId: string, replyId: string | null, emoji: string, add: boolean,
  ) => Promise<void>;
}

interface Props {
  channelId: string;
  /** Shown in the forum's header, as a text channel shows its own. */
  channelName?: string;
  channelDescription?: string | null;
  myRoles: Array<{ permissions: string[] }>;
  myPubkey: string | null;
  isAdmin: boolean;
  actions: ForumActions;
  allianceContext?: ForumAllianceContext;
  /** Forum channel setting (forum.md §10.1) -- block a post/edit with no
   * tags when true. Alliance-proxied channels never set this (§10.4: remote
   * writes don't carry tags). */
  forumRequireTag?: boolean;
  /** Local hub roster, used to resolve post/reply `author_pubkey` to a
   * display name the same way MessageRow resolves message senders. Alliance
   * post authors live on another hub and won't be found here -- falls back
   * to the formatted pubkey, same as an unknown local user would. */
  users: User[];
  /** The hub holding the posts; stored attachment URLs are relative to it. */
  hubUrl?: string;
  /** The hub advertises `attachments.stored`: show the attach controls. */
  canAttach?: boolean;
}

export function ForumView({ channelId, channelName, channelDescription, myRoles, myPubkey, isAdmin, actions, allianceContext, forumRequireTag, users, hubUrl, canAttach }: Props) {
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  // `alliance` gates moderation/edit/delete, which never have a write-proxy.
  const alliance = !!allianceContext;
  const canCreatePost = alliance || myRoles.some((r) => r.permissions.some((p) => p === "forum.posts.create"));
  const canManagePosts = !alliance && myRoles.some((r) =>
    r.permissions.some((p) => p === "forum.posts.manage")
  );

  return (
    <div className="forum-area">
      {allianceContext && (
        <p className="channel-description">
          🤝 {allianceContext.allianceName} · hosted on {allianceContext.hubName}
        </p>
      )}
      {composing ? (
        <ForumComposer
          channelId={channelId}
          allianceId={allianceContext?.allianceId}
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
          allianceId={allianceContext?.allianceId}
          allianceFullReactions={allianceContext?.fullReactions ?? false}
          readOnly={alliance}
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
          allianceId={allianceContext?.allianceId}
          actions={actions}
          users={users}
          onOpenPost={(post) => setSelectedPostId(post.id)}
          onNewPost={() => setComposing(true)}
        />
      )}
    </div>
  );
}
