// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useUnopenedDms } from "../useUnopenedDms";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const now = () => Math.floor(Date.now() / 1000);
const msg = (id: string, open_failed: boolean, over: { sender?: string; created_at?: number } = {}) =>
  ({ id, sender: "friend", created_at: now(), open_failed, ...over });
type Msg = ReturnType<typeof msg>;

async function mount(again: Msg[]) {
  const readAgain = vi.fn(async () => again);
  const tell = vi.fn(async () => {});
  const result = {} as { check: (conv: string, messages: Msg[]) => Promise<Msg[] | null> };
  function Probe() {
    result.check = useUnopenedDms<Msg>({ storageKey: "k", me: "me", readAgain, tell });
    return null;
  }
  await act(async () => createRoot(document.createElement("div")).render(createElement(Probe)));
  return { check: result.check, readAgain, tell };
}

describe("useUnopenedDms", () => {
  beforeEach(() => localStorage.clear());

  it("reads once more, and tells nobody when that opens the message", async () => {
    const opened = [msg("m1", false)];
    const { check, readAgain, tell } = await mount(opened);
    expect(await check("c", [msg("m1", true)])).toBe(opened);
    expect(readAgain).toHaveBeenCalledWith("c", "friend");
    expect(tell).not.toHaveBeenCalled();
  });

  it("tells the sender once about what still does not open", async () => {
    const { check, tell } = await mount([msg("m1", true), msg("m2", false)]);
    await check("c", [msg("m1", true), msg("m2", true)]);
    expect(tell).toHaveBeenCalledExactlyOnceWith("c", ["m1"]);
    await check("c", [msg("m1", true)]);
    expect(tell).toHaveBeenCalledTimes(1);
  });

  it("sends at most one notice an hour in a conversation, so two sides cannot answer each other for ever", async () => {
    const { check, tell } = await mount([msg("m1", true), msg("m2", true)]);
    await check("c", [msg("m1", true)]);
    const { check: later, tell: tellLater } = await mount([msg("m3", true)]);
    await later("c", [msg("m3", true)]);
    expect(tell).toHaveBeenCalledTimes(1);
    expect(tellLater).not.toHaveBeenCalled();
    await later("other", [msg("m3", true)]);
    expect(tellLater).toHaveBeenCalledTimes(1);
  });

  it("leaves alone our own messages and those older than a day", async () => {
    const { check, readAgain } = await mount([]);
    await check("c", [msg("m1", true, { sender: "me" }), msg("m2", true, { created_at: now() - 2 * 24 * 3600 }), msg("m3", false)]);
    expect(readAgain).not.toHaveBeenCalled();
  });

  it("tries again at the next reading when the hub did not answer", async () => {
    const { check, readAgain, tell } = await mount([msg("m1", true)]);
    readAgain.mockRejectedValueOnce(new Error("offline"));
    expect(await check("c", [msg("m1", true)])).toBeNull();
    await check("c", [msg("m1", true)]);
    expect(tell).toHaveBeenCalledTimes(1);
  });
});
