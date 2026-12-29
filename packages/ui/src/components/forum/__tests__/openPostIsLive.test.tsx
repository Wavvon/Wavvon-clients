// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { expect, it } from "vitest";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import type { PostDetail } from "../../../types";
import { FORUM_CHANGED } from "../../../utils/forumChanged";
import { ForumPostDetail } from "../ForumPostDetail";
import type { ForumActions } from "../ForumView";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("an open post follows its own forum's news, and no other's", async () => {
  await initI18n("en");
  let body = "first draft";
  const post = () => ({ id: "p1", title: "T", body, author_pubkey: "ab".repeat(32), created_at: 1, reply_count: 0, replies: [], reactions: [], attachments: [] }) as unknown as PostDetail;
  const actions = { getPost: async () => post(), markPostRead: async () => {} } as unknown as ForumActions;
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => {
    root.render(<I18nextProvider i18n={i18n}><ForumPostDetail postId="p1" channelId="f1" publicKey={null} isAdmin={false} canManagePosts={false} actions={actions} onBack={() => {}} users={[]} /></I18nextProvider>);
  });
  body = "second draft";
  await act(async () => { window.dispatchEvent(new CustomEvent(FORUM_CHANGED, { detail: "f2" })); });
  expect(host.textContent).toContain("first draft");
  await act(async () => { window.dispatchEvent(new CustomEvent(FORUM_CHANGED, { detail: "f1" })); });
  expect(host.textContent).toContain("second draft");
  act(() => root.unmount());
});
