import { test, expect } from "@playwright/test";
import { openHubAdminSection } from "../helpers/settings";
import { expectInHub } from "./helpers/live";

// P40 — incoming + outgoing webhooks now live together under one Integrations
// tab (#19), instead of two separate admin tabs.

async function openIntegrations(page: import("@playwright/test").Page) {
  await page.locator(".hub-header-button").click();
  await page.getByRole("button", { name: "Hub settings" }).click();
  await openHubAdminSection(page, "Webhooks");
  await expect(page.getByRole("heading", { name: "Integrations", exact: true })).toBeVisible({ timeout: 10000 });
}

test("Integrations tab shows both incoming and outgoing webhooks", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);
  await openIntegrations(page);
  // Both are groups of the one page (H-Integrazioni), each with its own
  // heading and the form that adds one.
  for (const [group, add] of [["Incoming webhooks", "Create"], ["Outgoing webhooks", "Add"]]) {
    const section = page.locator(".vs-group", { has: page.getByRole("heading", { name: group, exact: true }) });
    await expect(section).toBeVisible({ timeout: 10000 });
    await expect(section.getByRole("button", { name: add, exact: true })).toBeVisible();
  }
});

test("there is no separate Outgoing Webhooks admin tab", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);
  await page.locator(".hub-header-button").click();
  await page.getByRole("button", { name: "Hub settings" }).click();
  // The tab nav no longer offers a standalone Outgoing Webhooks tab.
  await expect(
    page.locator(".settings-shell").getByRole("button", { name: "Outgoing webhooks", exact: true }),
  ).toHaveCount(0);
});
