import { afterEach, describe, expect, it, vi } from "vitest";
import { newId, SendIds, withSent } from "./sendIds";

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const lost = async (id: string) => { throw new Error(id); };
const sent = async (id: string) => id;

afterEach(() => vi.unstubAllGlobals());

describe("newId", () => {
  it("is a v4 UUID, also on a page with no crypto.randomUUID", () => {
    expect(newId()).toMatch(V4);
    const real = crypto;
    vi.stubGlobal("crypto", { getRandomValues: (b: Uint8Array) => real.getRandomValues(b) });
    expect(newId()).toMatch(V4);
    expect(newId()).not.toBe(newId());
  });
});

describe("SendIds", () => {
  it("keeps the id while the same thing is sent again after a failure", async () => {
    const ids = new SendIds();
    await expect(ids.send("c", ["hi"], lost)).rejects.toThrow();
    const first = ids.failedId("c")!;
    await expect(ids.send("c", ["hi"], lost)).rejects.toThrow(first);
    expect(await ids.send("c", ["hi"], sent)).toBe(first);
    expect(await ids.send("c", ["hi"], sent)).not.toBe(first);
  });

  it("makes a new one for other words, another place, or an emptied box", async () => {
    const ids = new SendIds();
    await ids.send("c", "hi", lost).catch(() => {});
    const first = ids.failedId("c");
    expect(await ids.send("d", "hi", sent)).not.toBe(first);
    ids.forget("c");
    expect(await ids.send("c", "hi", sent)).not.toBe(first);
    await ids.send("c", "hi", lost).catch(() => {});
    const second = ids.failedId("c");
    expect(await ids.send("c", "hello", sent)).not.toBe(second);
    expect(ids.failedId("c")).toBeUndefined();
  });

  it("keeps the id of a box's text over a reload, for that account only", async () => {
    const stored: Record<string, string> = {};
    const of = (account: string) => ({ read: () => stored[account] ?? null, write: (v: string) => { stored[account] = v; } });
    const ids = new SendIds();
    ids.keepIn(of("a"));
    await ids.send("channel/1", ["hi"], lost, true).catch(() => {});
    await ids.send("sticker/1", "wave", lost).catch(() => {});
    const id = ids.failedId("channel/1")!;

    const reloaded = new SendIds();
    reloaded.keepIn(of("a"));
    expect(reloaded.failedId("sticker/1")).toBeUndefined();
    expect(reloaded.arrived("channel/1", "hi", [{ id }])).toBe(true);
    expect(reloaded.arrived("channel/1", "hi there", [{ id }])).toBe(false);
    expect(reloaded.arrived("channel/1", "hi", [{ id: "x" }])).toBe(false);
    expect(await reloaded.send("channel/1", ["hi"], sent, true)).toBe(id);
    expect(stored.a).toBe("{}");

    let fail: (e: Error) => void = () => {};
    const running = ids.send("channel/2", ["later"], () => new Promise<string>((_, no) => { fail = no; }), true);
    ids.keepIn(of("b"));
    fail(new Error("lost"));
    await expect(running).rejects.toThrow("lost");
    expect(ids.failedId("channel/2")).toBeUndefined();
    expect(stored.b).toBeUndefined();
  });

  it("knows a box again after a reload, when its file and its reply are gone", async () => {
    let stored: string | null = null;
    const kept = { read: () => stored, write: (v: string) => { stored = v; } };
    const ids = new SendIds();
    ids.keepIn(kept);
    await ids.send("c", ["hi ", [["a.png", 1, 2]], "m1"], lost, true).catch(() => {});
    const id = ids.failedId("c")!;
    const after = () => { const r = new SendIds(); r.keepIn({ read: () => stored, write: () => {} }); return r; };
    expect(await after().send("c", ["hi", [], undefined], sent, true)).toBe(id);
    expect(await after().send("c", ["hello", [], undefined], sent, true)).not.toBe(id);
    expect(await after().send("c", ["hi", [["b.png", 1, 2]], undefined], sent, true)).not.toBe(id);
    // Taken out of the box by hand, without a reload: that is another message.
    expect(await ids.send("c", ["hi", [], undefined], sent, true)).not.toBe(id);
  });

  it("gives the same words sent twice in a row two ids", async () => {
    const ids = new SendIds();
    const [a, b] = await Promise.all([ids.send("c", "ok", sent), ids.send("c", "ok", sent)]);
    expect(a).not.toBe(b);
  });
});

describe("withSent", () => {
  const at = (id: string, created_at: number) => ({ id, created_at });
  const list = [at("a", 1), at("b", 5), at("c", 5)];

  it("puts a new message last, also within the same second", () => {
    expect(withSent(list, at("d", 5)).map((m) => m.id)).toEqual(["a", "b", "c", "d"]);
  });
  it("puts an old one, sent again, where its time says", () => {
    expect(withSent(list, at("d", 3)).map((m) => m.id)).toEqual(["a", "d", "b", "c"]);
  });
  it("leaves the list alone when the message is there", () => {
    expect(withSent(list, at("b", 9))).toBe(list);
  });
});
