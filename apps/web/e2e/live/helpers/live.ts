import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { createPrivateKey, createPublicKey, randomBytes } from "node:crypto";
import type { IdentityKeyFile } from "@wavvon/sdk";
import { openSettingsSection } from "../../helpers/settings";
import { identityIdOfSeed, identityRow, keyFileFromSeed } from "../../helpers/identity";

export { identityIdOfSeed, keyFileFromSeed };

// Live-hub test constants. The owner seed is deterministic: it is the genesis
// key of the owner's identity, so the identity id is its pubkey, which is
// passed to the hub as WAVVON_OWNER_PUBKEY and lands as builtin-owner. See e2e/live/README.md for the launch recipe.
// The hub this suite drives, and the app origin it drives it from. Both are
// overridable so the suite is not tied to one machine: CI starts its own hub
// and its own vite, and pointing WAVVON_E2E_HUB_URL at a path-hosted
// `/hub/<slug>` is how the same 57 specs cover that path too.
//
// They were consts, and that is the whole reason the live suite only ever ran
// on a laptop where someone had started a hub by hand.
export const HUB_URL = process.env.WAVVON_E2E_HUB_URL ?? "http://localhost:3000";
export const APP_URL = process.env.WAVVON_E2E_APP_URL ?? "http://localhost:1421";
export const OWNER_SEED_HEX =
  "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
export const OWNER_PUBKEY =
  "03a107bff3ce10be1d70dd18e74bc09967e4d6309ba50d5f1ddc8664125531b8";
export const OWNER_NAME = "Owner E2E";

// Unique per-run suffix so tests can re-run against a persistent hub DB
// without name collisions.
export function uniqueName(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

// The app reloads itself once per page load when the prefs pull brings back a
// setting that is only read at boot (App.tsx PREFS_RELOAD_FLAG, language and
// theme). The pull lands a few round trips after the hub header renders, so
// under a spec that reload arrives mid-interaction: a menu opened a moment
// earlier closes under the test, and an in-flight page.evaluate loses its
// execution context. Claiming the flag first means the app finds the reload
// already done and skips it — addInitScript so it survives the reloads the
// specs themselves perform.
export async function claimPrefsReload(page: Page): Promise<void> {
  const claim = () => {
    try { sessionStorage.setItem("wavvon.prefsReloaded", "1"); } catch { /* no storage */ }
  };
  await page.addInitScript(claim);
  await page.evaluate(claim).catch(() => { /* nothing loaded yet */ });
}

/** Puts an identity on this browser the way the app stores one, and makes it active. */
export async function installIdentity(page: Page, file: IdentityKeyFile, label = "E2E"): Promise<void> {
  const row = identityRow(file, label, 0);
  await page.evaluate(async ({ row }) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("wavvon");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("identity", "readwrite");
      tx.objectStore("identity").put(row);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    localStorage.setItem("wavvon:active_account_id", row.id);
  }, { row });
}

/**
 * Settings → Identity & recovery → Choose a home hub: the joined hub becomes
 * the identity's home hub, which DMs and linking need (voice does not). Nothing picks
 * one by itself any more (identity-control-ux.md §1).
 */
export async function chooseHomeHub(page: Page, hubUrl: string = HUB_URL): Promise<void> {
  await page.locator(".user-menu-trigger:visible").click();
  await page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
  await openSettingsSection(page, "Recovery");
  await page.locator(".settings-content").getByRole("button", { name: "Choose a home hub" }).first().click();
  const wizard = page.locator(".recovery-wizard");
  await wizard.getByRole("checkbox", { name: new URL(hubUrl).host }).check();
  await wizard.getByRole("button", { name: "Save home hubs" }).click();
  // Saving the hubs alone signs the list; the wizard then moves on to recovery,
  // which the specs leave unset.
  await expect(wizard.getByRole("heading", { name: "Simple recovery" })).toBeVisible({ timeout: 20000 });
  await page.keyboard.press("Escape");
}

