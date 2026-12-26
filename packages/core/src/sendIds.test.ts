import { afterEach, describe, expect, it, vi } from "vitest";
import { newId, SendIds } from "./sendIds";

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

  it("gives the same words sent twice in a row two ids", async () => {
    const ids = new SendIds();
    const [a, b] = await Promise.all([ids.send("c", "ok", sent), ids.send("c", "ok", sent)]);
    expect(a).not.toBe(b);
  });
});
