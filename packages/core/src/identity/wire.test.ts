import { describe, it, expect } from "vitest";
import { ed25519 } from "@noble/curves/ed25519";
import { bytesToHex, hexToBytes } from "../hex";
import {
  subkeyCertSigningBytes,
  federatedPlaintextDmSigningBytes,
  federatedPlaintextDmV2SigningBytes,
  authChallengeSigningBytes,
  boundAuthChallengeSigningBytes,
} from "./wire";
import { vector } from "./wireVectors";

// Every expected output below comes from wire-vectors/wire-vectors.json, the
// server's vectors vendored byte-for-byte.
function pubHex(seed: string): string {
  return bytesToHex(ed25519.getPublicKey(seed));
}
function signHex(bytes: Uint8Array, seed: string): string {
  return bytesToHex(ed25519.sign(bytes, seed));
}

describe("wire signing-bytes vectors", () => {
  it("derives the canonical master/subkey/new-key pubkeys", () => {
    for (const name of ["master_pubkey", "subkey_pubkey", "new_key_pubkey"]) {
      const v = vector(name);
      expect(pubHex(v.str("seed")), name).toBe(v.out("public_key"));
    }
  });

  it("SubkeyCert", () => {
    const v = vector("subkey_cert");
    expect(v.raw("not_after")).toBeNull();
    const sb = subkeyCertSigningBytes(
      v.str("master_pubkey"),
      v.str("subkey_pubkey"),
      v.str("device_label"),
      v.num("issued_at"),
      null,
      v.strs("fallback_hubs"),
    );
    expect(bytesToHex(sb)).toBe(v.out("signing_bytes"));
    expect(signHex(sb, v.str("signer_seed"))).toBe(v.out("signature"));
  });

});

describe("recovery-attestation wire vectors", () => {
  it("authChallengeSigningBytes matches the server vector and signature", () => {
    const v = vector("auth_challenge");
    const sb = authChallengeSigningBytes(hexToBytes(v.str("challenge")));
    expect(bytesToHex(sb)).toBe(v.out("signing_bytes"));
    expect(signHex(sb, v.str("signer_seed"))).toBe(v.out("signature"));
  });

  it("boundAuthChallengeSigningBytes matches the server vector and signature", () => {
    const v = vector("bound_auth_challenge");
    const sb = boundAuthChallengeSigningBytes(v.str("server_pubkey"), hexToBytes(v.str("challenge")));
    expect(bytesToHex(sb)).toBe(v.out("signing_bytes"));
    expect(signHex(sb, v.str("signer_seed"))).toBe(v.out("signature"));
  });

  it("federatedPlaintextDmV2SigningBytes matches the server vector and signature", () => {
    const v = vector("federated_plaintext_dm_v2");
    const args = [v.str("conversation_id"), v.str("kind"), v.str("content"), v.str("message_id"), v.num("created_at")] as const;
    const sb = federatedPlaintextDmV2SigningBytes(...args, v.strs("members"));
    expect(bytesToHex(sb)).toBe(v.out("signing_bytes"));
    expect(signHex(sb, v.str("signer_seed"))).toBe(v.out("signature"));
    // The member set, not its order.
    expect(bytesToHex(federatedPlaintextDmV2SigningBytes(...args, [...v.strs("members")].reverse()))).toBe(v.out("signing_bytes"));
  });

  it("federatedPlaintextDmSigningBytes matches the server vector and signature", () => {
    const v = vector("federated_plaintext_dm");
    const sb = federatedPlaintextDmSigningBytes(v.str("conversation_id"), v.str("kind"), v.str("content"));
    expect(bytesToHex(sb)).toBe(v.out("signing_bytes"));
    expect(signHex(sb, v.str("signer_seed"))).toBe(v.out("signature"));
  });
});