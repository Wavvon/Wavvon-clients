import { openDB, type IDBPDatabase } from "idb";
import { IdentityKeys, type IdentityKeyFile } from "@wavvon/sdk";
import { sortAccountsByOrder, renumberAccountOrder, nextAccountOrder } from "./accountOrder";

// Accounts are device-local: this file is the only place that reads/writes
// the "identity" object store and the active-account pointer. Nothing here
// ever talks to a hub or touches personal-axis (hub-synced) state.

export interface IdentityRecord {
  // The identity id (identity-control.md §3): stable across every transfer
  // and recovery, so one identity has one row on a device whatever happens to
  // its controller key or this device's subkey.
  id: string;
  // This device's keys as the SDK persists them: its subkey and cert, the
  // control chain as last seen, and on the master device the controller key.
  // Secrets: they never leave this device.
  keys: IdentityKeyFile;
  security_nonce: number;
  security_level: number;
  // The identity the hub attributes this device's actions to, as /auth/verify
  // answered. The identity id for every device of a controlled identity.
  canonical_pubkey?: string;
  // Purely local nickname shown in the account switcher so multiple accounts
  // on one device are easy to tell apart. Never sent to a hub.
  account_label?: string;
  // Purely local display position in the account switcher/backup lists.
  // Same nature as account_label: device-local, never synced to a hub.
  account_order?: number;
  // This device completed a recovery and the user has not yet signed a new
  // recovery policy: the yellow "regenerate the phrase, check the guardians"
  // warning stays until they do (identity-control-ux.md §4).
  recovery_review?: boolean;
}

// Single source of truth for "which account is active" — deliberately plain
// localStorage rather than the IndexedDB "meta" store so every other
// per-account localStorage key (see utils/accountScope.ts) can resolve it
// synchronously without awaiting a DB open.
const ACTIVE_ACCOUNT_KEY = "wavvon:active_account_id";

// Set by the schema step that drops the identities made before identity
// control (identity-control-rollout.md §1): the labels of what was dropped,
// read once by the first-run screen to say so.
export const DROPPED_IDENTITIES_KEY = "wavvon:identities_dropped";

// Notified whenever the account roster itself changes (add/rename/remove/
// reorder) — not on switching the active account, which already remounts
// everything. Lets any mounted component (e.g. SettingsPage's own account
// list, loaded once on mount) stay in sync with mutations made elsewhere
// (e.g. the accounts tab's switcher table) without a full remount.
type AccountsChangeListener = () => void;
const accountsChangeListeners = new Set<AccountsChangeListener>();

export function onAccountsChanged(listener: AccountsChangeListener): () => void {
  accountsChangeListeners.add(listener);
  return () => accountsChangeListeners.delete(listener);
}

function notifyAccountsChanged(): void {
  for (const listener of accountsChangeListeners) listener();
}

let _db: IDBPDatabase | null = null;

// The SDK's key store (KeyStore, which DMs use too): this install's device DM
// key, the pins of every identity and device seen, the ratchet sessions and
// the plaintext of every DM this device has read or sent. Keyed
// "<accountId>\u0000<sdk key>", so one account is one key range.
export const KEY_STORE = "keystore";

function purgeAccountLocalStorage(id: string): void {
  try {
    const prefix = `wavvon:acct:${id}:`;
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key?.startsWith(prefix)) localStorage.removeItem(key);
    }
  } catch {
    // storage unavailable
  }
}

