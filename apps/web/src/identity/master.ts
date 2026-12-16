import { identityFromSeed, masterPublicKey, masterSeedFromEntropy } from "@wavvon/sdk";
import { bytesToHex } from "@wavvon/core";

/** The Ed25519 public key of a seed. */
export const publicKeyHex = (seedHex: string): string => identityFromSeed(seedHex).publicKey;

export const masterPublicKeyHex = (entropyHex: string): string => masterPublicKey(entropyHex);

export const masterSeedHex = (entropyHex: string): string => bytesToHex(masterSeedFromEntropy(entropyHex));
