import { beforeEach, describe, expect, it, vi } from "vitest";
import { decodeDmPlaintext, drOpen, drSeal, encodeDmPlaintext, type DrSession } from "@wavvon/sdk";

// Two sessions as the pre-SDK web client left them in localStorage after a
// message each way (made with the old @wavvon/core encryptDmDr/decryptDmDr).
// The SDK has to carry them on without a migration.
const CONV = "conv-fixture";
const OLD_SESSION_A = {"rk":"c5cdf44b97f50011ef7a7d2b05ce10cc0fb0c9e3643dfd7654a83904bd11f642","cks":"4f4736ecad7375dffea213460bbb811113268027badcb41347c38ffaf5b43ea8","ckr":"85e44f7affd06e3d1eec034ec532eeaa9ac90d9453e40d47ada2135f1bf15b43","ns":0,"nr":1,"pn":1,"dhsPriv":"38c0b30cb015fc1900461840cb6ae5f6c150dfd6c2704dbb2c492d55c48da173","dhsPub":"3c583b62e918e5377b4feaae2e719890b3ae68988140bf9df03e655deae8774b","dhr":"061db0ef310d7a376ef97ec4e88a914bd4535a0104c3c96aae73963b922dad45","mkskipped":{}};
const OLD_SESSION_B = {"rk":"f998720cbf597cb14e4e0fc190b5833d0caa07e88e7cd35af5b2a8d97f6dfb8e","cks":"85e44f7affd06e3d1eec034ec532eeaa9ac90d9453e40d47ada2135f1bf15b43","ckr":"0ef78405b35b6f86d8cc9190a1dc2ec855314812455ed8beb1d2bfbaddc9a492","ns":1,"nr":1,"pn":0,"dhsPriv":"80d5ebe8fbd55673172ddac614a8f0e1c3433b8399f9b52bb95d13f767f16051","dhsPub":"061db0ef310d7a376ef97ec4e88a914bd4535a0104c3c96aae73963b922dad45","dhr":"794196c432e0da5c44fe2c6b86b56f66f109fb64105d7849ef95691162a30d30","mkskipped":{}};

const local = new Map<string, string>();
const attachments = new Map<string, unknown>();

vi.stubGlobal("localStorage", {
  getItem: (k: string) => local.get(k) ?? null,
  setItem: (k: string, v: string) => void local.set(k, v),
  removeItem: (k: string) => void local.delete(k),
});

vi.mock("../../identity/store", () => ({
  getActiveAccountId: () => "acct",
  loadOwnDmAttachments: async (id: string) => attachments.get(id),
  saveOwnDmAttachments: async (id: string, a: unknown) => void attachments.set(id, a),
}));

import { createDmStore } from "../dmStore";

const ls = (k: string) => `wavvon:acct:acct:${k}`;

beforeEach(() => {
  local.clear();
  attachments.clear();
});

function open(session: DrSession, env: { dh: string; index: number; prev: number; ct: Uint8Array }) {
  return decodeDmPlaintext(drOpen(session, env.dh, env.index, env.prev, env.ct).plaintext).content;
}

describe("the SDK store over the web client's own keys", () => {
  it("carries on a ratchet session the old client wrote, in both directions", async () => {
    local.set(ls(`wavvon_dr_${CONV}`), JSON.stringify(OLD_SESSION_A));
    const store = createDmStore();

    const mine = JSON.parse((await store.get(`dr/${CONV}`))!) as DrSession;
    const sealed = drSeal(mine, encodeDmPlaintext({ content: "third" }));
    expect(open(OLD_SESSION_B, { dh: mine.dhsPub, index: sealed.index, prev: sealed.prev, ct: sealed.ciphertext })).toBe("third");

    await store.set(`dr/${CONV}`, JSON.stringify(sealed.session));
    const theirs = drSeal(OLD_SESSION_B, encodeDmPlaintext({ content: "fourth" }));
    const after = JSON.parse((await store.get(`dr/${CONV}`))!) as DrSession;
    expect(open(after, { dh: OLD_SESSION_B.dhsPub, index: theirs.index, prev: theirs.prev, ct: theirs.ciphertext })).toBe("fourth");
  });

  it("reads pins, the pinned peer and own plaintext from where the old client put them", async () => {
    local.set(ls("wavvon_dh_pins"), JSON.stringify({ alice: "aa", bob: "bb" }));
    local.set(ls("wavvon_dm_peer_c1"), "bob");
    local.set(ls("wavvon_dm_own_m1"), "what I wrote");
    attachments.set("m1", [{ name: "a.txt", mime: "text/plain", data_b64: "aGk=" }]);
    const store = createDmStore();

    expect(await store.get("dh-pin/bob")).toBe("bb");
    expect(await store.get("dh-pin/nobody")).toBeUndefined();
    expect(await store.get("peer/c1")).toBe("bob");
    expect(JSON.parse((await store.get("own/m1"))!)).toEqual({
      content: "what I wrote",
      attachments: [{ name: "a.txt", mime: "text/plain", data_b64: "aGk=" }],
    });
    expect(await store.get("own/m2")).toBeUndefined();
  });

  it("writes in the same shapes, so the old reader would still read them", async () => {
    const store = createDmStore();
    await store.set("dh-pin/carol", "cc");
    await store.set("own/m3", JSON.stringify({ content: "text", attachments: [{ name: "b", mime: "x/y", data_b64: "" }] }));
    await store.set("rx/m4", JSON.stringify({ content: "theirs" }));

    expect(JSON.parse(local.get(ls("wavvon_dh_pins"))!)).toEqual({ carol: "cc" });
    expect(local.get(ls("wavvon_dm_own_m3"))).toBe("text");
    expect(attachments.get("m3")).toHaveLength(1);
    expect(local.get(ls("wavvon_dm_rx_m4"))).toBe("theirs");
  });

  it("keeps the sessions the SDK sets aside for a conversation", async () => {
    const store = createDmStore();
    const kept = JSON.stringify({ last: 7, alts: [OLD_SESSION_A] });
    await store.set(`dr-alt/${CONV}`, kept);
    expect(await store.get(`dr-alt/${CONV}`)).toBe(kept);
    expect(await store.get(`dr/${CONV}`)).toBeUndefined();
    await store.delete!(`dr-alt/${CONV}`);
    expect(await store.get(`dr-alt/${CONV}`)).toBeUndefined();
  });
});