async function getDb(): Promise<IDBPDatabase> {
  if (!_db) {
    _db = await openDB("wavvon", 4, {
      async upgrade(db, oldVersion, _newVersion, tx) {
        // v1 kept a single row hardcoded to id "main"; v2 and v3 held
        // phrase-derived identities. None of them can be carried over: an
        // identity is now a stable id whose genesis key is gone, and
        // everybody creates a new one (identity-control-rollout.md §1). The
        // rows go with every account's local data; the labels are kept for
        // the notice on the first-run screen.
        if (oldVersion > 0 && oldVersion < 4 && db.objectStoreNames.contains("identity")) {
          const old = (await tx.objectStore("identity").getAll()) as { id?: string; account_label?: string }[];
          if (old.length) {
            try {
              localStorage.setItem(DROPPED_IDENTITIES_KEY, JSON.stringify(old.map((r) => r.account_label ?? "")));
              localStorage.removeItem(ACTIVE_ACCOUNT_KEY);
            } catch {
              // storage unavailable: the notice is lost, the drop is not
            }
            for (const r of old) if (r.id) purgeAccountLocalStorage(r.id);
          }
          db.deleteObjectStore("identity");
        }
        if (db.objectStoreNames.contains("dm_own_attachments")) db.deleteObjectStore("dm_own_attachments");
        if (!db.objectStoreNames.contains("identity")) {
          db.createObjectStore("identity", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(KEY_STORE)) {
          db.createObjectStore(KEY_STORE);
        }
      },
    });
  }
  return _db;
}

/** The database the key store lives in, shared so one connection serves both. */
export function identityDb(): Promise<IDBPDatabase> {
  return getDb();
}

/** The labels of the identities the identity-control upgrade dropped, once. */
export async function takeDroppedIdentities(): Promise<string[] | null> {
  await getDb();
  try {
    const raw = localStorage.getItem(DROPPED_IDENTITIES_KEY);
    if (raw === null) return null;
    localStorage.removeItem(DROPPED_IDENTITIES_KEY);
    return JSON.parse(raw) as string[];
  } catch {
    return null;
  }
}

export function getActiveAccountId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_ACCOUNT_KEY);
  } catch {
    return null;
  }
}

export function setActiveAccountId(id: string | null): void {
  try {
    if (id) localStorage.setItem(ACTIVE_ACCOUNT_KEY, id);
    else localStorage.removeItem(ACTIVE_ACCOUNT_KEY);
  } catch {
    // storage unavailable
  }
}

// The account registry is just every row in the identity store — there is no
// separate list to keep in sync.
export async function listAccounts(): Promise<IdentityRecord[]> {
  const db = await getDb();
  return db.getAll("identity");
}

// Same rows as listAccounts, in the user's chosen display order (see
// accountOrder.ts). Every place that lists accounts for a human — the
// switcher table, backup export's account picker — should use this instead
// of the raw, effectively-arbitrary IndexedDB enumeration order.
export async function listAccountsOrdered(): Promise<IdentityRecord[]> {
  return sortAccountsByOrder(await listAccounts());
}

// Persists a full reorder pass: writes sequential account_order values
// matching idsInOrder's position in one pass over the store.
export async function setAccountOrder(idsInOrder: string[]): Promise<void> {
  const db = await getDb();
  const positions = renumberAccountOrder(idsInOrder);
  const all = await db.getAll("identity");
  for (const record of all) {
    const position = positions.get(record.id);
    if (position != null && record.account_order !== position) {
      await db.put("identity", { ...record, account_order: position });
    }
  }
  notifyAccountsChanged();
}

export async function loadIdentity(): Promise<IdentityRecord | null> {
  const db = await getDb();
  const activeId = getActiveAccountId();
  if (activeId) {
    const rec = await db.get("identity", activeId);
    if (rec) return rec;
  }
  // No active pointer (fresh install, or it pointed at a removed account).
  // If exactly one account exists, that's unambiguous — adopt it. Otherwise
  // this is "no identity", which routes to the identity setup screen.
  const all = await db.getAll("identity");
  if (all.length === 1) {
    setActiveAccountId(all[0].id);
    return all[0];
  }
  return null;
}

export async function saveIdentity(record: IdentityRecord): Promise<void> {
  const db = await getDb();
  await db.put("identity", record);
  if (!getActiveAccountId()) setActiveAccountId(record.id);
  notifyAccountsChanged();
}

/** Every tab holds a copy of the key file. One that has not heard of a change
 *  yet must not write its older chain over it: the controller key made with
 *  that change is only in the stored file. */
export function newerKeys(stored: IdentityKeyFile, incoming: IdentityKeyFile): IdentityKeyFile {
  if (stored.subkey_seed_hex !== incoming.subkey_seed_hex) return incoming;
  const last = incoming.control.length - 1;
  const behind = stored.control.length > incoming.control.length && stored.control[last]?.signature === incoming.control[last]?.signature;
  if (behind) return { ...stored, ...(incoming.blob_key_hex && { blob_key_hex: incoming.blob_key_hex }) };
  // Another tab may be putting its new key into the chain right now.
  const candidate = stored.control.length === incoming.control.length ? (incoming.candidate_seed_hex ?? stored.candidate_seed_hex) : incoming.candidate_seed_hex;
  return { ...incoming, ...(candidate && candidate !== incoming.controller_seed_hex && { candidate_seed_hex: candidate }) };
}

