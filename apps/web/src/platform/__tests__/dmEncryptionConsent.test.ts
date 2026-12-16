import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { ed25519 } from "@noble/curves/ed25519";
import { bytesToHex, hexToBytes } from "@wavvon/core";
import { publicKeyHex } from "../../identity/master";
import {
  buildSubkeyCert,
  decodeDmPlaintext,
  dhKeySigningBytes,
  drOpen,
  drResponder,
  federatedPlaintextDmSigningBytes,
  federatedPlaintextDmV2SigningBytes,
  identityFromSeed,
  type DmEnvelope,
} from "@wavvon/sdk";
import { stubFetch } from "./fetchStub";

// The one path where a wrong answer is not a bug but a disclosure: sendDm
// deciding whether a DM may leave this device readable. It used to decide by
// asking for the recipient's DH key and treating *any* null as "cannot
// encrypt" — including the null that `fetchDhKey` returned for a request that
// simply failed. A rate-limited moment was enough to post the message to the
// hub in the clear, with nothing said to anyone.

const SENDER_SEED = bytesToHex(new Uint8Array(32).fill(1));
const SENDER_PUB = publicKeyHex(SENDER_SEED);
const RECIPIENT_SEED = bytesToHex(new Uint8Array(32).fill(2));
const RECIPIENT_PUB = publicKeyHex(RECIPIENT_SEED);
const CANONICAL_PUB = publicKeyHex(bytesToHex(new Uint8Array(32).fill(3)));
const HUB = "https://hub.example";

const dmFetch = vi.fn();
let identity: Record<string, unknown> = {};
let capabilities: string[] = [];
/** Who the DM hub seated us as, when that is not what the identity record says. */
let seat: string | undefined;

vi.mock("../dmHub", () => ({
  resetDmHubCache: () => {},
  dmSession: async () => ({ hub_url: HUB, token: "t", capabilities, canonical_pubkey: seat ?? identity.canonical_pubkey ?? SENDER_PUB }),
  dmClient: async () => (await import("../hubClients")).clientForToken(HUB, "t", { identity: identity as never }),
}));

const saveOwnDmAttachments = vi.fn(async () => {});

vi.mock("../../identity/store", () => ({
  loadIdentity: async () => identity,
  saveIdentity: async () => {},
  getActiveAccountId: () => "acct",
  holdsMasterSeed: () => true,
  saveOwnDmAttachments: (...a: unknown[]) => saveOwnDmAttachments(...(a as [])),
  loadOwnDmAttachments: async () => undefined,
}));

vi.stubGlobal("localStorage", {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
});

/** Every POST of a message body, as the hub would have received it. */
function postedBodies(): Record<string, unknown>[] {
  return dmFetch.mock.calls
    .filter(([, init]) => init?.method === "POST")
    .map(([, init]) => JSON.parse(init.body as string) as Record<string, unknown>);
}

