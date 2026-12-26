import { forumPage, FORUM_PAGE_SIZE } from "@wavvon/ui";
import { hubCall } from "../http";
import type { PostListResponse, PostSummary, PostDetail, ReplyView, ForumTagDef } from "../../types";

export async function forumListPosts(channelId: string, cursor?: string, tagId?: string): Promise<PostListResponse> {
  const posts = await hubCall((rest) =>
    rest.GET("/channels/{channel_id}/posts", {
      params: {
        path: { channel_id: channelId },
        query: { limit: FORUM_PAGE_SIZE, cursor: cursor || undefined, tag: tagId || undefined },
      },
    }),
  );
  return forumPage(posts as unknown as PostSummary[]);
}

export async function forumGetPost(channelId: string, postId: string, after?: string): Promise<PostDetail> {
  return (await hubCall((rest) =>
    rest.GET("/channels/{channel_id}/posts/{post_id}", {
      params: { path: { channel_id: channelId, post_id: postId }, query: after ? { after } : undefined },
    }),
  )) as unknown as PostDetail;
}

export async function forumCreatePost(
  channelId: string,
  title: string,
  body: string,
  id: string,
  tagIds?: string[],
  attachmentIds?: string[],
): Promise<{ id: string }> {
  return (await hubCall((rest) =>
    rest.POST("/channels/{channel_id}/posts", {
      params: { path: { channel_id: channelId } },
      body: { id, title, body, tag_ids: tagIds, attachment_ids: attachmentIds },
    }),
  )) as { id: string };
}

// tagIds omitted means "unchanged" (forum.md §10.2 -- the omitted-vs-null
// trap, CLAUDE.md); only pass it when the caller actually touched the picker.
export async function forumEditPost(
  channelId: string,
  postId: string,
  title?: string,
  body?: string,
  tagIds?: string[],
): Promise<void> {
  await hubCall((rest) =>
    rest.PATCH("/channels/{channel_id}/posts/{post_id}", {
      params: { path: { channel_id: channelId, post_id: postId } },
      body: { title, body, ...(tagIds !== undefined ? { tag_ids: tagIds } : {}) },
    }),
  );
}

export async function forumListTags(channelId: string): Promise<ForumTagDef[]> {
  return (await hubCall((rest) =>
    rest.GET("/channels/{channel_id}/tags", { params: { path: { channel_id: channelId } } }),
  )) as unknown as ForumTagDef[];
}

export async function forumCreateTag(
  channelId: string,
  label: string,
  color?: string | null,
  position?: number,
): Promise<ForumTagDef> {
  return (await hubCall((rest) =>
    rest.POST("/channels/{channel_id}/tags", {
      params: { path: { channel_id: channelId } },
      body: { label, color, position },
    }),
  )) as unknown as ForumTagDef;
}

export async function forumEditTag(
  tagId: string,
  updates: { label?: string; color?: string | null; position?: number },
): Promise<ForumTagDef> {
  return (await hubCall((rest) =>
    rest.PATCH("/tags/{tag_id}", { params: { path: { tag_id: tagId } }, body: updates }),
  )) as unknown as ForumTagDef;
}

export async function forumDeleteTag(tagId: string): Promise<void> {
  await hubCall((rest) => rest.DELETE("/tags/{tag_id}", { params: { path: { tag_id: tagId } } }));
}

export async function forumDeletePost(channelId: string, postId: string): Promise<void> {
  await hubCall((rest) =>
    rest.DELETE("/channels/{channel_id}/posts/{post_id}", {
      params: { path: { channel_id: channelId, post_id: postId } },
    }),
  );
}

export async function forumCreateReply(
  channelId: string,
  postId: string,
  body: string,
  id: string,
  replyToId?: string,
  attachmentIds?: string[],
): Promise<{ id: string }> {
  return (await hubCall((rest) =>
    rest.POST("/channels/{channel_id}/posts/{post_id}/replies", {
      params: { path: { channel_id: channelId, post_id: postId } },
      body: { id, body, reply_to_id: replyToId, attachment_ids: attachmentIds },
    }),
  )) as { id: string };
}

