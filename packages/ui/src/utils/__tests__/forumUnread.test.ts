import { expect, it } from "vitest";
import { forumUnread } from "../forumChanged";

const at = { mode: "all" as const, me: "me", inActiveChannel: false, dnd: false };

it("lights the mark for what others write in a forum that is not on screen", () => {
  expect(forumUnread({ type: "post_created", author_pubkey: "ada" }, at)).toBe(true);
  expect(forumUnread({ type: "reply_created", author_pubkey: "ada" }, at)).toBe(true);
  expect(forumUnread({ type: "reply_created", author_pubkey: "me" }, at)).toBe(false);
  expect(forumUnread({ type: "post_created", author_pubkey: "ada" }, { ...at, inActiveChannel: true })).toBe(false);
  expect(forumUnread({ type: "post_created", author_pubkey: "ada" }, { ...at, mode: "silent" })).toBe(false);
  expect(forumUnread({ type: "post_updated" }, at)).toBe(false);
  expect(forumUnread(undefined, at)).toBe(false);
});
