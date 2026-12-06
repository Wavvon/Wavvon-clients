import { test, expect } from "@playwright/test";
import { openHubAdminSection } from "../helpers/settings";
import { createChannel, expectInHub, listRow, uniqueName } from "./helpers/live";

// P34 — the Integrations tab (incoming webhooks). Listing used GET
// /admin/webhooks and regenerate used PATCH /admin/webhooks/{id}, but the
// server only defined POST/DELETE, so opening the tab 405'd ("Method Not
// Allowed"). The server now serves list + regenerate.

async function openIntegrations(page: import("@playwright/test").Page) {
  await page.locator(".hub-header-button").click();
  await page.getByRole("button", { name: "Hub settings" }).click();
  await openHubAdminSection(page, "Webhooks");
  await expect(page.getByRole("heading", { name: "Integrations", exact: true })).toBeVisible({ timeout: 10000 });
}

test("integrations tab loads and a webhook can be created, listed, regenerated", async ({ page }) => {
  test.setTimeout(90000);
  await page.goto("/");
  await expectInHub(page);

  // A channel to attach the webhook to.
  const channel = uniqueName("wh");
  await createChannel(page, channel);

  await openIntegrations(page);
  // The list load no longer 405s.
  await expect(page.getByText(/Method Not Allowed|HubApiError/)).toHaveCount(0);

  // Create a webhook. Incoming webhooks are their own group on the page, and
  // the form that adds one is the last line of its card.
  const section = page.locator(".vs-group", { has: page.getByRole("heading", { name: "Incoming webhooks", exact: true }) });
  await expect(section).toBeVisible({ timeout: 15000 });
  const hook = uniqueName("Hook");
  await section.getByLabel("Channel").selectOption({ label: `#${channel}` });
  await section.getByPlaceholder("Name", { exact: true }).fill(hook);
  await section.getByRole("button", { name: "Create", exact: true }).click();

  // The one-time URL is revealed, and the webhook now appears in the list
  // (proving GET /admin/webhooks works).
  await expect(section.getByText(/won't be shown again/)).toBeVisible({ timeout: 10000 });
  const row = listRow(page, `${hook} → #${channel}`);
  await expect(row).toBeVisible({ timeout: 10000 });

  // Regenerating ("New secret") returns a fresh URL (previously PATCH 405'd).
  await row.getByRole("button", { name: "New secret" }).click();
  await expect(row.getByText(/New webhook URL/)).toBeVisible({ timeout: 10000 });
});
