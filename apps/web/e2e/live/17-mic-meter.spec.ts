import { test, expect } from "@playwright/test";
import { openSettingsSection } from "../helpers/settings";
import { expectInHub } from "./helpers/live";

// P17 — mic level bar behind the sensitivity line in Settings → Voice and
// video (client-only; getUserMedia + AnalyserNode). Chromium's fake capture
// device feeds a tone, which is enough to drive the bar.

test("mic test meter renders and toggles", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);

  await page.locator(".user-menu-trigger:visible").click();


  await page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
  await openSettingsSection(page, "Voice");

  // The sensitivity line sits on the level bar: the setting and the evidence
  // for it are one control.
  const line = page.getByRole("slider", { name: "Sensitivity" });
  await expect(line).toBeVisible();
  await expect(line).toHaveAttribute("aria-valuenow", "0.02");

  await page.getByRole("button", { name: "Test", exact: true }).click();
  await expect(page.getByRole("button", { name: "Stop test" })).toBeVisible({ timeout: 10000 });

  // `--use-fake-device-for-media-stream` feeds a tone, which is a level that
  // only a decoded capture can move.
  const fill = line.locator(".mic-meter-fill");
  await expect.poll(() => fill.evaluate((e) => parseFloat((e as HTMLElement).style.width)), { timeout: 15000 }).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Stop test" }).click();
  await expect(page.getByRole("button", { name: "Test", exact: true })).toBeVisible();
  await expect.poll(() => fill.evaluate((e) => parseFloat((e as HTMLElement).style.width))).toBe(0);
});
