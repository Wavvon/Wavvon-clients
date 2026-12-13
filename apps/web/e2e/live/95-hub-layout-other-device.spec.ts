import { test, expect, type Page } from "@playwright/test";
import { claimPrefsReload, dismissHubSetupWizard, expectInHub, uniqueName } from "./helpers/live";

// P95 — a device without a hub does not wipe that hub's pin for the others (#685).
//
// The top bar layout syncs through the prefs blob, last writer wins, and each
// device prunes it to the hubs it has. Device B, which removed the second hub
// from itself, used to publish that pruned layout, and device A lost the
// second hub's pin. B is a copy of A's storage (same identity, same home hub)
// that drops the hub locally, then creates a folder, so A can tell B's layout
// has arrived: A must see B's folder and still have the hub pinned.
//
// Needs the second hub P77 uses; skipped without it.

const SECOND = process.env.WAVVON_E2E_SECOND_HUB_URL;

const layoutOf = (page: Page) =>
  page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.endsWith("wavvon.hubLayout"));
    return key ? (JSON.parse(localStorage.getItem(key)!) as { folders: { name: string }[]; pinned: string[] }) : null;
  });

const hubIdOf = (page: Page, url: string) =>
  page.evaluate((u) => {
    const key = Object.keys(localStorage).find((k) => k.endsWith("wavvon:saved_hubs"));
    const hubs = key ? (JSON.parse(localStorage.getItem(key)!) as { hub_id: string; hub_url: string }[]) : [];
    return hubs.find((h) => h.hub_url.replace(/\/$/, "") === u.replace(/\/$/, ""))?.hub_id ?? null;
  }, url);

function drawerRow(page: Page, url: string) {
  return page.locator(`.hub-drawer-open[title*="${new URL(url).host}"]`).first();
}

async function openDrawer(page: Page) {
  if (await page.getByRole("dialog", { name: "Your hubs" }).isVisible().catch(() => false)) return;
  await page.locator(".top-bar-hubs:visible").click();
  await expect(page.getByRole("dialog", { name: "Your hubs" })).toBeVisible();
}

test("a device without a hub keeps that hub's pin for the others", async ({ page, browser }) => {
  test.skip(!SECOND, "needs a second hub: set WAVVON_E2E_SECOND_HUB_URL");
  test.setTimeout(180000);

  await page.goto("/");
  await expectInHub(page);
  // A: in the second hub, and that hub pinned.
  if (!(await hubIdOf(page, SECOND!))) {
    await openDrawer(page);
    await page.getByRole("dialog", { name: "Your hubs" }).getByRole("button", { name: "Join a hub" }).click();
    await page.getByRole("dialog").getByRole("textbox").fill(SECOND!);
    await page.getByRole("dialog").getByRole("textbox").press("Enter");
    await expect.poll(() => hubIdOf(page, SECOND!), { timeout: 20000 }).not.toBeNull();
    await dismissHubSetupWizard(page, 3000);
  }
  const secondId = (await hubIdOf(page, SECOND!))!;
  await openDrawer(page);
  const pin = drawerRow(page, SECOND!).locator("xpath=..").locator('[aria-label^="Pin "]');
  if (await pin.isVisible().catch(() => false)) await pin.click();
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await layoutOf(page))?.pinned ?? [], { timeout: 10000 }).toContain(secondId);
  // Let A's layout reach the home hub before B starts from it.
  await page.waitForTimeout(6000);
  const state = await page.context().storageState({ indexedDB: true });
  const b = await browser.newContext({ storageState: state });
  const other = await b.newPage();
  try {
    await other.goto("/");
    await expectInHub(other);
    // B: drop the second hub from this device only, then make an edit of its own.
    await openDrawer(other);
    await drawerRow(other, SECOND!).click({ button: "right" });
    await other.getByText("Remove from this device").first().click();
    await other.locator(".modal-actions .btn-primary.danger").click();
    await expect.poll(() => hubIdOf(other, SECOND!), { timeout: 10000 }).toBeNull();
    await dismissHubSetupWizard(other, 3000);
    const folder = uniqueName("B folder").slice(0, 30);
    await openDrawer(other);
    await other.getByRole("button", { name: "New folder" }).click();
    await other.getByLabel("Folder name").fill(folder);
    await other.getByRole("button", { name: "Create", exact: true }).click();
    await other.keyboard.press("Escape");
    await expect.poll(async () => (await layoutOf(other))?.folders.map((f) => f.name) ?? [], { timeout: 10000 }).toContain(folder);
    // A pulls at start: B's folder arrives, and the second hub stays pinned.
    await expect
      .poll(async () => {
        await claimPrefsReload(page);
        await page.reload();
        await expectInHub(page);
        return (await layoutOf(page))?.folders.map((f) => f.name) ?? [];
      }, { timeout: 60000, intervals: [3000] })
      .toContain(folder);
    expect((await layoutOf(page))?.pinned ?? []).toContain(secondId);
  } finally {
    await b.close();
  }
});