// Puts the identity of `seedHex` on this browser, joins the hub, dismisses
// the display-name prompt if it appears, and makes the hub the identity's
// home hub unless `opts.homeHub` is false.
export async function onboardWithSeed(
  page: Page,
  seedHex: string,
  displayName: string,
  inviteCode?: string,
  hubUrl: string = HUB_URL,
  opts: { homeHub?: boolean } = {},
): Promise<void> {
  await page.goto("/");
  await claimPrefsReload(page);
  try {
    await page.getByRole("button", { name: /^Create a/ }).waitFor({ timeout: 20000 });
  } catch (e) {
    const body = await page.locator("body").innerText().catch(() => "<no body>");
    throw new Error(`Identity setup screen never appeared. Body text: ${body.slice(0, 400)}`, { cause: e });
  }
  await installIdentity(page, await keyFileFromSeed(seedHex));
  await page.reload();

  // WelcomeScreen: single URL input + "Join hub". The main layout is
  // rendered *behind* the welcome overlay, so wait for the overlay itself
  // to go away — not for layout chrome to appear. Fresh hubs default to
  // invite_only=true (hub 10f3e2d, 2026-07-06) — a brand-new identity with
  // no roles yet needs a `/join/<code>` link (parseHubInput extracts the
  // code), not the bare host, or /auth/verify 403s.
  // `hubUrl` defaults to the suite's own hub. It is a parameter because the
  // far side of an alliance needs a browser on the *other* hub, and one
  // identity cannot stand on both ends of a room — the relay keys its
  // participants by pubkey, so the same identity twice is one participant.
  const joinInput = inviteCode ? `${hubUrl}/join/${inviteCode}` : hubUrl;
  await page.getByPlaceholder(/hub\.example\.com/).fill(joinInput);
  await page.getByRole("button", { name: "Join hub" }).click();
  // A hub with a join application shows its questions before joining; going
  // past them is the joiner's choice, made here. Polled rather than awaited,
  // so the specs whose hub takes no application pay nothing for it.
  const joinAndApply = page.getByRole("button", { name: "Join and apply" });
  await expect(async () => {
    if (await joinAndApply.isVisible()) await joinAndApply.click();
    await expect(page.getByRole("button", { name: "Join hub" })).toBeHidden({ timeout: 1000 });
  }).toPass({ timeout: 20000 });

  // First join with no display name on the hub triggers the prompt.
  const namePrompt = page.getByText("What should we call you?");
  await namePrompt.waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
  if (await namePrompt.isVisible()) {
    await page.getByPlaceholder("Your name").fill(displayName);
    await page.getByRole("button", { name: "Save name" }).click();
  }
  await expectInHub(page);
  // Only the owner is an admin here, and only an admin is offered the wizard —
  // so only the owner pays the wait for it.
  await dismissHubSetupWizard(page, seedHex === OWNER_SEED_HEX ? 10000 : 0);
  if (opts.homeHub !== false) await chooseHomeHub(page, hubUrl);
}

// A hub with no channels greets whoever can create them with the first-boot
// template picker, and its overlay swallows every click behind it.
//
// No spec had ever seen it: they were written against a dev hub that already
// had channels. A genuinely fresh hub — which is what CI creates on every run,
// and what a new operator sees — fails the very first ".hub-header-button"
// click with "modal-overlay intercepts pointer events". Dismissing it here
// rather than per spec means the "don't nag again" flag lands in the owner
// storageState that live-setup saves, so the rest of the suite never meets it.
//
// `waitMs` is why the first CI run never finished: the gate cannot decide
// until the channel list arrives, so on a loaded runner the dialog lands a beat
// after the header that `expectInHub` waits for. Sampling `isVisible()` once
// missed it, the flag never reached the saved storageState, and every spec then
// met an overlay that swallows clicks — 30 to 120 seconds of timeout each until
// the job hit its 90-minute cap. The neighbouring prompts in this file wait for
// exactly this reason. Zero for anyone who cannot be offered it.
export async function dismissHubSetupWizard(page: Page, waitMs = 0): Promise<void> {
  const wizard = page
    .getByRole("dialog")
    .filter({ hasText: "How do you want to use this hub?" });
  if (waitMs > 0) {
    await wizard.waitFor({ state: "visible", timeout: waitMs }).catch(() => {});
  }
  if (!(await wizard.isVisible().catch(() => false))) return;
  await wizard.getByRole("button", { name: /Start blank/ }).click();
  await expect(wizard).toBeHidden({ timeout: 15000 });
}

