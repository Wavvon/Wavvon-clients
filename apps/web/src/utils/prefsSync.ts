import {
  HubUnavailableError,
  PrefsBlobSync,
  type PrefsBlobContents,
  type SavedSticker,
} from "@wavvon/sdk";
import { getActiveAccountId, identityKeys, loadIdentity } from "../identity/store";
import { SESSION_RETRY } from "../platform/hubClients";
import { readOwnHomeHubs } from "../platform/commands/identity";
import { applySyncedSettings, everAgreed, markAgreed, markSavedHubsSynced, settingsToPush, unsentSettings } from "./syncedSettings";
import { DEFAULT_PROFILE_KEY } from "./profiles";
import { setScoped } from "./accountScope";

// Cross-device settings, riding the encrypted prefs blob the home-hub layer
// already defines (docs/docs/home-hub.md "Prefs blob"). The hub stores
// ciphertext and a version counter and verifies the signing device's cert;
// the key is random, made by the master and handed to every device at
// linking, so the hub cannot read what it holds. Every linked device reads
// and writes it. It lives on the home hubs only: with none chosen, synced
// preferences are off (identity-control-ux.md §1).
//
// The desktop client has had a push/pull round trip since multi-device
// landed; the web client only ever read the blob (for the backup export).
// This is the missing half — without it a second browser, or a restored
// identity, starts from factory defaults.

/** How often the local snapshot is compared against what was last pushed. */
const PUSH_POLL_MS = 5_000;
/** The longest wait between two tries while no home hub takes a push. */
const PUSH_RETRY_MAX_MS = 300_000;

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

/** Null while preferences cannot sync: no home hub, or no blob key. */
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

let liveRefresh: (() => Promise<void>) | null = null;

/** Asking a hub takes time, and the account may be switched meanwhile: what
 *  was asked for one must never be written into, or read from, another. */
function sameAccount(): () => boolean {
  const account = getActiveAccountId();
  return () => getActiveAccountId() === account;
}

function applyDefaultProfile(contents: PrefsBlobContents): void {
  const card = contents.settings?.[DEFAULT_PROFILE_KEY];
  if (typeof card !== "string") return;
  // Before the first full pull nothing is agreed yet, and one setting taken on
  // its own must not make the others read as changed here.
  if (everAgreed()) applySyncedSettings({ [DEFAULT_PROFILE_KEY]: card });
  else setScoped(DEFAULT_PROFILE_KEY, card);
}

/** Brings here the card for all hubs as another device last saved it: before
 *  it is edited, and on a device that has just received the identity. */
export async function pullDefaultProfile(): Promise<void> {
  if (liveRefresh) return liveRefresh();
  const still = sameAccount();
  const identity = await loadIdentity();
  const keys = identity && (await identityKeys(identity));
  if (!keys?.blobKey) return;
  const targets = await readOwnHomeHubs().catch(() => [] as string[]);
  if (targets.length === 0) return;
  const now = await new PrefsBlobSync({ keys, targets, retry: SESSION_RETRY }).pull();
  if (now && still()) applyDefaultProfile(now.contents);
}

/** Pull once, apply, then keep pushing local changes. Resolves after the pull
 *  so the caller can reload if the pulled values need a boot to take effect.
 *  Returns null when this device cannot sync. */
export async function startPrefsSync(onPulledChange: () => void): Promise<PrefsSyncHandle | null> {
  const still = sameAccount();
  const identity = await loadIdentity();
  if (!identity) return null;
  const keys = await identityKeys(identity);
  if (!keys.blobKey) return null;

  const targets = await readOwnHomeHubs().catch(() => [] as string[]);
  if (targets.length === 0 || !still()) return null;
  const sync = new PrefsBlobSync({ keys, targets, retry: SESSION_RETRY });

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

  if (!still()) return null;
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
  // Over what the hubs hold now, and only what changed here: another device
  // may have written since this page opened.
  async function push(change: (now: PrefsBlobContents) => Partial<PrefsBlobContents> = () => ({})): Promise<boolean> {
    for (let attempt = 0; attempt < 3; attempt++) {
      let now: typeof remote;
      try {
        now = await sync.pull();
      } catch (e) {
        if (!(e instanceof HubUnavailableError)) throw e;
        return false;
      }
      if (!still()) return false;
      if (now && !everAgreed() && applySyncedSettings(now.contents.settings ?? {})) onPulledChange();
      const unsent = unsentSettings();
      const settings = settingsToPush(sync.contents.settings ?? {}, unsent);
      const accepted = await sync.push({
        ...change(sync.contents),
        settings,
        ...(settings["wavvon.hideBirthdays"] === undefined ? {} : { hide_birthdays: settings["wavvon.hideBirthdays"] === "true" }),
      });
      if (!still()) return accepted;
      if (accepted) {
        markAgreed(unsent);
        markSavedHubsSynced(unsent);
        return true;
      }
    }
    return false;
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
      let next: SavedSticker[] = [];
      if (await push((now) => ({ stickers: (next = fn(now.stickers ?? [])) }))) {
        collectionListeners.forEach((l) => l());
        return next;
      }
      throw new Error("sticker collection not saved");
    }),
  };

  let pushing = false;
  let wait = 0;
  let notBefore = 0;
  const timer = setInterval(() => {
    if (pushing || Date.now() < notBefore || Object.keys(unsentSettings()).length === 0) return;
    pushing = true;
    void serial(() => push())
      .catch(() => false)
      .then((sent) => {
        wait = sent ? 0 : Math.min(Math.max(wait * 2, PUSH_POLL_MS), PUSH_RETRY_MAX_MS);
        notBefore = Date.now() + wait;
      })
      .finally(() => { pushing = false; });
  }, PUSH_POLL_MS);

  // Nothing published yet and we do have local settings: seed the blob now so
  // a second device has something to pull without waiting for an edit here.
  if (!remote && hubsAnswered) void serial(() => push());

  setCollection(stickers);
  const refresh = () => serial(async () => {
    const now = await sync.pull();
    if (now && still()) applyDefaultProfile(now.contents);
  });
  liveRefresh = refresh;
  return {
    stickers,
    stop: () => {
      clearInterval(timer);
      if (liveRefresh === refresh) liveRefresh = null;
      if (activeCollection === stickers) setCollection(null);
    },
  };
}
