import { test, expect, type Page } from "@playwright/test";
import { openSettingsSection } from "../helpers/settings";
import { expectInHub, HUB_URL, newMemberPage, uniqueName } from "./helpers/live";

// P27 — the home hub. Nothing picks one: the identity starts with none, and
// until the user chooses one, direct messages, linking and recovery are shown
// disabled with the reason (identity-control-ux.md §1-2). The owner chose this
// hub during setup (helpers/live.ts chooseHomeHub), signed by its master
// device; the page reads it back from the hub.

async function openIdentity(page: Page) {
  await page.locator(".user-menu-trigger:visible").click();
  await page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
  await openSettingsSection(page, "Identity & recovery");
  await expect(page.getByRole("heading", { name: "Identity & recovery" })).toBeVisible({ timeout: 10000 });
}

const HUB_HOST = new URL(HUB_URL).host;

test("the chosen home hub is read back from the hub", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);
  await openIdentity(page);
  await expect(page.getByText(HUB_HOST).first()).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole("button", { name: "Choose a home hub" })).toHaveCount(0);

  // Not a local echo: a reload reads the signed list from the hub again.
  await page.reload();
  await expectInHub(page);
  await openIdentity(page);
  await expect(page.getByText(HUB_HOST).first()).toBeVisible({ timeout: 10000 });
});

test("an identity with no home hub is told what is off and why", async ({ browser }) => {
  test.setTimeout(90000);
  const { context, page } = await newMemberPage(browser, uniqueName("Homeless"), undefined, undefined, { homeHub: false });
  try {
    await openIdentity(page);
    await expect(page.getByText(/You have no home hub\. Direct messages, linked devices and recovery are off/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Choose a home hub" }).first()).toBeEnabled();

    // Devices: linking is shown, disabled, with the reason.
    await openSettingsSection(page, "Devices");
    await expect(page.getByRole("button", { name: "Link a device" })).toBeDisabled();
    await expect(page.getByText("Choose a home hub first.").first()).toBeVisible();
  } finally {
    await context.close();
  }
});