// Assert the main hub UI is active: welcome overlay gone, sidebar present,
// and the hub session actually restored (the header shows the real hub
// name, not the "Hub" placeholder used while no hub is connected).
export async function expectInHub(page: Page): Promise<void> {
  await claimPrefsReload(page);
  await expect(page.getByRole("button", { name: "Join hub" })).toBeHidden({
    timeout: 15000,
  });
  await expect(page.locator(".hub-header-button")).toBeVisible({ timeout: 15000 });
  await expect(page.locator(".hub-header-name")).not.toHaveText("Hub", {
    timeout: 15000,
  });
}

/** A 32-byte hex seed nobody else in the run will have. */
export function randomSeedHex(): string {
  return Array.from({ length: 32 }, () =>
    Math.floor(Math.random() * 256).toString(16).padStart(2, "0"),
  ).join("");
}

// A raw Ed25519 seed is the identity, and its public key is what peers sort
// on: in a camera mesh the lower key makes the offer. The owner's key is
// fixed and low, so a random member almost never sorts first and that half of
// the mesh went untested (clients#771). This finds a seed whose key sorts
// below `bound`; about one try in 70 for the owner's key, all local.
export function seedWithKeyBelow(bound: string): string {
  const pkcs8Prefix = Buffer.from("302e020100300506032b657004220420", "hex");
  for (;;) {
    const seed = randomBytes(32);
    const key = createPrivateKey({ key: Buffer.concat([pkcs8Prefix, seed]), format: "der", type: "pkcs8" });
    const pubkey = createPublicKey(key).export({ format: "der", type: "spki" }).subarray(-32).toString("hex");
    if (pubkey < bound) return seed.toString("hex");
  }
}

