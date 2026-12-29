import { test, expect, type Page } from "@playwright/test";
import { channelButton, createChannel, expectInHub, newMemberPage, uniqueName } from "./helpers/live";

// P93 — the camera that rides along a screen share can be watched on its own (#753).
//
// The camera of a share opens on a click, like every camera. The viewer only drew a sharer whose screen was open, so that camera was
// "open" (its chip pressed) and showed nothing, and the first click on its
// chip closed it. A camera open without its screen is now the picture.

async function joinVoice(page: Page, channel: string) {
  await channelButton(page, channel).dblclick();
  await expect(page.locator(".voice-status-room").first()).toHaveText(`${channel}`, { timeout: 15000 });
}

const width = (page: Page, cls: string) =>
  page.evaluate((c) => document.querySelector<HTMLVideoElement>(`.screen-share-panel video.${c}`)?.videoWidth ?? 0, cls);

test("the camera of a screen share shows on its own and its chip says so", async ({ page, browser }) => {
  test.setTimeout(150000);
  await page.goto("/");
  await expectInHub(page);
  const channel = uniqueName("sharecam");
  await createChannel(page, channel, "Voice channel");
  await joinVoice(page, channel);

  const { context, page: viewer } = await newMemberPage(browser, uniqueName("Viewer"));
  try {
    await joinVoice(viewer, channel);
    await page.getByRole("button", { name: "Share screen" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("Share webcam", { exact: true }).click();
    await dialog.getByRole("button", { name: "Share", exact: true }).click();

    const camChip = viewer.locator(".live-chip", { hasText: "· camera" });
    const screenChip = viewer.locator(".live-chip").filter({ hasNotText: "· camera" }).first();
    await expect(camChip).toBeVisible({ timeout: 20000 });

    // Nobody opens it for the viewer, however small the room.
    await expect(camChip).toHaveAttribute("aria-pressed", "false");
    await viewer.waitForTimeout(1500);
    await expect(viewer.locator(".screen-share-panel video")).toHaveCount(0);

    // Opened: pressed, and actually playing.
    await camChip.click();
    await expect(camChip).toHaveAttribute("aria-pressed", "true", { timeout: 20000 });
    await expect.poll(() => width(viewer, "main-stream"), { timeout: 60000 }).toBeGreaterThan(0);
    await expect(viewer.locator(".screen-share-panel video.webcam-overlay")).toHaveCount(0);

    // Closing it is a click on its chip, and the picture goes.
    await camChip.click();
    await expect(camChip).toHaveAttribute("aria-pressed", "false");
    await expect(viewer.locator(".screen-share-panel video")).toHaveCount(0);

    // Opening it again brings it back.
    await camChip.click();
    await expect(camChip).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => width(viewer, "main-stream"), { timeout: 60000 }).toBeGreaterThan(0);

    // With the screen open as well, the screen is the picture and the camera its overlay.
    await screenChip.click();
    await expect(screenChip).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => width(viewer, "webcam-overlay"), { timeout: 60000 }).toBeGreaterThan(0);
    await expect.poll(() => width(viewer, "main-stream"), { timeout: 60000 }).toBeGreaterThan(0);
    // Both keep playing: the camera's element is moved behind the screen's,
    // and a moved media element pauses unless it is started again.
    const time = (cls: string) => viewer.evaluate((c) => document.querySelector<HTMLVideoElement>(`.screen-share-panel video.${c}`)?.currentTime ?? 0, cls);
    const camAt = await time("webcam-overlay");
    await expect.poll(() => time("webcam-overlay"), { timeout: 15000 }).toBeGreaterThan(camAt + 1);
  } finally {
    await context.close();
  }
});
