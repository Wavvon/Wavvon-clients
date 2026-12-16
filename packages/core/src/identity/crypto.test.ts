// Wire-format vectors from wire-vectors/wire-vectors.json (the server's
// vectors, vendored byte-for-byte). These pin the hand-written encoders in
// crypto.ts to the exact bytes the hub produces, so the formats cannot drift.
import { describe, it, expect } from "vitest";
import { ed25519 } from "@noble/curves/ed25519";
import { bytesToHex, hexToBytes } from "../hex";
import {
  dhKeypairFromSeed,
  dhKeySigningBytes,
  dmEnvelopeSigningBytes,
  drEnvelopeSigningBytes,
  publicKeyHex,
  decryptDmDr,
  encodeDmPlaintext,
  verifySubkeyCert,
} from "./crypto";
import { subkeyCertSigningBytes, type SubkeyCert } from "./wire";
import { fixture, vector } from "./wireVectors";

const masterSeed = hexToBytes(fixture("master_seed"));
const MASTER_PUB = fixture("master_pub");

describe("fixed key vectors", () => {
  it("derives the master public key", () => {
    const v = vector("master_pubkey");
    expect(publicKeyHex(v.str("seed"))).toBe(v.out("public_key"));
  });
});

describe("dhKeypairFromSeed (ed25519 → x25519 derivation)", () => {
  it("derives the canonical master DH public key", () => {
    const v = vector("master_dh_pubkey");
    const { dhPub } = dhKeypairFromSeed(v.str("seed"));
    expect(bytesToHex(dhPub)).toBe(v.out("dh_pubkey"));
  });
});

describe("dhKeySigningBytes (DhKeyRecord)", () => {
  const v = vector("dh_key_record");
  const sb = () => dhKeySigningBytes(v.str("pubkey"), v.str("dh_pubkey"));

  it("reproduces the canonical signing bytes", () => {
    expect(bytesToHex(sb())).toBe(v.out("signing_bytes"));
  });

  it("reproduces the canonical master signature", () => {
    expect(bytesToHex(ed25519.sign(sb(), v.str("signer_seed")))).toBe(v.out("signature"));
  });
});

describe("drEnvelopeSigningBytes (dm-ciphertext/v2) wire vector", () => {
  const v = vector("dr_envelope");
  const sb = () =>
    drEnvelopeSigningBytes(
      v.str("conversation_id"),
      v.num("message_index"),
      v.num("prev_count"),
      v.str("ciphertext"),
      v.str("dh_pubkey"),
    );

  it("reproduces the canonical signing bytes", () => {
    expect(bytesToHex(sb())).toBe(v.out("signing_bytes"));
  });

  it("reproduces the canonical master signature", () => {
    expect(bytesToHex(ed25519.sign(sb(), v.str("signer_seed")))).toBe(v.out("signature"));
  });
});

describe("dmEnvelopeSigningBytes (EncryptedDmEnvelope)", () => {
  const v = vector("dm_envelope");
  const sb = () =>
    dmEnvelopeSigningBytes(v.str("conversation_id"), v.str("ciphertext"), v.str("nonce"), v.str("sender_dh_pubkey"));

  it("reproduces the canonical signing bytes", () => {
    expect(bytesToHex(sb())).toBe(v.out("signing_bytes"));
  });

  it("reproduces the canonical master signature", () => {
    expect(bytesToHex(ed25519.sign(sb(), v.str("signer_seed")))).toBe(v.out("signature"));
  });
});

// ---------------------------------------------------------------------------
// Cert-chained DM attribution (decisions.md "Paired-device DMs attribute to
// canonical via cert-chained envelopes; DH capability is a wrapped canonical
// scalar"). masterSeed above stands in for the canonical (subkey-0/entropy)
// identity; subkeySeed stands in for a paired device's own (non-canonical)
// signing key.
// ---------------------------------------------------------------------------

const subkeySeed = new Uint8Array(32).fill(7);
const subkeySeedHex = bytesToHex(subkeySeed);
const subkeyPubHex = publicKeyHex(subkeySeedHex);
const masterSeedHex = bytesToHex(masterSeed);

function buildTestCert(): SubkeyCert {
  const signature = bytesToHex(
    ed25519.sign(subkeyCertSigningBytes(MASTER_PUB, subkeyPubHex, "phone", 1_700_000_000, null, []), masterSeedHex),
  );
  return {
    master_pubkey: MASTER_PUB,
    subkey_pubkey: subkeyPubHex,
    device_label: "phone",
    issued_at: 1_700_000_000,
    not_after: null,
    fallback_hubs: [],
    signature,
  };
}