/** Writes every change of `keys` to its row, and reads the row again before giving up the master role. */
function keepStored(id: string, keys: IdentityKeys): void {
  keys.onChange((k) => updateIdentity(id, { keys: k.toJSON() }));
  keys.shareStored(async () => (await findAccountByPubkey(id))?.keys ?? null);
}

/** Changes some fields of a stored account, reading the row fresh so a stale
 *  copy never writes over a newer key file. Only a master role that moved is a
 *  change to the account list: a new key on the master (every save of the
 *  guardians) must not reset the screens that read the identity. */
export async function updateIdentity(id: string, patch: Partial<Omit<IdentityRecord, "id">>): Promise<IdentityRecord | null> {
  // One transaction, so another tab's write never lands in between.
  const tx = (await getDb()).transaction("identity", "readwrite");
  const current = (await tx.store.get(id)) as IdentityRecord | undefined;
  if (!current) return null;
  const next = { ...current, ...patch, ...(patch.keys && { keys: newerKeys(current.keys, patch.keys) }) };
  await tx.store.put(next);
  await tx.done;
  if (isMasterDevice(current) !== isMasterDevice(next)) notifyAccountsChanged();
  return next;
}

// One live IdentityKeys per account: every hub client of the account signs
// with it, and a chain it adopts (a transfer, a recovery, the master role
// moving here or away) is written back to the row through onChange.
const liveKeys = new Map<string, Promise<IdentityKeys>>();

/** The account's keys, loaded once and persisted on every change. */
export function identityKeys(record: Pick<IdentityRecord, "id" | "keys">): Promise<IdentityKeys> {
  let p = liveKeys.get(record.id);
  if (!p) {
    p = IdentityKeys.load(record.keys).then((keys) => {
      keepStored(record.id, keys);
      return keys;
    });
    p.catch(() => liveKeys.delete(record.id));
    liveKeys.set(record.id, p);
  }
  return p;
}

/** The active account's keys, or null without an identity. */
export async function activeIdentityKeys(): Promise<IdentityKeys | null> {
  const rec = await loadIdentity();
  return rec ? identityKeys(rec) : null;
}

/** Whether this device holds the account's controller key (the master device). */
export function isMasterDevice(rec: Pick<IdentityRecord, "keys">): boolean {
  return !!rec.keys.controller_seed_hex;
}

export async function findAccountByPubkey(pubkey: string): Promise<IdentityRecord | null> {
  const db = await getDb();
  const rec = await db.get("identity", pubkey);
  return rec ?? null;
}

/**
 * Every "bring an identity onto this device" path (create, link, recover)
 * ends here with the SDK's keys. An identity already on this device keeps
 * its row (label, order) and takes the new keys: an install linked again
 * after a recovery has a new subkey for the same id.
 */
export async function saveIdentityKeys(
  keys: IdentityKeys,
  extra?: Partial<Omit<IdentityRecord, "id" | "keys">>,
): Promise<{ account: IdentityRecord; isNew: boolean }> {
  const id = keys.identityId;
  const existing = await findAccountByPubkey(id);
  liveKeys.set(id, Promise.resolve(keys));
  keepStored(id, keys);
  if (existing) {
    const account = { ...existing, ...extra, keys: keys.toJSON(), canonical_pubkey: id };
    await saveIdentity(account);
    return { account, isNew: false };
  }
  const account: IdentityRecord = {
    id,
    keys: keys.toJSON(),
    security_nonce: 0,
    security_level: 0,
    canonical_pubkey: id,
    account_order: nextAccountOrder(await listAccounts()),
    ...extra,
  };
  await saveIdentity(account);
  return { account, isNew: true };
}

export async function removeAccount(id: string): Promise<void> {
  // Unsubscribing in the browser is enough for the hubs to drop it: the
  // push service answers them 410 from then on.
  await import("../platform/push").then((m) => m.disableAllPush(id)).catch(() => {});
  const db = await getDb();
  await db.delete("identity", id);
  liveKeys.delete(id);
  // "\u0001" sorts right after the separator, so this range is exactly this
  // account's keys: device DM key, pins, sessions and kept plaintext go too.
  try {
    await db.delete(KEY_STORE, IDBKeyRange.bound(`${id}\u0000`, `${id}\u0001`, false, true));
  } catch {
    // storage unavailable
  }
  // Purge the account's namespaced localStorage (prefix must match
  // utils/accountScope.ts accountKey) — leaving it behind would keep live
  // session tokens for an identity the user just removed from this device.
  purgeAccountLocalStorage(id);
  if (getActiveAccountId() === id) {
    const remaining = await listAccounts();
    setActiveAccountId(remaining[0]?.id ?? null);
  }
  notifyAccountsChanged();
}