export async function forumEditReply(channelId: string, postId: string, replyId: string, body: string): Promise<void> {
  await hubCall((rest) =>
    rest.PATCH("/channels/{channel_id}/posts/{post_id}/replies/{reply_id}", {
      params: { path: { channel_id: channelId, post_id: postId, reply_id: replyId } },
      body: { body },
    }),
  );
}

export async function forumDeleteReply(channelId: string, postId: string, replyId: string): Promise<void> {
  await hubCall((rest) =>
    rest.DELETE("/channels/{channel_id}/posts/{post_id}/replies/{reply_id}", {
      params: { path: { channel_id: channelId, post_id: postId, reply_id: replyId } },
    }),
  );
}

export async function forumPinPost(channelId: string, postId: string, pin: boolean): Promise<void> {
  const params = { path: { channel_id: channelId, post_id: postId } };
  await hubCall((rest) =>
    pin
      ? rest.POST("/channels/{channel_id}/posts/{post_id}/pin", { params })
      : rest.DELETE("/channels/{channel_id}/posts/{post_id}/pin", { params }),
  );
}

export async function forumLockPost(channelId: string, postId: string, lock: boolean): Promise<void> {
  const params = { path: { channel_id: channelId, post_id: postId } };
  await hubCall((rest) =>
    lock
      ? rest.POST("/channels/{channel_id}/posts/{post_id}/lock", { params })
      : rest.DELETE("/channels/{channel_id}/posts/{post_id}/lock", { params }),
  );
}

export async function markPostRead(channelId: string, postId: string): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/channels/{channel_id}/posts/{post_id}/read", {
      params: { path: { channel_id: channelId, post_id: postId } },
    }),
  );
}

export async function forumAddPostReaction(channelId: string, postId: string, emoji: string): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/channels/{channel_id}/posts/{post_id}/reactions", {
      params: { path: { channel_id: channelId, post_id: postId } },
      body: { emoji },
    }),
  );
}

export async function forumRemovePostReaction(channelId: string, postId: string, emoji: string): Promise<void> {
  await hubCall((rest) =>
    rest.DELETE("/channels/{channel_id}/posts/{post_id}/reactions/{emoji}", {
      params: { path: { channel_id: channelId, post_id: postId, emoji } },
    }),
  );
}

export async function forumAddReplyReaction(
  channelId: string,
  postId: string,
  replyId: string,
  emoji: string,
): Promise<void> {
  await hubCall((rest) =>
    rest.POST("/channels/{channel_id}/posts/{post_id}/replies/{reply_id}/reactions", {
      params: { path: { channel_id: channelId, post_id: postId, reply_id: replyId } },
      body: { emoji },
    }),
  );
}

export async function forumRemoveReplyReaction(
  channelId: string,
  postId: string,
  replyId: string,
  emoji: string,
): Promise<void> {
  await hubCall((rest) =>
    rest.DELETE("/channels/{channel_id}/posts/{post_id}/replies/{reply_id}/reactions/{emoji}", {
      params: { path: { channel_id: channelId, post_id: postId, reply_id: replyId, emoji } },
    }),
  );
}

export async function getAllianceChannelPosts(
  allianceId: string,
  channelId: string,
  cursor?: string,
  tagId?: string,
): Promise<PostListResponse> {
  const posts = await hubCall((rest) =>
    rest.GET("/alliances/{alliance_id}/channels/{channel_id}/posts", {
      params: {
        path: { alliance_id: allianceId, channel_id: channelId },
        query: { limit: FORUM_PAGE_SIZE, cursor: cursor || undefined, tag: tagId || undefined },
      },
    }),
  );
  return forumPage(posts as unknown as PostSummary[]);
}

