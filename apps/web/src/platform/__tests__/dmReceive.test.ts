import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  dhKeySigningBytes,
  drEnvelopeSigningBytes,
  drInitiator,
  drSeal,
  encodeDmPlaintext,
  identityFromSeed,
} from "@wavvon/sdk";
import { bytesToHex, hexToBytes } from "@wavvon/core";
import { stubFetch } from "./fetchStub";

// A ratchet key is spent on the first read of a message. The history has to
// read again after a reload, so what was read is kept per message id.

const HUB = "https://hub.example";
const CONV = "c1";
const SEED_A = bytesToHex(new Uint8Array(32).fill(21));
const SEED_B = bytesToHex(new Uint8Array(32).fill(22));
const A = identityFromSeed(SEED_A);
const B = identityFromSeed(SEED_B);

const local = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => local.get(k) ?? null,
  setItem: (k: string, v: string) => void local.set(k, v),
  removeItem: (k: string) => void local.delete(k),
});

vi.mock("@wavvon/i18n", () => ({ default: { t: (key: string) => key } }));

vi.mock("../dmHub", () => ({
  resetDmHubCache: () => {},
  dmSession: async () => ({ hub_url: HUB, token: "t", capabilities: [], canonical_pubkey: B.publicKey }),
  dmClient: async () =>
    (await import("../hubClients")).clientForToken(HUB, "t", {
      identity: { seed_hex: SEED_B, security_nonce: 0, security_level: 0 },
    }),
}));

vi.mock("../../identity/store", () => ({
  loadIdentity: async () => ({ id: "acct", seed_hex: SEED_B, security_nonce: 0, security_level: 0 }),
  getActiveAccountId: () => "acct",
  holdsMasterSeed: () => true,
  loadOwnDmAttachments: async () => undefined,
  saveOwnDmAttachments: async () => {},
}));

function envelopeFrom(sender: typeof A, session: ReturnType<typeof drInitiator>, text: string) {
  const sealed = drSeal(session, encodeDmPlaintext({ content: text }));
  const ct = bytesToHex(sealed.ciphertext);
  const dhPub = session.dhsPub;
  return {
    session: sealed.session,
    envelope: {
      sender_pubkey: sender.publicKey,
      conv_id: CONV,
      ciphertext_hex: ct,
      nonce_hex: "",
      dh_pubkey_hex: dhPub,
      signature_hex: bytesToHex(sender.sign(drEnvelopeSigningBytes(CONV, sealed.index, sealed.prev, ct, dhPub))),
      v: 2,
      message_index: sealed.index,
      prev_count: sealed.prev,
    },
  };
}

const first = envelopeFrom(A, drInitiator(A.dh!, hexToBytes(B.dhPublicKey!), CONV), "hello from A");

function serve() {
  stubFetch(async (url: string) => {
    const { pathname } = new URL(url);
    if (pathname === "/info") return new Response(JSON.stringify({ public_key: "hub", capabilities: [] }), { status: 200 });
    if (pathname === `/identity/${A.publicKey}/dh-key`) {
      return new Response(
        JSON.stringify({
          dh_pubkey_hex: A.dhPublicKey,
          signature_hex: bytesToHex(A.sign(dhKeySigningBytes(A.publicKey, A.dhPublicKey!))),
        }),
        { status: 200 },
      );
    }
    if (pathname === `/conversations/${CONV}/messages`) {
      return new Response(
        JSON.stringify([
          {
            id: "m1",
            conversation_id: CONV,
            sender: A.publicKey,
            sender_name: "A",
            content: null,
            created_at: 1,
            is_encrypted: true,
            encrypted_envelope: first.envelope,
          },
        ]),
        { status: 200 },
      );
    }
    if (pathname === `/conversations/${CONV}`) {
      return new Response(JSON.stringify({ id: CONV, conv_type: "dm", members: [A.publicKey, B.publicKey] }), { status: 200 });
    }
    throw new Error(`unexpected fetch ${url}`);
  });
}

beforeEach(() => {
  local.clear();
  vi.resetModules();
  serve();
});

async function read() {
  return (await import("../commands/dms")).getDmMessages(CONV);
}

describe("getDmMessages", () => {
  it("reads a received message again after a reload", async () => {
    expect((await read())[0].content).toBe("hello from A");

    // A reload: every module is evaluated afresh, only the storage is left.
    vi.resetModules();
    serve();
    const again = await read();
    expect(again[0].content).toBe("hello from A");
    expect(again[0].is_encrypted).toBe(true);
  });

  it("says so when a received message cannot be read and was never kept", async () => {
    await read();
    local.delete("wavvon:acct:acct:wavvon_dm_rx_m1");
    vi.resetModules();
    serve();
    expect((await read())[0].content).toBe("dm.decryption_failed");
  });
});