describe("verifySubkeyCert", () => {
  it("verifies a validly-signed cert", () => {
    expect(verifySubkeyCert(buildTestCert())).toBe(true);
  });

  it("rejects a cert with a tampered field (signature no longer matches)", () => {
    const cert = buildTestCert();
    expect(verifySubkeyCert({ ...cert, device_label: "tampered" })).toBe(false);
  });
});

describe("decryptDmDr against envelopes the Rust initiator made", () => {
  // Reverse cross-language vector: a real envelope produced by the desktop
  // Rust initiator (apps/desktop/src-tauri/src/dm.rs initiator_init_session
  // + the encrypt_dm_dr chain, seeds 0x07/0x08, conv "conv-rvector") must
  // decrypt via the TS responder init — the exact desktop→web DM path.
  // The Rust suite pins the opposite direction (decrypts_ts_initiator_envelope).
  it("the TS responder decrypts a Rust-initiator envelope", () => {
    const bobSeed = "08".repeat(32);
    const bob = {
      rk: "", cks: null, ckr: null,
      ns: 0, nr: 0, pn: 0,
      dhsPriv: "", dhsPub: "", dhr: null,
      mkskipped: {},
    };
    const envelope = {
      sender_pubkey: "", // signature is verified separately, not in decryptDmDr
      conv_id: "conv-rvector",
      ciphertext_hex: "466f21a4b3e2f2e6f968583ed6ced3deb2177a816ee3200eedaec138ffd13604d2696fe1f7d87662e55c5c3dd2e042",
      nonce_hex: "",
      dh_pubkey_hex: "a63af13d1025ab617aca92c355abd75dccbf221ff602f01070a7c7ac765b7074",
      signature_hex: "",
      v: 2 as const,
      message_index: 0,
      prev_count: 0,
    };
    const aliceStaticDhPub = "761d88ec830413919dfe9d4d1d56f17e653c8c994082df5b137b90a0ae6edf74";
    const { plaintext } = decryptDmDr(envelope, bob, bobSeed, aliceStaticDhPub);
    expect(plaintext).toBe("rust to ts vector");
  });

  // Same direction, with an attachment inside the ciphertext: made by the
  // desktop's encode_dm_plaintext + initiator chain (seeds 0x07/0x08, conv
  // "conv-attach-rvector"). dm.rs decrypts_ts_envelope_with_attachment pins
  // the opposite direction.
  it("the TS responder reads attachments from a Rust-initiator envelope", () => {
    const bob = {
      rk: "", cks: null, ckr: null,
      ns: 0, nr: 0, pn: 0,
      dhsPriv: "", dhsPub: "", dhr: null,
      mkskipped: {},
    };
    const envelope = {
      sender_pubkey: "",
      conv_id: "conv-attach-rvector",
      ciphertext_hex: "752303acc8b73da4506611a515dba179e88142ae7a8670fb13e2e6d9c9f8cad83d0c58cced0de5a10cd062af0e9845c4c5600ef77625d3c47f089ed33e24dd8a02b84ed53db1d009b21068b2e76972c8ba178a460a309cf28409e38fdf07f7aec332b9ca33d995c64a4f956abe3b4a6b2d735b2a99b6975a108e0a",
      nonce_hex: "",
      dh_pubkey_hex: "bcd719a990a3d1dd439f836f8e7e127eec772948a8458f80efd4abf6fb963207",
      signature_hex: "",
      v: 2 as const,
      message_index: 0,
      prev_count: 0,
    };
    const aliceStaticDhPub = "761d88ec830413919dfe9d4d1d56f17e653c8c994082df5b137b90a0ae6edf74";
    const { plaintext, attachments } = decryptDmDr(envelope, bob, "08".repeat(32), aliceStaticDhPub);
    expect(plaintext).toBe("rust attachment vector");
    expect(attachments).toEqual([{ name: "a.txt", mime: "text/plain", data_b64: "aGk=" }]);
  });
});

describe("DM plaintext carries attachments", () => {
  it("omits an empty attachment list, so text-only bytes are unchanged", () => {
    const dec = new TextDecoder();
    expect(dec.decode(encodeDmPlaintext({ content: "hi" }))).toBe('{"content":"hi"}');
    expect(dec.decode(encodeDmPlaintext({ content: "hi", attachments: [] }))).toBe('{"content":"hi"}');
  });
});
