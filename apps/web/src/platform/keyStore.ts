import type { KeyStore } from "@wavvon/sdk";
import { KEY_STORE, getActiveAccountId, identityDb } from "../identity/store";

// The SDK's KeyStore for one account, in IndexedDB beside the account's row:
// this install's device DM key, the pins of every identity and device it has
// seen, the ratchet sessions, and the plaintext of every DM it has read or
// sent (a ratchet key is spent on the first read, so a reload reads from
// here). IndexedDB rather than localStorage: attachments travel inside DMs.

function storeFor(accountId: string): KeyStore {
  const at = (key: string) => `${accountId}\u0000${key}`;
  return {
    async get(key) {
      return ((await (await identityDb()).get(KEY_STORE, at(key))) as string | undefined) ?? undefined;
    },
    async set(key, value) {
      await (await identityDb()).put(KEY_STORE, value, at(key));
    },
    async delete(key) {
      await (await identityDb()).delete(KEY_STORE, at(key));
    },
  };
}

const stores = new Map<string, KeyStore>();

/** One store object per account: the SDK keys its locks and caches by it. */
export function keyStoreFor(accountId: string): KeyStore {
  let store = stores.get(accountId);
  if (!store) stores.set(accountId, (store = storeFor(accountId)));
  return store;
}

/** The active account's store. */
export function activeKeyStore(): KeyStore {
  return keyStoreFor(getActiveAccountId() ?? "");
}
