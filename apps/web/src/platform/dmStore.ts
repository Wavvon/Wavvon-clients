import type { DmStore } from "@wavvon/sdk";
import { getActiveAccountId, loadOwnDmAttachments, saveOwnDmAttachments } from "../identity/store";
import { getScoped, removeScoped, setScoped } from "../utils/accountScope";

// The SDK's `DmStore` laid over the keys the web client has always written, so
// ratchet sessions, pins and own plaintext from before the SDK keep reading:
//
//   dr/<conv>      wavvon_dr_<conv>          the ratchet session, same JSON
//   dr-alt/<conv>  wavvon_dralt_<conv>       sessions set aside, and when the current one was last used
//   peer/<conv>    wavvon_dm_peer_<conv>     the pinned peer
//   dh-pin/<pk>    one entry of wavvon_dh_pins (a JSON map pubkey -> DH key)
//   own/<id>       wavvon_dm_own_<id> (the text) + the attachments in IndexedDB
//   rx/<id>        wavvon_dm_rx_<id>  (the text) + the attachments in IndexedDB
//   master/<pk>    wavvon_dm_master_<pk>
//
// `rx/` is the web's own addition: a ratchet key is spent on the first read, so
// a received message is readable again after a reload only from what was kept.
// Attachments go to the same IndexedDB store as our own (ids never collide).

const DH_PINS_KEY = "wavvon_dh_pins";

function loadPins(): Record<string, string> {
  try {
    return JSON.parse(getScoped(DH_PINS_KEY) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
}

function slot(key: string): { prefix: string; name: string } {
  const i = key.indexOf("/");
  return { prefix: key.slice(0, i), name: key.slice(i + 1) };
}

const PLAIN_KEYS: Record<string, string> = {
  dr: "wavvon_dr_",
  "dr-alt": "wavvon_dralt_",
  peer: "wavvon_dm_peer_",
  master: "wavvon_dm_master_",
};

const TEXT_KEYS: Record<string, string> = {
  own: "wavvon_dm_own_",
  rx: "wavvon_dm_rx_",
};

function unknownKey(key: string): never {
  throw new Error(`unknown DM store key: ${key}`);
}

export function createDmStore(): DmStore {
  return {
    async get(key) {
      const { prefix, name } = slot(key);
      if (prefix === "dh-pin") return loadPins()[name];
      const plain = PLAIN_KEYS[prefix];
      if (plain) return getScoped(plain + name) ?? undefined;
      const text = TEXT_KEYS[prefix];
      if (!text) return unknownKey(key);
      const content = getScoped(text + name);
      if (content === null) return undefined;
      let attachments;
      try {
        attachments = await loadOwnDmAttachments(name);
      } catch (e) {
        console.warn("[dm] could not read stashed attachments:", e);
      }
      return JSON.stringify({ content, attachments });
    },

    async set(key, value) {
      const { prefix, name } = slot(key);
      if (prefix === "dh-pin") {
        setScoped(DH_PINS_KEY, JSON.stringify({ ...loadPins(), [name]: value }));
        return;
      }
      const plain = PLAIN_KEYS[prefix];
      if (plain) {
        setScoped(plain + name, value);
        return;
      }
      const text = TEXT_KEYS[prefix];
      if (!text) return unknownKey(key);
      const { content, attachments } = JSON.parse(value) as {
        content: string;
        attachments?: Parameters<typeof saveOwnDmAttachments>[1];
      };
      setScoped(text + name, content);
      if (attachments?.length) {
        try {
          await saveOwnDmAttachments(name, attachments);
        } catch (e) {
          console.warn("[dm] could not stash attachments:", e);
        }
      }
    },

    delete(key) {
      const { prefix, name } = slot(key);
      if (prefix === "dh-pin") {
        const rest = loadPins();
        delete rest[name];
        setScoped(DH_PINS_KEY, JSON.stringify(rest));
        return;
      }
      const base = PLAIN_KEYS[prefix] ?? TEXT_KEYS[prefix];
      if (!base) return unknownKey(key);
      removeScoped(base + name);
    },
  };
}

const stores = new Map<string, DmStore>();

/** One store object per account: the SDK keys its locks and read caches by it. */
export function dmStore(): DmStore {
  const account = getActiveAccountId() ?? "";
  let store = stores.get(account);
  if (!store) stores.set(account, (store = createDmStore()));
  return store;
}
