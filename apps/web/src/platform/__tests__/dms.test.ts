import { describe, it, expect } from "vitest";
import { bytesToHex } from "@wavvon/core";
import { DmError } from "@wavvon/sdk";
import { masterPublicKeyHex, publicKeyHex } from "../../identity/master";
import { canPublishDhKey, dhSignerFor } from "../commands/dhKeys";
import { unreadableDmKey } from "../commands/dms";

const PRIMARY_SEED_HEX = bytesToHex(new Uint8Array(32).fill(1));
const PRIMARY_PUB = publicKeyHex(PRIMARY_SEED_HEX);

const SUBKEY_SEED_HEX = bytesToHex(new Uint8Array(32).fill(2));
const SUBKEY_PUB = publicKeyHex(SUBKEY_SEED_HEX);

const SAMPLE_CERT = {
  master_pubkey: PRIMARY_PUB,
  subkey_pubkey: SUBKEY_PUB,
  device_label: "phone",
  issued_at: 1_700_000_000,
  not_after: null,
  fallback_hubs: [],
  signature: "deadbeef",
};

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
