import { masterPublicKey, masterSeedFromEntropy } from "@wavvon/sdk";
import { bytesToHex } from "@wavvon/core";

export const masterPublicKeyHex = (entropyHex: string): string => masterPublicKey(entropyHex);

export const masterSeedHex = (entropyHex: string): string => bytesToHex(masterSeedFromEntropy(entropyHex));
