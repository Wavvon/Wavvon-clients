import { describe, it, expect } from "vitest";
import { publicKeyHex, dhKeypairFromSeed, bytesToHex } from "@wavvon/core";
import { masterPublicKeyHex } from "../../identity/master";
import { DmError } from "@wavvon/sdk";
import { resolveDmSendAttribution, canPublishDhKey, dhSignerFor } from "../commands/dhKeys";
import { unreadableDmKey } from "../commands/dms";

// Cert-chained DM attribution / DH scalar selection (decisions.md
// "Paired-device DMs attribute to canonical via cert-chained envelopes; DH
// capability is a wrapped canonical scalar"). These test the pure
// paired-vs-unpaired decision extracted from sendDm/publishDhKey — no
// network involved.

const PRIMARY_SEED_HEX = bytesToHex(new Uint8Array(32).fill(1));
const PRIMARY_PUB = publicKeyHex(PRIMARY_SEED_HEX);

const SUBKEY_SEED_HEX = bytesToHex(new Uint8Array(32).fill(2));
const SUBKEY_PUB = publicKeyHex(SUBKEY_SEED_HEX);

const CANONICAL_DH_PRIV_HEX = bytesToHex(new Uint8Array(32).fill(3));

const SAMPLE_CERT = {
  master_pubkey: PRIMARY_PUB,
  subkey_pubkey: SUBKEY_PUB,
  device_label: "phone",
  issued_at: 1_700_000_000,
  not_after: null,
  fallback_hubs: [],
  signature: "deadbeef",
};

describe("resolveDmSendAttribution", () => {
  it("unpaired (primary) device: signs and sends as itself, no cert, seed-derived DH scalar", () => {
    const attribution = resolveDmSendAttribution({
      seed_hex: PRIMARY_SEED_HEX,
      canonical_pubkey: undefined,
      subkey_cert: undefined,
      canonical_dh_priv_hex: undefined,
    });

    expect(attribution.signingSeedHex).toBe(PRIMARY_SEED_HEX);
    expect(attribution.senderPubkey).toBe(PRIMARY_PUB);
    expect(attribution.signerCert).toBeUndefined();
    expect(bytesToHex(attribution.dhPriv)).toBe(bytesToHex(dhKeypairFromSeed(PRIMARY_SEED_HEX).dhPriv));
  });

  it("primary device that self-certified: canonical_pubkey equals its own pubkey, still no cert override needed for attribution to differ", () => {
    // A primary device that enabled multi-device gets canonical_pubkey ===
    // its own pubkey back from auth — attribution should be a no-op
    // (byte-identical to the unpaired case).
    const attribution = resolveDmSendAttribution({
      seed_hex: PRIMARY_SEED_HEX,
      canonical_pubkey: PRIMARY_PUB,
      subkey_cert: SAMPLE_CERT,
      canonical_dh_priv_hex: undefined,
    });

    expect(attribution.senderPubkey).toBe(PRIMARY_PUB);
    expect(bytesToHex(attribution.dhPriv)).toBe(bytesToHex(dhKeypairFromSeed(PRIMARY_SEED_HEX).dhPriv));
  });

  it("paired device: signs with its own subkey, attributes to canonical, uses the unwrapped DH scalar", () => {
    const attribution = resolveDmSendAttribution({
      seed_hex: SUBKEY_SEED_HEX,
      canonical_pubkey: PRIMARY_PUB,
      subkey_cert: SAMPLE_CERT,
      canonical_dh_priv_hex: CANONICAL_DH_PRIV_HEX,
    });

    expect(attribution.signingSeedHex).toBe(SUBKEY_SEED_HEX);
    expect(attribution.senderPubkey).toBe(PRIMARY_PUB);
    expect(attribution.signerCert).toEqual(SAMPLE_CERT);
    expect(bytesToHex(attribution.dhPriv)).toBe(CANONICAL_DH_PRIV_HEX);
    // Crucially NOT derived from the subkey's own seed.
    expect(bytesToHex(attribution.dhPriv)).not.toBe(bytesToHex(dhKeypairFromSeed(SUBKEY_SEED_HEX).dhPriv));
  });

  it("paired device without a wrapped DH scalar yet falls back to deriving from its own seed", () => {
    // Defensive fallback for an old pairing that predates wrapped_dh_seed_hex
    // — DM E2E degrades rather than crashing.
    const attribution = resolveDmSendAttribution({
      seed_hex: SUBKEY_SEED_HEX,
      canonical_pubkey: PRIMARY_PUB,
      subkey_cert: SAMPLE_CERT,
      canonical_dh_priv_hex: undefined,
    });

    expect(bytesToHex(attribution.dhPriv)).toBe(bytesToHex(dhKeypairFromSeed(SUBKEY_SEED_HEX).dhPriv));
  });
});

describe("canPublishDhKey (client-side publish guard)", () => {
  it("allows publish for an unpaired device (no canonical_pubkey yet)", () => {
    expect(canPublishDhKey({ seed_hex: PRIMARY_SEED_HEX, canonical_pubkey: undefined })).toBe(true);
  });

  it("allows publish when this device's own pubkey IS the canonical identity", () => {
    expect(canPublishDhKey({ seed_hex: PRIMARY_SEED_HEX, canonical_pubkey: PRIMARY_PUB })).toBe(true);
  });

  it("blocks publish for a paired device whose signing pubkey differs from canonical", () => {
    expect(canPublishDhKey({ seed_hex: SUBKEY_SEED_HEX, canonical_pubkey: PRIMARY_PUB })).toBe(false);
  });
});

describe("unreadableDmKey", () => {
  // Our own sent message is unreadable by design (the ratchet consumed the key
  // at encrypt time); calling that "decryption failed" reported a design limit
  // as breakage every time someone paired a second device.
  it("names our own sent message as ours rather than as a failure", () => {
    expect(unreadableDmKey(new DmError("own_message"))).toBe("dm.own_message_other_device");
  });

  it("reports anything else that will not open as a failure", () => {
    expect(unreadableDmKey(new DmError("decryption_failed"))).toBe("dm.decryption_failed");
    expect(unreadableDmKey(new DmError("not_signed_by_sender"))).toBe("dm.decryption_failed");
    expect(unreadableDmKey(null)).toBe("dm.decryption_failed");
  });
});

describe("dhSignerFor: the record follows the key each hub seated us as", () => {
  const master = masterPublicKeyHex(PRIMARY_SEED_HEX);
  const selfCert = { ...SAMPLE_CERT, master_pubkey: master, subkey_pubkey: PRIMARY_PUB };
  // The phrase-holding device after self-certifying: seated under its own key
  // on a hub that knew it before certificates, under the master elsewhere.
  const primary = { seed_hex: PRIMARY_SEED_HEX, canonical_pubkey: master, subkey_cert: selfCert };

  it("seated under the device key: signs as the device key", () => {
    expect(dhSignerFor(primary, PRIMARY_PUB)).toBeUndefined();
  });

  it("seated under the master: signs with the master, which is what the hub verifies", () => {
    const signer = dhSignerFor(primary, master)!;
    expect(signer.publicKey).toBe(master);
  });

  it("a paired device cannot sign for the master and publishes nothing", () => {
    const paired = { seed_hex: SUBKEY_SEED_HEX, canonical_pubkey: PRIMARY_PUB, subkey_cert: SAMPLE_CERT };
    expect(dhSignerFor(paired, master)).toBeNull();
    expect(dhSignerFor(paired, PRIMARY_PUB)).toBeNull();
  });
});
