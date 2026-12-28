import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const shell = vi.hoisted(() => ({ held: {} as Record<string, string | null>, down: false, sent: [] as [string, string][] }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string, args: { key: string; value: string }) => {
    if (cmd === "synced_setting_set") { shell.sent.push([args.key, args.value]); return; }
    if (shell.down) throw new Error("no home hub answered");
    return shell.held[args.key] ?? null;
  }),
}));

const stored = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, v),
  removeItem: (k: string) => void stored.delete(k),
});

import { MENTION_PING_KEY, syncLocal, VOICE_SOUNDS_KEY } from "../useSyncedLocal";

let stop = () => {};
const open = async () => {
  const pulled = vi.fn();
  stop = syncLocal(pulled);
  await vi.advanceTimersByTimeAsync(0);
  return pulled;
};

beforeEach(() => {
  vi.useFakeTimers();
  stored.clear();
  Object.assign(shell, { held: {}, down: false, sent: [] });
});
afterEach(() => { stop(); vi.useRealTimers(); });

describe("settings synced from local storage", () => {
  it("takes what another device chose, and does not send it back", async () => {
    localStorage.setItem(MENTION_PING_KEY, "true");
    shell.held[MENTION_PING_KEY] = "false";
    const pulled = await open();
    expect(localStorage.getItem(MENTION_PING_KEY)).toBe("false");
    expect(pulled).toHaveBeenCalledExactlyOnceWith(MENTION_PING_KEY);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(shell.sent).toEqual([]);
  });

  it("sends a change made here once", async () => {
    await open();
    localStorage.setItem(VOICE_SOUNDS_KEY, "false");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(shell.sent).toEqual([[VOICE_SOUNDS_KEY, "false"]]);
  });

  it.each([false, true])("keeps and sends a change the app closed on before sending it (hub down: %s)", async (down) => {
    localStorage.setItem(VOICE_SOUNDS_KEY, "1");
    shell.held[VOICE_SOUNDS_KEY] = "1";
    await open();
    localStorage.setItem(VOICE_SOUNDS_KEY, "0");
    stop();
    shell.down = down;
    const pulled = await open();
    expect(localStorage.getItem(VOICE_SOUNDS_KEY)).toBe("0");
    expect(pulled).not.toHaveBeenCalled();
    expect(shell.sent).toEqual([[VOICE_SOUNDS_KEY, "0"]]);
  });

  it("takes another device's change made while this app was closed", async () => {
    localStorage.setItem(VOICE_SOUNDS_KEY, "1");
    shell.held[VOICE_SOUNDS_KEY] = "1";
    await open();
    stop();
    shell.held[VOICE_SOUNDS_KEY] = "0";
    await open();
    expect(localStorage.getItem(VOICE_SOUNDS_KEY)).toBe("0");
    expect(shell.sent).toEqual([]);
  });

  it("does not push an old value over the others when no home hub answered", async () => {
    localStorage.setItem(VOICE_SOUNDS_KEY, "true");
    shell.down = true;
    await open();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(shell.sent).toEqual([]);
    localStorage.setItem(VOICE_SOUNDS_KEY, "false");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(shell.sent).toEqual([[VOICE_SOUNDS_KEY, "false"]]);
  });
});
