import { test, expect } from "@playwright/test";
import { confirmInApp, expectInHub, uniqueName, OWNER_NAME } from "./helpers/live";
import {
  expectHears, expectInRoom, memberOn, NO_ALLIANCE, openCameraOf, openChannel, row, seesCameraFromOutside, shareScreen,
  transmitContinuously, watchShare, WORLD,
} from "./helpers/alliance";

// P60 — a voice room an allied hub owns: who is in it shows before joining, and
// voice, cameras and shared screens cross both ways. Every media claim is a
// decoded frame or packet, never a row the hub pushed.

test.skip(!WORLD, NO_ALLIANCE);
test.use({ actionTimeout: 15_000 });

test("a visitor hears, watches and shares in the allied hub's room", async ({ page, browser }) => {
  test.setTimeout(420_000);
  const w = WORLD!;
  const adaName = uniqueName("Ada");
  const { context, page: ada } = await memberOn(browser, w.host, adaName);
  try {
    await transmitContinuously(ada);
    await row(ada, w.voice.name).dblclick();
    await expectInRoom(ada, w.voice.name);

    await page.goto("/");
    await expectInHub(page);
    await transmitContinuously(page);
    await expect(page.locator(".channel-item-wrap", { has: row(page, w.voice.name) })).toContainText(adaName, { timeout: 20_000 });

    // From outside, a camera shows as on, and says how to open it.
    await openChannel(page, w.voice.name);
    await seesCameraFromOutside(page, ada, adaName);
    await row(page, w.voice.name).dblclick();
    // The hub's operator will see this person's address, so it is named first.
    await expect(page.locator(".confirm-modal")).toContainText(w.host.name, { timeout: 20_000 });
    await confirmInApp(page);
    await expectInRoom(page, w.voice.name);
    await expectHears(page);
    await openChannel(ada, w.voice.name);
    await expectHears(ada);
    // A visitor has a face in the channel list too.
    await expect(ada.locator(".channel-item-wrap", { has: row(ada, w.voice.name) }).locator(".avatar-img")).toBeVisible();

    // Cameras, each way.
    await page.getByRole("button", { name: "Turn on camera" }).click();
    await openCameraOf(ada, OWNER_NAME);
    await ada.getByRole("button", { name: "Turn on camera" }).click();
    await openCameraOf(page, adaName);

    // Screens, each way.
    await shareScreen(page);
    await watchShare(ada);
    await page.getByRole("button", { name: /Stop (sharing|screen)/i }).first().click();
    await expect(ada.locator(".live-chip")).toHaveCount(0, { timeout: 20_000 });
    await shareScreen(ada);
    await watchShare(page);

    // Asked once per hub, not once per room.
    await page.getByRole("button", { name: /Leave|Disconnect/ }).first().click();
    await expect(page.locator(".voice-status-room")).toHaveCount(0, { timeout: 20_000 });
    await row(page, w.voice.name).dblclick();
    await expectInRoom(page, w.voice.name);
  } finally {
    await context.close();
  }
});