function dhKeyResponse(status: number, hex?: string) {
  return async (url: string) => {
    if (String(url).includes("/dh-key")) {
      return hex
        ? new Response(
            JSON.stringify({
              dh_pubkey_hex: hex,
              // Signed by the recipient, as a real record is; the client refuses any other.
              signature_hex: bytesToHex(
                ed25519.sign(dhKeySigningBytes(RECIPIENT_PUB, hex), hexToBytes(RECIPIENT_SEED)),
              ),
            }),
            { status: 200 },
          )
        : new Response("nope", { status });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
}

function serve(dhKey: (url: string) => Promise<Response>) {
  stubFetch(async (url: string, init?: RequestInit) => {
    const { pathname } = new URL(url);
    if (pathname.includes("/dh-key")) return dhKey(url);
    if (pathname === "/info") return new Response(JSON.stringify({ public_key: "hub", capabilities }), { status: 200 });
    return dmFetch(pathname, init);
  });
}

// Transform the module graph once, outside any test: a cold transform inside
// the first test overran its 5 s budget in a full parallel run (#777).
// vi.resetModules still gives each test a fresh evaluation; only the
// transform is cached.
beforeAll(async () => {
  await import("../commands/dms");
}, 60_000);

beforeEach(() => {
  vi.resetModules();
  dmFetch.mockReset();
  identity = { id: "acct", seed_hex: SENDER_SEED, security_nonce: 0, security_level: 0 };
  capabilities = [];
  seat = undefined;
  // The conversation read, then the message POST.
  dmFetch.mockImplementation(async (path: string, init?: RequestInit) => {
    if (init?.method === "POST") return new Response(JSON.stringify({ id: "m1" }), { status: 201 });
    return new Response(
      JSON.stringify({ id: "c1", members: [SENDER_PUB, RECIPIENT_PUB], conv_type: "dm" }),
      { status: 200 },
    );
  });
});

async function sendDm(...args: Parameters<typeof import("../commands/dms")["sendDm"]>) {
  const mod = await import("../commands/dms");
  return mod.sendDm(...args);
}

describe("sendDm and the recipient's encryption key", () => {
  it("sends on a hub that seated the device key, after another one answered with the master", async () => {
    identity = { ...identity, canonical_pubkey: CANONICAL_PUB };
    seat = SENDER_PUB;
    serve(dhKeyResponse(404));
    await expect(sendDm("c1", "hi", undefined, { confirmUnencrypted: async () => true })).resolves.toBe("sent");
    expect(postedBodies()).toHaveLength(1);
  });

  it("refuses rather than falling back to plaintext when the key lookup fails", async () => {
    serve(dhKeyResponse(429));
    const confirmUnencrypted = vi.fn(async () => true);

    await expect(sendDm("c1", "secret", undefined, { confirmUnencrypted })).rejects.toThrow();

    // The whole point: nothing was posted, encrypted or otherwise.
    expect(postedBodies()).toHaveLength(0);
    // And the user was never asked — a failed lookup is not a missing key,
    // so there is no decision to put to them.
    expect(confirmUnencrypted).not.toHaveBeenCalled();
  });

  it("asks before sending in the clear to a recipient who has published no key", async () => {
    serve(dhKeyResponse(404));
    const confirmUnencrypted = vi.fn(async () => true);

    const res = await sendDm("c1", "secret", undefined, { confirmUnencrypted });

    expect(confirmUnencrypted).toHaveBeenCalled();
    expect(res).toBe("sent");
    const [posted] = postedBodies();
    expect(posted.content).toBe("secret");
    // Signed, or a recipient on another hub refuses it (Wavvon-clients#126).
    const sb = federatedPlaintextDmSigningBytes("c1", "dm", "secret");
    expect(ed25519.verify(hexToBytes(posted.plaintext_signature as string), sb, hexToBytes(SENDER_PUB))).toBe(true);
  });

  it("signs a paired device's plaintext with its subkey and sends the cert", async () => {
    serve(dhKeyResponse(404));
    const cert = buildSubkeyCert({
      masterSeed: new Uint8Array(32).fill(5),
      subkeyPubkey: SENDER_PUB,
      deviceLabel: "phone",
      issuedAt: 1_700_000_000,
      notAfter: null,
      fallbackHubs: [],
    });
    // The conversation knows us by the canonical key; this device holds a subkey.
    identity = { ...identity, canonical_pubkey: CANONICAL_PUB, subkey_cert: cert };
    dmFetch.mockImplementation(async (_path: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ id: "m1" }), { status: 201 });
      return new Response(JSON.stringify({ id: "c1", members: [CANONICAL_PUB, RECIPIENT_PUB], conv_type: "dm" }), {
        status: 200,
      });
    });
    const sb = federatedPlaintextDmSigningBytes("c1", "dm", "secret");

    // An older hub would refuse a signature it checks against the canonical key.
    await sendDm("c1", "secret", undefined, { confirmUnencrypted: async () => true });
    expect(postedBodies()[0].plaintext_signature).toBeUndefined();

    capabilities = ["dms.plaintext.signercert"];
    (await import("../session")).resetHubSessions();
    await sendDm("c1", "secret", undefined, { confirmUnencrypted: async () => true });
    const posted = postedBodies()[1];
    expect(ed25519.verify(hexToBytes(posted.plaintext_signature as string), sb, hexToBytes(SENDER_PUB))).toBe(true);
    expect(posted.plaintext_signer_cert).toEqual(cert);
  });

  it("signs v2 with its own id, time and the members where the hub takes it", async () => {
    serve(dhKeyResponse(404));
    capabilities = ["dms.plaintext.v2"];

    await sendDm("c1", "secret", undefined, { confirmUnencrypted: async () => true });

    const [posted] = postedBodies();
    expect(posted.message_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(typeof posted.created_at).toBe("number");
    // Members in another order sign the same bytes: the set is what counts.
    const sb = federatedPlaintextDmV2SigningBytes(
      "c1",
      "dm",
      "secret",
      posted.message_id as string,
      posted.created_at as number,
      [RECIPIENT_PUB, SENDER_PUB],
    );
    expect(ed25519.verify(hexToBytes(posted.plaintext_signature as string), sb, hexToBytes(SENDER_PUB))).toBe(true);
  });

  it("sends nothing when the user declines", async () => {
    serve(dhKeyResponse(404));

    const res = await sendDm("c1", "secret", undefined, { confirmUnencrypted: async () => false });

    expect(res).toBe("cancelled");
    expect(postedBodies()).toHaveLength(0);
  });

  it("sends nothing when no one is there to ask", async () => {
    serve(dhKeyResponse(404));

    // No callback is not consent. Refusing is the only direction that cannot
    // leak, so it is the default.
    const res = await sendDm("c1", "secret");

    expect(res).toBe("cancelled");
    expect(postedBodies()).toHaveLength(0);
  });
});

