import { test, expect, type Page } from "@playwright/test";
import { openSettingsSection } from "../helpers/settings";
import { expectInHub, startCameraPreview } from "./helpers/live";

// P43 — Settings → Voice and video: the Webcam card holds a live preview
// beside the device menu, and the background menu under it. Background
// effects are covered by P45 and e2e/camera-background.spec.ts. Fake media is
// provided by the Playwright flags.

async function openCameraSettings(page: Page) {
  await page.locator(".user-menu-trigger:visible").click();

  await page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
  await openSettingsSection(page, "Camera");
}

test("webcam card shows the preview and its controls", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);
  await openCameraSettings(page);
  await expect(page.locator("#camera-device")).toBeVisible({ timeout: 10000 });
  await expect(page.locator("#camera-background")).toBeVisible();

  const video = await startCameraPreview(page);
  // A decoded frame, not just an element: videoWidth stays 0 until one exists.
  await expect.poll(() => video.evaluate((v) => (v as HTMLVideoElement).videoWidth), { timeout: 15000 }).toBeGreaterThan(0);
});
