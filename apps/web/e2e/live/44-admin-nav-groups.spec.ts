import { test, expect } from "@playwright/test";
import { expectInHub } from "./helpers/live";
import { openHubAdminSection } from "../helpers/settings";

// P44 — hub settings are one fixed menu in six groups, each page titled with
// its menu entry (Wavvon-clients#580).

async function openHubSettings(page: import("@playwright/test").Page) {
  await page.locator(".hub-header-button").click();
  await page.getByRole("button", { name: "Hub settings" }).click();
}

test("hub settings show their groups and entries in the left menu", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);
  await openHubSettings(page);
  const menu = page.locator(".settings-menu");
  await expect(menu.getByRole("button", { name: "Hub card", exact: true })).toBeVisible({ timeout: 10000 });
  for (const entry of ["Behaviour", "Who can join", "Invites", "Members", "Roles", "Reports", "Emoji", "Alliances", "Integrations"]) {
    await expect(menu.getByRole("button", { name: entry, exact: true })).toBeVisible();
  }
});

test("entries navigate, and the page title is the menu label", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);
  await openHubSettings(page);
  await openHubAdminSection(page, "Roles");
  await expect(page.getByRole("heading", { name: "Roles", exact: true })).toBeVisible({ timeout: 10000 });
  await openHubAdminSection(page, "Invites");
  await expect(page.getByRole("heading", { name: "Invites" })).toBeVisible();
});

test("a change shows the one Save notice, and leaving asks first", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);
  await openHubSettings(page);
  await openHubAdminSection(page, "Behaviour");
  await expect(page.locator(".settings-save-notice")).toHaveCount(0);
  await page.getByLabel("Show member birthdays", { exact: false }).first().click();
  await expect(page.locator(".settings-save-notice")).toContainText("1 unsaved change");
  await openHubAdminSection(page, "Members");
  await expect(page.getByRole("heading", { name: "Behaviour", exact: true })).toBeVisible();
  await page.locator(".settings-save-notice").getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator(".settings-save-notice")).toHaveCount(0);
  await openHubAdminSection(page, "Members");
  await expect(page.getByRole("heading", { name: "Members", exact: true })).toBeVisible();
});