describe("sendDm and attachments", () => {
  it("puts an encrypted DM's attachments inside the envelope, not beside it", async () => {
    const recipientDh = identityFromSeed(RECIPIENT_SEED).dhPublicKey!;
    serve(dhKeyResponse(200, recipientDh));
    const files = [{ name: "cat.png", mime: "image/png", data_b64: "iVBORw==" }];

    await sendDm("c1", "look", files);

    const [posted] = postedBodies();
    expect(posted.encrypted_envelope).toBeDefined();
    expect(posted).not.toHaveProperty("attachments");
    expect(posted).not.toHaveProperty("content");
    // The recipient gets the files back out of the ciphertext.
    const env = posted.encrypted_envelope as DmEnvelope;
    const recipient = identityFromSeed(RECIPIENT_SEED);
    const session = drResponder(recipient.dh!, hexToBytes(identityFromSeed(SENDER_SEED).dhPublicKey!), "c1", env.dh_pubkey_hex);
    const opened = drOpen(session, env.dh_pubkey_hex, env.message_index!, env.prev_count!, hexToBytes(env.ciphertext_hex));
    const out = decodeDmPlaintext(opened.plaintext);
    expect(out.content).toBe("look");
    expect(out.attachments).toEqual(files);
    // And the sender keeps its own copy, since it cannot decrypt its own send.
    expect(saveOwnDmAttachments).toHaveBeenCalledWith("m1", files);
  });

  it("still sends a consented plaintext DM's attachments as before", async () => {
    serve(dhKeyResponse(404));
    const files = [{ name: "a.txt", mime: "text/plain", data_b64: "aGk=" }];

    await sendDm("c1", "hi", files, { confirmUnencrypted: async () => true });

    expect(postedBodies()[0].attachments).toEqual(files);
  });
});

describe("sendDm and a group an older hub still holds", () => {
  it("refuses to send, in the clear or otherwise", async () => {
    // Direct messages are 1:1 only: a group is never written to, so the 1:1
    // path cannot pick whichever member came first.
    dmFetch.mockImplementation(async () =>
      new Response(
        JSON.stringify({ id: "c1", members: [SENDER_PUB, RECIPIENT_PUB, "cc".repeat(32)], conv_type: "group" }),
        { status: 200 },
      ),
    );
    serve(dhKeyResponse(404));

    await expect(sendDm("c1", "hello group", undefined, { confirmUnencrypted: async () => true })).rejects.toThrow();
    expect(postedBodies()).toEqual([]);
  });
});
