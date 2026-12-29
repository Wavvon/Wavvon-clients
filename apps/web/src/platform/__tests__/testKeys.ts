import { IdentityKeys } from "@wavvon/sdk";
import type { HubLoginIdentity } from "../hubClients";
import type { IdentityRecord } from "../../identity/store";

/** A real identity for the suites: made once, with the SDK, like a device makes one. */
export const TEST_KEYS = await IdentityKeys.create({ deviceLabel: "test" });

export function testLogin(keys: IdentityKeys = TEST_KEYS): HubLoginIdentity {
  return { accountId: keys.identityId, keys, security_nonce: 0, security_level: 0 };
}

export function testRecord(keys: IdentityKeys = TEST_KEYS, extra: Partial<IdentityRecord> = {}): IdentityRecord {
  return { id: keys.identityId, keys: keys.toJSON(), security_nonce: 0, security_level: 0, ...extra };
}
