import { describe, it, expect } from "vitest";
import { ed25519 } from "@noble/curves/ed25519";
import { bytesToHex, hexToBytes } from "../hex";
import {
  homeHubListSigningBytes,
  subkeyCertSigningBytes,
  buildPrefsBlob,
  prefsBlobSigningBytes,
  verifyPrefsBlob,
  buildHomeHubList,
  federatedPlaintextDmSigningBytes,
  federatedPlaintextDmV2SigningBytes,
  authChallengeSigningBytes,
  boundAuthChallengeSigningBytes,
  type SignedPrefsBlob,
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

  it("HomeHubList", () => {
    const v = vector("home_hub_list");
    const [pub, hubs, ts, seq, seed] = [v.str("master_pubkey"), v.strs("hubs"), v.num("issued_at"), v.num("sequence"), v.str("signer_seed")];
    const sb = homeHubListSigningBytes(pub, hubs, ts, seq);
    expect(bytesToHex(sb)).toBe(v.out("signing_bytes"));
    expect(signHex(sb, seed)).toBe(v.out("signature"));
    // Builder produces the same signature.
    expect(buildHomeHubList(seed, pub, hubs, ts, seq).signature).toBe(v.out("signature"));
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

  it("SignedPrefsBlob", () => {
    const v = vector("prefs_blob");
    const [pub, version, ct] = [v.str("master_pubkey"), v.num("blob_version"), v.str("ciphertext")];
    const sb = prefsBlobSigningBytes(pub, version, hexToBytes(ct));
    expect(bytesToHex(sb)).toBe(v.out("signing_bytes"));
    expect(signHex(sb, v.str("signer_seed"))).toBe(v.out("signature"));

    const blob: SignedPrefsBlob = {
      master_pubkey: pub,
      blob_version: version,
      ciphertext_hex: ct,
      signature: v.out("signature"),
    };
    expect(verifyPrefsBlob(blob)).toBe(true);
    expect(verifyPrefsBlob({ ...blob, blob_version: version + 1 })).toBe(false);
  });

  it("buildPrefsBlob produces exactly the envelope Rust signs and verifies", () => {
    const v = vector("prefs_blob");
    const [seed, pub, version, ct] = [v.str("signer_seed"), v.str("master_pubkey"), v.num("blob_version"), v.str("ciphertext")];
    const blob = buildPrefsBlob(seed, pub, version, ct);
    expect(blob.signature).toBe(v.out("signature"));
    expect(verifyPrefsBlob(blob)).toBe(true);
    // A version bump changes the signature — the hub's monotonic counter is
    // inside the signed bytes, so a replay at a lower version cannot verify.
    const bumped = buildPrefsBlob(seed, pub, version + 1, ct);
    expect(bumped.signature).not.toBe(blob.signature);
    expect(verifyPrefsBlob(bumped)).toBe(true);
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