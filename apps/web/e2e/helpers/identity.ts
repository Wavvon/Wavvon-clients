import { randomBytes } from "node:crypto";
import {
  IDENTITY_KEYS_FORMAT, IdentityKeys, buildGenesisRecord, buildSubkeyCert, seedSigner, type IdentityKeyFile,
} from "@wavvon/sdk";

/**
 * A master device's key file for the identity whose genesis key is `seedHex`:
 * the identity id is that key's pubkey, so a spec can know it in advance (the
 * live owner's is the hub's WAVVON_OWNER_PUBKEY). Controller, device and blob
 * keys are fresh, as `IdentityKeys.create` makes them; only the genesis key is
 * chosen, which no UI offers, so specs write the file into the app's store.
 */
export async function keyFileFromSeed(seedHex: string, deviceLabel = "E2E"): Promise<IdentityKeyFile> {
  const issuedAt = Math.floor(Date.now() / 1000);
  const controllerSeed = randomBytes(32).toString("hex");
  const subkeySeed = randomBytes(32).toString("hex");
  const controller = seedSigner(controllerSeed);
  const subkey = seedSigner(subkeySeed);
  const genesis = buildGenesisRecord(seedSigner(seedHex), controller.publicKey, subkey.publicKey, issuedAt);
  const cert = buildSubkeyCert({
    controller,
    identityId: genesis.identity_id,
    controlSeq: 0,
    subkeyPubkey: subkey.publicKey,
    deviceLabel,
    issuedAt,
  });
  const file: IdentityKeyFile = {
    format: IDENTITY_KEYS_FORMAT,
    v: 1,
    identity_id: genesis.identity_id,
    device_label: deviceLabel,
    subkey_seed_hex: subkeySeed,
    cert,
    control: [genesis],
    controller_seed_hex: controllerSeed,
    blob_key_hex: randomBytes(32).toString("hex"),
  };
  // The same checks the app runs when it loads the file.
  return (await IdentityKeys.load(file)).toJSON();
}

/** The identity id of the identity made from `seedHex`. */
export function identityIdOfSeed(seedHex: string): string {
  return seedSigner(seedHex).publicKey;
}

/** The row `identity/store.ts` keeps for an identity (keep in lockstep). */
export function identityRow(file: IdentityKeyFile, label: string, order: number) {
  return {
    id: file.identity_id,
    keys: file,
    security_nonce: 0,
    security_level: 0,
    canonical_pubkey: file.identity_id,
    account_label: label,
    account_order: order,
  };
}

/** The app's IndexedDB version (identity/store.ts getDb). */
export const IDENTITY_DB_VERSION = 4;