// In-place switch: AccountRoot registers this on mount so switchAccount can
// key-remount <App> instead of reloading the whole page (every piece of
// React state resets by construction on remount — the same teardown
// guarantee a reload gave us, without the white flash). If nothing has
// registered a handler yet (e.g. a call landing before AccountRoot mounts),
// switchAccount falls back to the old reload path as a safety net.
interface InPlaceSwitchArgs {
  id: string;
  returnTo?: "settings-account";
}
type InPlaceSwitchHandler = (args: InPlaceSwitchArgs) => void;
let inPlaceSwitchHandler: InPlaceSwitchHandler | null = null;

export function setInPlaceSwitchHandler(fn: InPlaceSwitchHandler | null): void {
  inPlaceSwitchHandler = fn;
}

// Registered by App: checks live app state (currently: voice) and returns a
// human-readable refusal reason, or null to allow the switch. Defense in
// depth — the UI also disables the Switch button in the same situations, but
// this is the one place every switchAccount call actually goes through.
type SwitchGuard = () => string | null;
let switchGuard: SwitchGuard | null = null;

export function setSwitchGuard(fn: SwitchGuard | null): void {
  switchGuard = fn;
}

// Protects the remount + hub-reconnect window: AccountRoot's key-remount and
// the new account's restorePersistedHubs() need a moment to settle before
// another switch tears it down mid-flight. Chosen to comfortably cover a
// slow hub reconnect without making the device feel locked.
export const SWITCH_COOLDOWN_MS = 4000;
let lastSwitchAt = 0;

export function switchCooldownRemainingMs(now: number = Date.now()): number {
  return Math.max(0, SWITCH_COOLDOWN_MS - (now - lastSwitchAt));
}

// Sentinel returned by switchAccount when the cooldown (and only the
// cooldown) refused the switch — store.ts has no i18n access, so callers map
// this to their own translated message. A guard refusal, by contrast, is
// already a human-readable string (the caller-registered guard produces it).
export const SWITCH_BLOCKED_COOLDOWN = "cooldown";

// Switching accounts swaps the active pointer and hands off to whichever
// switch mechanism is registered (see setInPlaceSwitchHandler above).
//
// returnTo: post-switch destination. Every switch initiated from Settings
// passes "settings-account" so the user lands back where they were —
// managing per-account sections means switching, and bouncing to the main
// view each time made that needlessly tedious.
//
// `now` is only ever overridden by tests (injectable clock for the cooldown
// math); every real call site uses the default.
export function switchAccount(
  id: string,
  returnTo?: "settings-account",
  now: number = Date.now(),
): string | null {
  if (switchCooldownRemainingMs(now) > 0) return SWITCH_BLOCKED_COOLDOWN;
  const guardReason = switchGuard?.();
  if (guardReason) return guardReason;

  lastSwitchAt = now;
  setActiveAccountId(id);
  if (inPlaceSwitchHandler) {
    inPlaceSwitchHandler({ id, returnTo });
    return null;
  }
  try {
    if (returnTo) sessionStorage.setItem("wavvon:post_switch_return", returnTo);
  } catch {
    // storage unavailable — switch still works, just lands on the main view
  }
  window.location.reload();
  return null;
}

// One-shot post-switch destination, consumed exactly once per page load at
// module init. Never read+remove this during a component render: React
// StrictMode double-invokes render bodies, so a render-time consumer races
// itself — the first invocation eats the flag and the second sees nothing,
// which intermittently dropped the user on the home view after switching.
const postSwitchReturnValue: string | null = (() => {
  try {
    const v = sessionStorage.getItem("wavvon:post_switch_return");
    if (v) sessionStorage.removeItem("wavvon:post_switch_return");
    return v;
  } catch {
    return null;
  }
})();

export function getPostSwitchReturn(): string | null {
  return postSwitchReturnValue;
}