// Onboard a brand-new random identity in a fresh context (a plain member,
// not the owner). Caller is responsible for context.close().
//
// `hub` points it at another hub — the allied one, for the specs that need a
// real client on both ends of a federated room. That hub mints its own
// invite, so it is passed in rather than looked up here.
export async function newMemberPage(
  browser: Browser,
  displayName: string,
  hub?: { url: string; inviteCode: string },
  seed: string = randomSeedHex(),
  opts: { homeHub?: boolean } = {},
): Promise<{ context: BrowserContext; page: Page }> {
  // @playwright/test applies the project's use{} options (including the
  // owner storageState!) to browser.newContext — override with a blank
  // state so this really is a first-run identity.
  const context = await browser.newContext({
    baseURL: APP_URL,
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  const inviteCode = hub ? hub.inviteCode : await ensureInviteCode(browser);
  await onboardWithSeed(page, seed, displayName, inviteCode, hub?.url, opts);
  return { context, page };
}

// A sidebar channel button, tolerant of the "…, N unread messages" suffix
// the accessible name gains when the channel has unread activity.
export function channelButton(page: Page, name: string) {
  return page
    .getByRole("button", { name: new RegExp(`^${name}(,| )|^${name}$`) })
    .first();
}

// Authenticated REST call against the hub, using the page's own session
// token. For test SETUP only (e.g. creating a custom role where the web UI
// has no creation surface yet) — assertions should go through the UI.
export async function hubApi<T = unknown>(
  page: Page,
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<T> {
  // One retry past a navigation: an evaluate racing a page load dies as
  // "Execution context was destroyed" and its fetch as "Failed to fetch",
  // neither of which says anything about the hub. A second failure is real
  // and is thrown.
  try {
    return await hubApiOnce<T>(page, path, init);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (!/Execution context was destroyed|Failed to fetch/.test(message)) throw e;
    await page.waitForLoadState("domcontentloaded");
    return await hubApiOnce<T>(page, path, init);
  }
}

async function hubApiOnce<T>(
  page: Page,
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<T> {
  return (await page.evaluate(
    async ({ hubUrl, path, method, body }) => {
      // The restored session re-authenticates asynchronously on load —
      // poll briefly until the fresh token lands in storage. Per-account
      // namespacing (clients f93e8c0, 2026-07-11 — utils/accountScope.ts)
      // means every key lives under `wavvon:acct:<accountId>:<key>`, not the
      // bare key.
      let token: string | null = null;
      for (let i = 0; i < 50 && !token; i++) {
        const accountId = localStorage.getItem("wavvon:active_account_id");
        const hubId = accountId ? localStorage.getItem(`wavvon:acct:${accountId}:wavvon:active_hub`) : null;
        token = accountId && hubId
          ? sessionStorage.getItem(`wavvon:acct:${accountId}:wavvon:token:${hubId}`) ??
            localStorage.getItem(`wavvon:acct:${accountId}:wavvon:token:${hubId}`)
          : null;
        if (!token) await new Promise((r) => setTimeout(r, 200));
      }
      const res = await fetch(`${hubUrl}${path}`, {
        method: method ?? "GET",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
      const text = await res.text();
      return text ? JSON.parse(text) : null;
    },
    { hubUrl: HUB_URL, path, method: init?.method, body: init?.body },
  )) as T;
}

// Reads a per-account-scoped localStorage value (utils/accountScope.ts:
// `wavvon:acct:<accountId>:<key>`), resolving the active account id itself
// from `wavvon:active_account_id` — the same namespacing hubApi's token
// lookup relies on. Returns null if there's no active account or no value.
export async function scopedLocalStorageItem(page: Page, key: string): Promise<string | null> {
  return page.evaluate((key) => {
    const accountId = localStorage.getItem("wavvon:active_account_id");
    return accountId ? localStorage.getItem(`wavvon:acct:${accountId}:${key}`) : null;
  }, key);
}

// A single unlimited-use invite code, minted once per test process and
// reused by every newMemberPage call (fresh hubs default to invite_only=true
// — see onboardWithSeed). Reuses the owner's saved session (the "live"
// project's own storageState) rather than a full re-onboard, so this is
// cheap after the first call.
let cachedInviteCode: Promise<string> | null = null;

async function ensureInviteCode(browser: Browser): Promise<string> {
  if (!cachedInviteCode) {
    cachedInviteCode = (async () => {
      const context = await browser.newContext({
        baseURL: APP_URL,
        storageState: "e2e/.auth/owner.json",
      });
      try {
        const page = await context.newPage();
        await page.goto("/");
        await expectInHub(page);
        const invite = await hubApi<{ code: string }>(page, "/invites", {
          method: "POST",
          body: {},
        });
        return invite.code;
      } finally {
        await context.close();
      }
    })();
  }
  return cachedInviteCode;
}

// Create a channel via the hub-name dropdown → "Create…" modal.
// channelType is the visible label in the type <select> ("Text", "Forum",
// "Room Creator", "Category", ...). Returns the channel name.
export async function createChannel(
  page: Page,
  name: string,
  channelType?: string,
): Promise<string> {
  await page.locator(".hub-header-button").click();
  await page.getByRole("button", { name: "Create…" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  if (channelType) {
    await dialog.locator("select").selectOption({ label: channelType });
  }
  await dialog.getByPlaceholder(/channel-name|category-name/).fill(name);
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  return name;
}

/**
 * Go through with the app's own confirmation dialog.
 *
 * Destructive admin actions used to raise `window.confirm()`, which a spec
 * accepted with `page.on("dialog", d => d.accept())`. They now raise a dialog
 * the app draws, so nothing native fires and that handler silently never runs
 * — the click lands, the modal opens, and the assertion waits for a row that
 * is still there. Call this right after the click instead.
 */
export async function confirmInApp(page: Page): Promise<void> {
  const modal = page.locator(".confirm-modal");
  await modal.waitFor({ state: "visible", timeout: 10_000 });
  // The confirm is the last button in the actions row; cancel is the first.
  await modal.locator(".confirm-modal-actions button").last().click();
  await modal.waitFor({ state: "hidden", timeout: 10_000 });
}

/**
 * One settings row. Every row is open on its page, so this is what to use for
 * the title, the `.setting-row-state` line, the `meta` count and the form.
 */
export function settingRow(page: Page, title: string | RegExp) {
  return page
    .locator(".setting-row")
    .filter({ has: page.locator(".setting-row-title", { hasText: title }) })
    .first();
}

/**
 * Waits for a settings row and returns it, so the caller can scope its queries
 * to it. Rows are always open (Wavvon-clients#580); the name is kept so the
 * specs that reach a control through its row read as before.
 */
/** A row of a settings card (a sound, a sticker pack), found by its title. */
export function listRow(page: Page, title: string | RegExp) {
  return page
    .locator(".vs-row-group")
    .filter({ has: page.locator(".vs-row-title", { hasText: title }) })
    .first();
}

export async function openSettingRow(page: Page, title: string | RegExp) {
  const row = settingRow(page, title);
  await expect(row).toBeVisible({ timeout: 15000 });
  return row;
}

/**
 * Adds a soundboard clip the way a person does (H-Suono): "+ Add a sound",
 * pick a file, keep the piece the page starts with, name it, add it. The
 * client decodes and re-encodes the file, so it has to be real audio.
 */
export async function addSoundboardClip(page: Page, name: string, file: { name: string; mimeType: string; buffer: Buffer }) {
  await page.locator('input[type="file"][aria-label="+ Add a sound"]').setInputFiles(file);
  await expect(page.locator(".sc-handle-end")).toBeVisible({ timeout: 15000 });
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Add to the soundboard" }).click();
  await expect(listRow(page, name)).toBeVisible({ timeout: 20000 });
}

// Without a camera permission the preview area holds the button that asks
// for it; with one, the preview starts by itself.
export async function startCameraPreview(page: Page) {
  const allow = page.getByRole("button", { name: "Allow camera" });
  const video = page.locator(".vs-cam-swatch video");
  await expect(allow.or(video)).toBeVisible({ timeout: 10000 });
  if (await allow.isVisible()) await allow.click();
  await expect(video).toBeVisible({ timeout: 15000 });
  return video;
}

/** Opens the permission section called `name` in `scope`, as a person
 *  would, by its heading: the role editor and the channel overwrites tab group
 *  permissions into sections, closed unless something in them is set. */
export async function openPermissionSection(scope: Locator, name: string): Promise<void> {
  const headers = scope.locator(".permission-section > button");
  await expect(headers.first()).toBeVisible();
  // A hub without `permissions.categories` serves one section holding all.
  const named = headers.filter({ hasText: name });
  const header = (await named.count()) ? named : headers.first();
  await expect(header).toHaveCount(1);
  if ((await header.getAttribute("aria-expanded")) !== "true") await header.click();
  await expect(header).toHaveAttribute("aria-expanded", "true");
}

/** Hub settings, Roles: the roles in their groups. */
export async function openRolesAdmin(page: Page): Promise<void> {
  await page.locator(".hub-header-button").click();
  await page.getByRole("button", { name: "Hub settings" }).click();
  await page.locator(".settings-menu").getByRole("button", { name: "Roles", exact: true }).click();
  await expect(page.getByRole("button", { name: "+ New role", exact: true })).toBeVisible();
}

/** Opens `name`'s own page, the second level of Roles, and returns the page.
 *  The built-in everyone role is listed as "@everyone". */
export async function selectRole(page: Page, name: string): Promise<Locator> {
  await page.getByRole("button", { name: `Edit ${name}`, exact: true }).click();
  await expect(page.locator(".settings-page-title")).toHaveText(name);
  return page.locator(".settings-content");
}

/** "+ New role" opens the page of a role not made yet; this names it and saves,
 *  which makes it, then returns the page, on its Appearance tab. */
export async function createRoleInEditor(page: Page, name: string): Promise<Locator> {
  await page.getByRole("button", { name: "+ New role", exact: true }).click();
  const editor = page.locator(".settings-content");
  await expect(page.locator(".settings-page-title")).toHaveText("New role");
  await editor.getByRole("textbox", { name: "Name", exact: true }).fill(name);
  await saveRole(page);
  await expect(page.locator(".settings-page-title")).toHaveText(name);
  return editor;
}

/** Saves the page's draft through the shell's one Save. */
export async function saveRole(page: Page): Promise<void> {
  const notice = page.locator(".settings-save-notice");
  await notice.getByRole("button", { name: "Save", exact: true }).click();
  await expect(notice).toContainText("Saved", { timeout: 10000 });
}

/** Deletes the role whose page is open, through the app's confirmation. */
export async function deleteSelectedRole(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Delete role", exact: true }).click();
  await confirmInApp(page);
  await expect(page.getByRole("button", { name: "+ New role", exact: true })).toBeVisible({ timeout: 10000 });
}

/** Opens the first camera someone else has on: everyone sees that it is on, and
 *  its picture comes on a click. */
export async function openTheirCamera(viewer: Page): Promise<void> {
  await viewer.locator(".voice-tile-open-camera").first().click({ timeout: 30_000 });
}
