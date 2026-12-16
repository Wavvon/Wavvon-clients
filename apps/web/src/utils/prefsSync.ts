import {
  HubUnavailableError,
  PrefsBlobSync,
  getPrefsBlob,
  resolvePrefsTargets,
  type PrefsBlobContents,
  type SavedSticker,
} from "@wavvon/sdk";
import { masterPublicKeyHex } from "../identity/master";
import { holdsMasterSeed, loadIdentity, type IdentityRecord } from "../identity/store";
import { SESSION_RETRY } from "../platform/hubClients";
import { activeSession, allSessions } from "../platform/session";
import { collectSyncedSettings, applySyncedSettings, markSavedHubsSynced } from "./syncedSettings";

// Cross-device settings, riding the encrypted prefs blob the home-hub layer
// already defines (docs/docs/home-hub.md "Prefs blob"). The hub stores
// ciphertext and a version counter and verifies nothing but the master
// signature; the key is HKDF'd from the master seed, so the hub cannot read
// what it holds.
//
// The desktop client has had a push/pull round trip since multi-device
// landed; the web client only ever read the blob (for the backup export).
// This is the missing half — without it a second browser, or a restored
// identity, starts from factory defaults.

/** How often the local snapshot is compared against what was last pushed. */
const PUSH_POLL_MS = 5_000;

// Pull once per page load, push continuously. Settings follow you to
// a new device or a new session, but a change made on another device while
// this one is open does not land until it reloads. Live propagation needs a
// per-setting answer to "can this hot-apply?" (language and theme cannot),
// which is a bigger design than this is worth today.

// A diff poll rather than a hook on every settings write. There are
// a dozen write sites across hooks, tabs and components, and a poll catches
// all of them plus every future one — the cost is ~16 localStorage reads and
// a JSON.stringify every 5s, and the network is touched only on a real change.
// Swap for an explicit notifier if the write sites ever consolidate.

/** Where this identity's blob lives: the hubs it designated as home, or —
 *  with no designation published — whatever hubs this session is connected
 *  to, so the sync works before the user has set anything up. */
function resolveTargets(masterPubkey: string): Promise<string[]> {
  const active = activeSession().hub_url;
  return resolvePrefsTargets(active, masterPubkey, {
    retry: SESSION_RETRY,
    fallbackHubs: allSessions().map((s) => s.hub_url),
    preferred: active,
  });
}

/** True only when every target positively answered "no blob" (404). A pull that
 *  found nothing is also what an unreachable hub looks like, and seeding then
 *  would publish defaults over settings the user already has somewhere. */
