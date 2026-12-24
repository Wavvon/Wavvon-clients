// @vitest-environment happy-dom
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useDmReadMarks } from "../useDmReadMarks";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const KEY = "wavvon:acct:me:wavvon.dmReadUpTo";
const msg = (sender: string, created_at: number, id = `${sender}-${created_at}`) => ({ id, sender, created_at });

type Shown = ReturnType<typeof useDmReadMarks> & { unread: Record<string, boolean> };

async function mount(lastActivity: number, newest: ReturnType<typeof msg> | ReturnType<typeof msg>[] | null, looking = false) {
  const newestMessage = vi.fn(async () => [newest ?? []].flat());
  const conversations = [{ id: "c", created_at: 1, last_activity_at: lastActivity }];
  const result = {} as { current: Shown };
  function Probe() {
    const [unread, setUnreadDms] = useState<Record<string, boolean>>({});
    result.current = { unread, ...useDmReadMarks({ storageKey: KEY, me: "me", conversations, newestMessages: newestMessage, isLooking: () => looking, setUnreadDms }) };
    return null;
  }
  await act(async () => createRoot(document.createElement("div")).render(createElement(Probe)));
  return { result, newestMessage };
}

describe("useDmReadMarks", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(KEY, JSON.stringify({ since: 100, read: { c: 200 } }));
  });

  it("shows a message that came while the app was closed as unread", async () => {
    const { result } = await mount(300, msg("peer", 300));
    expect(result.current.unread).toEqual({ c: true });
  });

  it("leaves alone a conversation read up to its last activity", async () => {
    const { newestMessage } = await mount(200, msg("peer", 200));
    expect(newestMessage).not.toHaveBeenCalled();
  });

  it("does not count our own message, nor the conversation on screen", async () => {
    const own = await mount(300, msg("me", 300));
    const open = await mount(300, msg("peer", 300), true);
    expect(open.newestMessage).toHaveBeenCalled();
    expect(own.result.current.unread).toEqual({});
    expect(open.result.current.unread).toEqual({});
  });

  it("counts nothing older than the first launch that keeps marks", async () => {
    localStorage.clear();
    const { newestMessage } = await mount(300, msg("peer", 300));
    expect(newestMessage).not.toHaveBeenCalled();
  });

  it("knows a late copy of a read message", async () => {
    const { result } = await mount(200, null);
    act(() => result.current.markRead("c", [msg("peer", 250)]));
    act(() => result.current.received("c", 250, "peer-250"));
    expect(result.current.unread).toEqual({});
  });

  it("shows a message never seen that comes after a newer one was read, also at the next launch", async () => {
    const { result } = await mount(200, null);
    act(() => result.current.markRead("c", [msg("peer", 250)]));
    act(() => result.current.received("c", 240, "peer-240"));
    expect(result.current.unread).toEqual({ c: true });

    const next = await mount(250, null);
    expect(next.result.current.unread).toEqual({ c: true });
    act(() => next.result.current.markRead("c", [msg("peer", 240), msg("peer", 250)]));
    expect(next.result.current.unread).toEqual({});
    expect((await mount(250, null)).result.current.unread).toEqual({});
  });

  it("shows at launch a message never seen that is older than the last one read", async () => {
    const now = Math.floor(Date.now() / 1000);
    const read = [msg("peer", now - 20), msg("me", now - 10)];
    const { result } = await mount(200, null);
    act(() => result.current.markRead("c", read));
    expect((await mount(now - 10, read)).result.current.unread).toEqual({});
    expect((await mount(now - 10, [msg("peer", now - 30), ...read])).result.current.unread).toEqual({ c: true });
  });

  it("counts nothing before an answer sent from another device", async () => {
    const now = Math.floor(Date.now() / 1000);
    const { result } = await mount(200, null);
    act(() => result.current.markRead("c", [msg("peer", now - 30)]));
    const elsewhere = [msg("peer", now - 30), msg("peer", now - 20), msg("me", now - 10)];
    expect((await mount(now - 10, elsewhere)).result.current.unread).toEqual({});
    expect((await mount(now - 5, [...elsewhere, msg("peer", now - 5)])).result.current.unread).toEqual({ c: true });
  });

  it("takes the badge away once another device has answered", async () => {
    const now = Math.floor(Date.now() / 1000);
    const { result } = await mount(200, null);
    act(() => result.current.markRead("c", [msg("peer", now - 30)]));
    act(() => result.current.received("c", now - 20, `peer-${now - 20}`));
    expect(result.current.unread).toEqual({ c: true });
    const answered = [msg("peer", now - 30), msg("peer", now - 20), msg("me", now - 10)];
    expect((await mount(now - 10, answered)).result.current.unread).toEqual({});
  });

  it("marks a conversation with an undelivered message of ours until it is opened, also at the next launch", async () => {
    const now = Math.floor(Date.now() / 1000);
    const failed = { ...msg("me", now - 10), delivery_failed: true };
    const { result } = await mount(now - 10, failed);
    expect(result.current.unread).toEqual({ c: true });
    act(() => result.current.markRead("c", [failed]));
    expect(result.current.unread).toEqual({});
    expect((await mount(now - 10, failed)).result.current.unread).toEqual({});
    act(() => result.current.undelivered("c"));
    expect(result.current.unread).toEqual({ c: true });
    const open = await mount(200, null, true);
    act(() => open.result.current.undelivered("c"));
    expect(open.result.current.unread).toEqual({});
  });

  it("takes the badge away when another device answers in the same second", async () => {
    const now = Math.floor(Date.now() / 1000);
    localStorage.setItem(KEY, JSON.stringify({ since: 100, read: { c: now - 30 }, seen: { c: [] } }));
    const log = [msg("peer", now)];
    const result = {} as { current: Shown; list: () => void };
    function Probe() {
      const [unread, setUnreadDms] = useState<Record<string, boolean>>({});
      const [conversations, setConversations] = useState([{ id: "c", created_at: 1, last_activity_at: now }]);
      result.list = () => setConversations((prev) => [...prev]);
      result.current = { unread, ...useDmReadMarks({ storageKey: KEY, me: "me", conversations, newestMessages: async () => [...log], isLooking: () => false, setUnreadDms }) };
      return null;
    }
    await act(async () => createRoot(document.createElement("div")).render(createElement(Probe)));
    expect(result.current.unread).toEqual({ c: true });
    log.push(msg("me", now));
    await act(async () => { result.current.askAgain("c"); result.list(); });
    expect(result.current.unread).toEqual({});
  });

  it("does not take the notice this app sent about an unopened message for an answer", async () => {
    const now = Math.floor(Date.now() / 1000);
    const log = [msg("peer", now - 20), msg("peer", now - 10), { ...msg("me", now - 5), unopened: [`peer-${now - 10}`] }];
    for (const seen of [undefined, { c: ["earlier"] }]) {
      localStorage.setItem(KEY, JSON.stringify({ since: 100, read: {}, seen }));
      expect((await mount(now - 5, log)).result.current.unread).toEqual({ c: true });
      expect((await mount(now - 5, log)).result.current.unread).toEqual({ c: true });
    }
  });

  it("takes the badge away when the conversation is read in another tab", async () => {
    const { result } = await mount(300, msg("peer", 300));
    expect(result.current.unread).toEqual({ c: true });
    const changed = () => act(() => { window.dispatchEvent(new StorageEvent("storage", { key: KEY })); });
    changed();
    expect(result.current.unread).toEqual({ c: true });
    localStorage.setItem(KEY, JSON.stringify({ since: 100, read: { c: 300 }, unread: {} }));
    changed();
    expect(result.current.unread).toEqual({});
  });

  it("goes by the time with a hub that sends no message id, and only on the other person's messages", async () => {
    const { result } = await mount(200, null);
    act(() => result.current.markRead("c", [msg("peer", 250), msg("me", 400)]));
    act(() => result.current.received("c", 250));
    expect(result.current.unread).toEqual({});
    act(() => result.current.received("c", 251));
    expect(result.current.unread).toEqual({ c: true });
  });
});
