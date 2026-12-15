import { test, expect } from "@playwright/test";
import { openSettingsSection } from "../helpers/settings";
import { expectInHub, scopedLocalStorageItem } from "./helpers/live";

// P41 — voice join/leave sound cues (#9) have a Settings toggle. Actual audio
// can't be asserted headless, so we cover the preference wiring (default on +
// persistence), which gates the tones App plays on join/leave.

async function openNotifications(page: import("@playwright/test").Page) {
  await page.locator(".user-menu-trigger:visible").click();

  await page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
  await openSettingsSection(page, "Notifications");
}

test("voice sounds default on and the toggle is present", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);
  await openNotifications(page);
  const cb = page.getByRole("switch", { name: "Voice sounds" });
  await expect(cb).toBeVisible({ timeout: 10000 });
  await expect(cb).toBeChecked();
});

test("disabling voice sounds persists to localStorage", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);
  await openNotifications(page);
  const cb = page.getByRole("switch", { name: "Voice sounds" });
  await cb.uncheck();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => scopedLocalStorageItem(page, "wavvon.voiceSounds"))
    .toBe("0");
});