async function confirmedNoBlob(targets: string[], masterPubkey: string): Promise<boolean> {
  try {
    for (const hub of targets) {
      if (await getPrefsBlob(hub, masterPubkey, { retry: SESSION_RETRY })) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** A paired device holds a subkey seed, not the entropy the master key is
 *  derived from, so it cannot derive the blob key at all (the wrapped-key
 *  handoff at pairing is not implemented on web yet — see
 *  docs/docs/client-parity.md). Such a device syncs nothing rather than
 *  silently writing a blob nobody else can read. */
function canSync(identity: IdentityRecord): boolean {
  return holdsMasterSeed(identity);
}

export interface StickerCollectionApi {
  get: () => SavedSticker[];
  /** Applies `fn` to the newest list and pushes it. A refused push (another
   *  device won the version race) re-reads the blob and applies `fn` once
   *  more to what is there now, so a concurrent save is merged, not erased. */
  mutate: (fn: (list: SavedSticker[]) => SavedSticker[]) => Promise<SavedSticker[]>;
}

export interface PrefsSyncHandle {
  stop: () => void;
  stickers: StickerCollectionApi;
}

let activeCollection: StickerCollectionApi | null = null;
const collectionListeners = new Set<() => void>();

/** Null on a device that cannot sync: only the device holding the master seed
 *  can write the blob (stickers.md, v1). */
export function getStickerCollection(): StickerCollectionApi | null {
  return activeCollection;
}

export function subscribeStickerCollection(fn: () => void): () => void {
  collectionListeners.add(fn);
  return () => { collectionListeners.delete(fn); };
}

function setCollection(api: StickerCollectionApi | null): void {
  activeCollection = api;
  collectionListeners.forEach((fn) => fn());
}

/** Pull once, apply, then keep pushing local changes. Resolves after the pull
 *  so the caller can reload if the pulled values need a boot to take effect.
 *  Returns null when this device cannot sync. */
export async function startPrefsSync(onPulledChange: () => void): Promise<PrefsSyncHandle | null> {
  const identity = await loadIdentity();
  if (!identity || !canSync(identity)) return null;

  const targets = await resolveTargets(masterPublicKeyHex(identity.seed_hex));
  if (targets.length === 0) return null;
  const sync = new PrefsBlobSync({ entropy: identity.seed_hex, targets, retry: SESSION_RETRY });

  // --- Pull ---
  // Anything the blob already held that this client does not manage (desktop's
  // typed voice_settings and blocked_users) is carried forward untouched on
  // every push below — dropping it would make the two clients fight.
  let remote: Awaited<ReturnType<typeof sync.pull>> = null;
  let hubsAnswered = true;
  try {
    remote = await sync.pull();
  } catch (e) {
    if (!(e instanceof HubUnavailableError)) throw e;
    hubsAnswered = false;
  }

  if (remote) {
    const incoming = { ...(remote.contents.settings ?? {}) };
    // hide_birthdays predates the generic map and desktop still writes it as a
    // typed field; fold it in when the map does not carry the key itself.
    if (incoming["wavvon.hideBirthdays"] === undefined && typeof remote.contents.hide_birthdays === "boolean") {
      incoming["wavvon.hideBirthdays"] = String(remote.contents.hide_birthdays);
    }
    if (applySyncedSettings(incoming)) onPulledChange();
  }

  // --- Push ---
  let lastPushed = JSON.stringify(collectSyncedSettings());

  async function push(overrides: Partial<PrefsBlobContents> = {}): Promise<boolean> {
    const settings = collectSyncedSettings();
    const accepted = await sync.push({
      ...overrides,
      settings,
      hide_birthdays: settings["wavvon.hideBirthdays"] === "true",
    });
    if (accepted) markSavedHubsSynced(settings);
    return accepted;
  }

  // Pushes share one version counter, so two in flight would refuse each other.
  let chain: Promise<unknown> = Promise.resolve();
  function serial<T>(job: () => Promise<T>): Promise<T> {
    const run = chain.then(job);
    chain = run.catch(() => undefined);
    return run;
  }

  const stickers: StickerCollectionApi = {
    get: () => sync.contents.stickers ?? [],
    mutate: (fn) => serial(async () => {
      for (let attempt = 0; attempt < 2; attempt++) {
        const next = fn(sync.contents.stickers ?? []);
        if (await push({ stickers: next })) {
          collectionListeners.forEach((l) => l());
          return next;
        }
      }
      throw new Error("sticker collection not saved");
    }),
  };

  let pushing = false;
  const timer = setInterval(() => {
    const snapshot = JSON.stringify(collectSyncedSettings());
    if (snapshot === lastPushed || pushing) return;
    lastPushed = snapshot;
    pushing = true;
    void serial(() => push()).finally(() => { pushing = false; });
  }, PUSH_POLL_MS);

  // Nothing published yet and we do have local settings: seed the blob now so
  // a second device has something to pull without waiting for an edit here.
  if (!remote && hubsAnswered) void serial(async () => { if (await confirmedNoBlob(targets, sync.masterPubkey)) await push(); });

  setCollection(stickers);
  return {
    stickers,
    stop: () => {
      clearInterval(timer);
      if (activeCollection === stickers) setCollection(null);
    },
  };
}
