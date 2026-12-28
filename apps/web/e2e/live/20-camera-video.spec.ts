import { test, expect, type Page } from "@playwright/test";
import { channelButton, createChannel, expectInHub, newMemberPage, openTheirCamera, uniqueName } from "./helpers/live";

// P20 — camera video: full-mesh WebRTC over the main WS. Two clients join
// voice in the same channel and enable their cameras; each should see the
// OTHER's video tile once the peer track arrives. Fake camera/mic (see
// playwright.config); WebRTC connects over localhost host candidates.
//
// Note: the responsive MobileShell renders the header twice, so tiles are
// duplicated in the DOM — assert by unique label with .first() rather than
// by count.

async function joinVoiceAndEnableCamera(page: Page, channel: string) {
  // Share screen and camera both live in the voice-session footer — a
  // channel row is joined by double-click (see the "Double-click to join
  // voice" row tooltip in SortableItems.tsx), not a header button.
  await channelButton(page, channel).dblclick();
  await expect(page.locator(".voice-status-room").first()).toHaveText(`${channel}`, { timeout: 15000 });
  const cam = page.getByRole("button", { name: "Turn on camera" });
  await expect(cam).toBeVisible({ timeout: 15000 });
  await cam.click();
  // Your own camera shows in your tile (mirrored) immediately.
  await expect(page.locator(".voice-tile-camera.mirrored").first()).toBeVisible({ timeout: 10000 });
}

test("two members see each other's camera over WebRTC", async ({ page, browser }) => {
  test.setTimeout(120000);
  await page.goto("/");
  await expectInHub(page);

  const channel = uniqueName("cam");
  await createChannel(page, channel, "Voice channel");
  await joinVoiceAndEnableCamera(page, channel);

  const memberName = uniqueName("CamMate");
  const { context, page: member } = await newMemberPage(browser, memberName);
  try {
    await joinVoiceAndEnableCamera(member, channel);

    for (const p of [page, member]) {
      await expect(p.locator(".voice-tile-camera:not(.mirrored)")).toHaveCount(0);
      await openTheirCamera(p);
    }
    // Each side receives the other's remote video track, which shows in the
    // peer's own tile; yours is the mirrored one.
    await expect(page.locator(".voice-tile-camera:not(.mirrored)").first())
      .toBeVisible({ timeout: 30000 });
    await expect(member.locator(".voice-tile-camera:not(.mirrored)").first())
      .toBeVisible({ timeout: 30000 });

    // Owner turns camera off → the member's remote tile for the owner goes away
    // (the member keeps only their own, mirrored, camera).
    await page.getByRole("button", { name: "Turn off camera" }).click();
    await expect(member.locator(".voice-tile-camera:not(.mirrored)").first())
      .toBeHidden({ timeout: 15000 });
  } finally {
    await context.close();
  }
});
