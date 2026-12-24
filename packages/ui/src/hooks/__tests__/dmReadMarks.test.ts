// @vitest-environment happy-dom
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useDmReadMarks } from "../useDmReadMarks";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const KEY = "wavvon:acct:me:wavvon.dmReadUpTo";
const msg = (sender: string, created_at: number) => ({ sender, created_at });

type Shown = ReturnType<typeof useDmReadMarks> & { unread: Record<string, boolean> };

async function mount(lastActivity: number, newest: { sender: string; created_at: number } | null, looking = false) {
  const newestMessage = vi.fn(async () => newest);
  const conversations = [{ id: "c", created_at: 1, last_activity_at: lastActivity }];
  const result = {} as { current: Shown };
  function Probe() {
    const [unread, setUnreadDms] = useState<Record<string, boolean>>({});
    result.current = { unread, ...useDmReadMarks({ storageKey: KEY, me: "me", conversations, newestMessage, isLooking: () => looking, setUnreadDms }) };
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

  it("knows a late copy of a read message, and moves only on the other person's messages", async () => {
    const { result } = await mount(200, null);
    act(() => result.current.markRead("c", [msg("peer", 250), msg("me", 400)]));
    expect(result.current.isRead("c", 250)).toBe(true);
    expect(result.current.isRead("c", 251)).toBe(false);
    act(() => result.current.markRead("c", [msg("peer", 210)]));
    expect(result.current.isRead("c", 250)).toBe(true);
  });
});
