import { test, expect } from "@playwright/test";
import { openSettingsSection } from "../helpers/settings";
import { expectInHub } from "./helpers/live";

// P19 — a member's own certifications viewer (the badges on the Profile card). Read-only
// fan-out over GET /identity/{pubkey}/certs. The e2e owner has no certs, so
// this is a smoke test that the section renders and reports the empty state.

test("my certifications section renders", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);

  await page.locator(".user-menu-trigger:visible").click();


  await page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
  await openSettingsSection(page, "Profile");

  await expect(page.locator(".pc-label", { hasText: "Badges" })).toBeVisible();
  await expect(page.getByText("No badges yet")).toBeVisible({ timeout: 10000 });
});