export async function getAllianceChannelPost(
  allianceId: string,
  channelId: string,
  postId: string,
  after?: string,
): Promise<PostDetail> {
  return (await hubCall((rest) =>
    rest.GET("/alliances/{alliance_id}/channels/{channel_id}/posts/{post_id}", {
      params: {
        path: { alliance_id: allianceId, channel_id: channelId, post_id: postId },
        query: after ? { after } : undefined,
      },
    }),
  )) as unknown as PostDetail;
}

// Requester-side alliance forum writes (forum federation phase 2). A
// locally-owned channel_id is served straight from the caller's own
// permissions on this hub; a peer-owned one is proxied over federation and
// gated by what that channel grants the caller's alliance roles (an owning
// hub without `alliance.roles` still answers with the per-share policy codes
// below).

export async function createAllianceChannelPost(
  allianceId: string,
  channelId: string,
  title: string,
  body: string,
  id: string,
): Promise<{ id: string }> {
  return (await hubCall((rest) =>
    rest.POST("/alliances/{alliance_id}/channels/{channel_id}/posts", {
      params: { path: { alliance_id: allianceId, channel_id: channelId } },
      body: { id, title, body },
    }),
  )) as { id: string };
}

export async function createAllianceChannelReply(
  allianceId: string,
  channelId: string,
  postId: string,
  body: string,
  id: string,
  replyToId?: string,
): Promise<ReplyView> {
  return (await hubCall((rest) =>
    rest.POST("/alliances/{alliance_id}/channels/{channel_id}/posts/{post_id}/replies", {
      params: { path: { alliance_id: allianceId, channel_id: channelId, post_id: postId } },
      body: { id, body, reply_to_id: replyToId },
    }),
  )) as unknown as ReplyView;
}

/** Adds (`add`) or takes back a reaction on a post, or on one of its replies,
 *  in an alliance-shared forum. Removal and replies need the hub's
 *  `alliance.forumreactions`. */
export async function reactAllianceForum(
  allianceId: string,
  channelId: string,
  postId: string,
  replyId: string | null,
  emoji: string,
  add: boolean,
): Promise<void> {
  const path = { alliance_id: allianceId, channel_id: channelId, post_id: postId };
  await hubCall((rest) => {
    if (replyId) {
      const withReply = { ...path, reply_id: replyId };
      return add
        ? rest.POST("/alliances/{alliance_id}/channels/{channel_id}/posts/{post_id}/replies/{reply_id}/reactions", {
            params: { path: withReply },
            body: { emoji },
          })
        : rest.DELETE(
            "/alliances/{alliance_id}/channels/{channel_id}/posts/{post_id}/replies/{reply_id}/reactions/{emoji}",
            { params: { path: { ...withReply, emoji } } },
          );
    }
    return add
      ? rest.POST("/alliances/{alliance_id}/channels/{channel_id}/posts/{post_id}/reactions", {
          params: { path },
          body: { emoji },
        })
      : rest.DELETE("/alliances/{alliance_id}/channels/{channel_id}/posts/{post_id}/reactions/{emoji}", {
          params: { path: { ...path, emoji } },
        });
  });
}

const FORUM_WRITE_ERROR_CODES = [
  "channel_not_shared_with_caller",
  "forum_remote_write_disabled",
  "forum_remote_write_posts_disabled",
] as const;

export type AllianceForumWriteErrorCode = (typeof FORUM_WRITE_ERROR_CODES)[number];

// The local-owner path (post_alliance_forum_post et al. delegating to the
// normal handler) never returns these codes; only the peer-proxy path does.
// A post/reply proxy failure additionally gets wrapped in a 502 by the
// owning-side federation client ("Failed to create forum post on peer:
// Peer returned HTTP 403 Forbidden: forum_remote_write_disabled"), so this
// matches on substring rather than an exact 403 + exact body.
export function allianceForumWriteErrorCode(message: string): AllianceForumWriteErrorCode | null {
  return FORUM_WRITE_ERROR_CODES.find((code) => message.includes(code)) ?? null;
}
