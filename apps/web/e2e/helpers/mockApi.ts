import type { Page, Route } from "@playwright/test";
import { IDENTITY_DB_VERSION, identityRow, keyFileFromSeed } from "./identity";

const HUB_URL = "http://localhost:3000";
const HUB_ID = "test-hub-id";
const TOKEN = "test-token";
// The genesis key of the mocked identity; the mock API stubs all hub calls,
// so nothing checks it against a real challenge/verify.
const SEED_HEX = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
// The identity id (the genesis key's pubkey), the account id on the device.
// Precomputed because the init script runs before any app code loads.
const PUBKEY = "3ccd241cffc9b3618044b97d036d8614593d8b017c340f1dee8773385517654b";

/** Writes an identity row before the app opens the database, the way store.ts keeps it. */
function putIdentityScript({ row, version }: { row: ReturnType<typeof identityRow>; version: number }) {
  const open = indexedDB.open("wavvon", version);
  open.onupgradeneeded = () => {
    const db = open.result;
    if (!db.objectStoreNames.contains("identity")) db.createObjectStore("identity", { keyPath: "id" });
    if (!db.objectStoreNames.contains("keystore")) db.createObjectStore("keystore");
  };
  open.onsuccess = () => {
    const db = open.result;
    const tx = db.transaction("identity", "readwrite");
    // An existing row is the app's own by now (keys it rotated, a label it
    // changed): the init script re-runs on every navigation and must not undo it.
    const store = tx.objectStore("identity");
    const get = store.get(row.id);
    get.onsuccess = () => { if (!get.result) store.put(row); };
    tx.oncomplete = () => db.close();
  };
}

export async function injectSession(page: Page) {
  const row = identityRow(await keyFileFromSeed(SEED_HEX), "Primary", 1);
  await page.addInitScript(putIdentityScript, { row, version: IDENTITY_DB_VERSION });
  await page.addInitScript(
    ({ hubId, hubUrl, token, pubkey }) => {
      // Multi-account: per-user localStorage is namespaced per account
      // (utils/accountScope.ts), keyed by the identity id.
      const scoped = (key: string) => `wavvon:acct:${pubkey}:${key}`;
      // Init scripts re-run after every navigation, including the reload an
      // account switch performs — only seed the pointer when absent so the
      // re-run can't undo a switch made by the test.
      if (!localStorage.getItem("wavvon:active_account_id")) {
        localStorage.setItem("wavvon:active_account_id", pubkey);
      }
      // Saved hubs list
      localStorage.setItem(
        scoped("wavvon:saved_hubs"),
        JSON.stringify([
          {
            hub_id: hubId,
            hub_name: "Test Hub",
            hub_url: hubUrl,
            hub_icon: null,
            remember_token: true,
          },
        ])
      );
      // Active hub
      localStorage.setItem(scoped("wavvon:active_hub"), hubId);
      // Auth token (remember_token=true → localStorage)
      localStorage.setItem(scoped(`wavvon:token:${hubId}`), token);
    },
    { hubId: HUB_ID, hubUrl: HUB_URL, token: TOKEN, pubkey: PUBKEY }
  );
}

// A second on-device account for multi-account specs.
const SEED2_HEX = "ffeeddccbbaa99887766554433221100ffeeddccbbaa99887766554433221100";
const PUBKEY2 = "2e4e83fdb2d88f88c5f03e663c39ea3f9c7536312b62a2b09a95712dccf11a40";
export const ACCOUNT1 = { pubkey: PUBKEY, label: "Primary" };
export const ACCOUNT2 = { pubkey: PUBKEY2, label: "Secondary" };

// Seeds TWO accounts. The init script re-runs after every navigation
// (including the reload switchAccount performs), so the active-account
// pointer is only seeded when absent — otherwise the re-run would undo the
// switch under test.
export async function injectTwoAccountSession(page: Page) {
  await injectSession(page);
  const row = identityRow(await keyFileFromSeed(SEED2_HEX), "Secondary", 2);
  await page.addInitScript(putIdentityScript, { row, version: IDENTITY_DB_VERSION });
  await page.addInitScript(
    ({ hubId, hubUrl, token, pubkey2 }) => {
      const scoped = (key: string) => `wavvon:acct:${pubkey2}:${key}`;
      localStorage.setItem(
        scoped("wavvon:saved_hubs"),
        JSON.stringify([
          { hub_id: hubId, hub_name: "Test Hub", hub_url: hubUrl, hub_icon: null, remember_token: true },
        ])
      );
      localStorage.setItem(scoped("wavvon:active_hub"), hubId);
      localStorage.setItem(scoped(`wavvon:token:${hubId}`), token);
    },
    { hubId: HUB_ID, hubUrl: HUB_URL, token: TOKEN, pubkey2: PUBKEY2 }
  );
}

export function hubRoute(path: string) {
  return `${HUB_URL}${path}`;
}

export async function mockJson(page: Page, url: string, body: unknown, method = "GET") {
  await page.route(url, (route: Route) => {
    if (route.request().method() === method) {
      void route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    } else {
      void route.continue();
    }
  });
}

export async function mockEmpty(page: Page, url: string, method = "POST") {
  await page.route(url, (route: Route) => {
    if (route.request().method() === method) {
      void route.fulfill({ status: 204, body: "" });
    } else {
      void route.continue();
    }
  });
}

export { HUB_URL, HUB_ID, TOKEN };
