// Alliance forum writes (forum federation phase 2) reject with one of three
// codes. Matches on substring rather than an exact error body because a
// post/reply proxy failure gets wrapped by the owning-side federation client
// ("Failed to create forum post on peer: Peer returned HTTP 403 Forbidden:
// forum_remote_write_disabled").
const FORUM_WRITE_ERROR_CODES = [
  "channel_not_shared_with_caller",
  "forum_remote_write_disabled",
  "forum_remote_write_posts_disabled",
] as const;

// With alliance roles, the owning hub refuses a visitor whose roles are not
// granted the write with its ordinary missing-permission body. In a forum of
// this hub the same body means what it says.
const NOT_GRANTED = /Missing permission: (forum\.posts\.create|messages\.send)/;

export function describeForumWriteError(e: unknown, t: (key: string) => string, inAlliance: boolean): string {
  const message = String(e);
  const code = FORUM_WRITE_ERROR_CODES.find((c) => message.includes(c));
  if (code) return t(`forum.errors.${code}`);
  return inAlliance && NOT_GRANTED.test(message) ? t("forum.errors.not_granted") : message;
}
