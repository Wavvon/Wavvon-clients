import { test, expect } from "@playwright/test";
import { openSettingsSection } from "../helpers/settings";
import { expectInHub, HUB_URL } from "./helpers/live";

// P27 — home-hub designation write. The owner publishes a master-signed
// HomeHubList to the hub and it round-trips back on reload (proving the signed
// envelope was accepted and stored). Previously web could only read it.

async function openHomeHubs(page: import("@playwright/test").Page) {
  await page.locator(".user-menu-trigger:visible").click();

  await page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
  await openSettingsSection(page, "Home hubs");
  const section = page.locator(".home-hubs-section");
  await expect(section).toBeVisible({ timeout: 10000 });
  return section;
}

async function saveHomeHubs(page: import("@playwright/test").Page) {
  const notice = page.locator(".settings-save-notice");
  await notice.getByRole("button", { name: "Save", exact: true }).click();
  await expect(notice.getByText("Saved")).toBeVisible({ timeout: 10000 });
}

const HUB_HOST = new URL(HUB_URL).host;

test("publish a home-hub list and read it back", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);

  let section = await openHomeHubs(page);

  // Signing in publishes this hub as the first home hub on its own, so there
  // is no first write left to make and no "Add this hub" button to click.
  // The round-trip is proven by emptying the published list and putting it
  // back: every assertion below reads what the hub serves, since the section
  // loads from getHomeHubDesignation rather than from local state.
  await expect(section.getByText(HUB_HOST, { exact: false }).first()).toBeVisible({ timeout: 10000 });
  await section.getByRole("button", { name: "Remove" }).first().click();
  await saveHomeHubs(page);

  // An emptied list stays empty — nothing is added back on the next load.
  await page.reload();
  await expectInHub(page);
  section = await openHomeHubs(page);
  await expect(section.getByText(HUB_HOST, { exact: false })).toHaveCount(0);

  // Put it back, so the DM specs later in the file still have a home hub.
  await section.getByRole("combobox", { name: "Home hub URL" }).fill(HUB_URL);
  await section.getByRole("button", { name: "Add", exact: true }).click();
  await saveHomeHubs(page);

  // Reload: the hub must serve it again, marked main, which only
  // happens if the signed write stuck.
  await page.reload();
  await expectInHub(page);
  section = await openHomeHubs(page);
  await expect(section.getByText(HUB_HOST, { exact: false }).first()).toBeVisible({ timeout: 10000 });
  await expect(section.getByText("· main", { exact: false }).first()).toBeVisible();
});
