import { test, expect } from "@playwright/test";
import { openSettingsSection } from "../helpers/settings";
import { expectInHub, startCameraPreview } from "./helpers/live";

// P45 — webcam background effects (none/blur/image/video). Actual segmented
// pixels aren't assertable headless, so we cover: the picker + options, the
// preference persistence that App reads on camera-enable, that the camera
// still works with an effect selected, and that the model is served locally
// (self-hosted, no CDN).

async function openCameraSettings(page: import("@playwright/test").Page) {
  await page.locator(".user-menu-trigger:visible").click();

  await page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
  await openSettingsSection(page, "Camera");
}

test("background menu offers none/blur/image/video and persists the choice on Save", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);
  await openCameraSettings(page);

  const menu = page.locator("#camera-background");
  await expect(menu).toBeVisible({ timeout: 10000 });
  await expect(menu.locator("option")).toHaveText(["None", "Blurred", "Image", "Video"]);

  await menu.selectOption("blur");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("wavvon.bgMode")))
    .toBe("blur");
});

test("camera preview still works with blur selected, and the model is self-hosted", async ({ page, baseURL }) => {
  await page.goto("/");
  await expectInHub(page);
  await openCameraSettings(page);

  await page.locator("#camera-background").selectOption("blur");

  // Even if segmentation can't load headless, the pipeline falls back to raw
  // video, so the preview must still play (camera never breaks).
  await startCameraPreview(page);

  // The MediaPipe model is served from our own origin (no CDN dependency).
  const res = await page.request.get(`${baseURL}/mediapipe/selfie_segmentation.tflite`);
  expect(res.status()).toBe(200);
});
