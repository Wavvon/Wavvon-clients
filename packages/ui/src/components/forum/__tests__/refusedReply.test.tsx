// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { beforeAll, describe, expect, it } from "vitest";
import i18n, { initI18n } from "../../../../../i18n/i18n";
import type { PostDetail } from "../../../types";
import { SearchBar } from "../../layout/SearchBar";
import { ForumPostDetail } from "../ForumPostDetail";
import type { ForumActions } from "../ForumView";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const POST = { id: "p1", title: "The title", body: "The body", author_pubkey: "ab".repeat(32), created_at: 1, reply_count: 0, replies: [], reactions: [], attachments: [] } as unknown as PostDetail;

async function mount(node: React.ReactNode) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => { root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>); });
  return { host, done: () => { act(() => root.unmount()); host.remove(); } };
}

function type(el: HTMLInputElement | HTMLTextAreaElement, text: string) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, text);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("what the hub refuses", () => {
  beforeAll(async () => { await initI18n("en"); });

  async function reply() {
    const refuse = () => Promise.reject(new Error("403:Missing permission: messages.send"));
    const actions = { getPost: async () => ({ ...POST }), createReply: refuse, markPostRead: async () => {} } as unknown as ForumActions;
    const m = await mount(<ForumPostDetail postId="p1" channelId="f1" publicKey={null} isAdmin={false} canManagePosts={false} actions={actions} onBack={() => {}} users={[]} />);
    const box = () => m.host.querySelector<HTMLTextAreaElement>(".forum-reply-composer textarea")!;
    await act(async () => { type(box(), "my long answer"); });
    await act(async () => { m.host.querySelector<HTMLButtonElement>(".forum-reply-send")!.click(); });
    const seen = { post: m.host.textContent!.includes("The title"), box: box()?.value, error: m.host.querySelector(".error-text")?.textContent };
    m.done();
    return seen;
  }

  it("leaves the post and the written reply, in a forum of this hub", async () => {
    const seen = await reply();
    expect(seen).toMatchObject({ post: true, box: "my long answer" });
    expect(seen.error).toBe(i18n.t("errors.hub.missing_permission", { permission: i18n.t("hub.admin.roles.perm.messages.send") }));
  });

  it("is said before writing, when the member may not reply", async () => {
    const actions = { getPost: async () => ({ ...POST }), markPostRead: async () => {} } as unknown as ForumActions;
    const m = await mount(<ForumPostDetail postId="p1" channelId="f1" publicKey={null} isAdmin={false} canManagePosts={false} canReply={false} actions={actions} onBack={() => {}} users={[]} />);
    const box = m.host.querySelector<HTMLTextAreaElement>(".forum-reply-composer textarea")!;
    expect(box.disabled).toBe(true);
    expect(box.placeholder).toBe(i18n.t("composer.no_permission"));
    expect([...m.host.querySelectorAll<HTMLButtonElement>(".forum-reply-toolbar button")].every((b) => b.disabled)).toBe(true);
    m.done();
  });

  it("is not a search that found nothing", async () => {
    const m = await mount(<SearchBar onSearch={() => Promise.reject(new Error("500:"))} onClose={() => {}} />);
    await act(async () => { type(m.host.querySelector("input")!, "words"); await new Promise((r) => setTimeout(r, 300)); });
    expect(m.host.textContent).toContain(i18n.t("errors.hub.no_reason"));
    expect(m.host.textContent).not.toContain(i18n.t("search.no_results"));
    m.done();
  });
});
