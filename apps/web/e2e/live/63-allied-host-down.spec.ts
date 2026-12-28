import { test, expect } from "@playwright/test";
import { confirmInApp, expectInHub, uniqueName, OWNER_NAME } from "./helpers/live";
import { closedWhileDown, expectInRoom, hostHub, memberOn, message, NO_ALLIANCE, openChannel, row, say, WORLD } from "./helpers/alliance";

// P63 — the hub that owns the channel goes down under the people using it. The
// channel stays listed and says so, their own hub goes on, and it is live
// again by itself when the owner is back.

test.skip(!WORLD, NO_ALLIANCE);
test.use({ actionTimeout: 15_000 });

test("the owner hub is killed and comes back", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const w = WORLD!;
  const cam = await memberOn(browser, w.third, uniqueName("Cam"));
  const adaName = uniqueName("Ada");
  const ada = await memberOn(browser, w.host, adaName);
  try {
    await page.goto("/");
    await expectInHub(page);
    for (const p of [page, cam.page]) await openChannel(p, w.text.name);
    const before = uniqueName("before");
    await say(page, before);
    await expect(message(cam.page, before)).toBeVisible({ timeout: 5_000 });
    await expect(page.locator(".user-list-item:not(.offline)", { hasText: adaName })).toBeVisible({ timeout: 10_000 });

    await hostHub("stop");
    try {
      for (const p of [page, cam.page]) {
        await expect(p.getByText(`${w.host.name}, which hosts this channel, is not answering right now`, { exact: false })).toBeVisible({ timeout: 60_000 });
        await expect(row(p, w.text.name)).toBeVisible();
        await expect(row(p, w.text.name)).toBeDisabled();
        await closedWhileDown(p, adaName);
      }
      await message(page, before).hover();
      const edit = message(page, before).getByRole("button", { name: "Edit message" });
      await expect(edit).toBeDisabled();
      await expect(edit).toHaveAttribute("title", `${w.host.name} is not answering right now`);
      // The forum the home hub owns is untouched, for its ally too.
      await openChannel(cam.page, w.forum2.name);
      await expect(cam.page.getByText("is not answering right now", { exact: false })).toHaveCount(0);
    } finally {
      await hostHub("start");
    }

    await expect(row(cam.page, w.text.name)).toBeEnabled({ timeout: 60_000 });
    await openChannel(cam.page, w.text.name);
    for (const p of [page, cam.page]) await expect(p.locator("form[aria-label=\"Compose message\"] input[type=text]")).toBeVisible({ timeout: 60_000 });
    await expect(message(page, before)).toBeVisible({ timeout: 20_000 });
    const after = uniqueName("after");
    await say(cam.page, after);
    await expect(message(page, after)).toBeVisible({ timeout: 10_000 });
  } finally {
    await ada.context.close();
    await cam.context.close();
  }
});

test("the owner hub goes down under someone in its voice room", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const w = WORLD!;
  const ada = await memberOn(browser, w.host, uniqueName("Ada"));
  const inRoom = ada.page.locator(".channel-item-wrap", { has: row(ada.page, w.voice.name) }).getByText(OWNER_NAME);
  try {
    await page.goto("/");
    await expectInHub(page);
    await row(page, w.voice.name).dblclick();
    await confirmInApp(page);
    await expectInRoom(page, w.voice.name);
    await expect(inRoom).toBeVisible({ timeout: 10_000 });
    await page.locator(".top-bar-hubs:visible").click();
    await expect(page.locator(".hub-tab-voice").first()).toBeVisible();
    await page.keyboard.press("Escape");

    await hostHub("stop");
    try {
      await expect(page.locator(".voice-footer-dot:not(.down)")).toHaveCount(0, { timeout: 5_000 });
    } finally {
      await hostHub("start");
    }
    // Both sides end up saying the same thing: nobody is left behind as a ghost.
    await expect(row(page, w.voice.name)).toBeEnabled({ timeout: 60_000 });
    await expect.poll(async () => {
      const here = await page.locator(".voice-footer-dot:not(.down)").count();
      return here === await inRoom.count();
    }, { timeout: 60_000, intervals: [5_000] }).toBe(true);
    if (await page.locator(".voice-status-room").count()) await page.getByRole("button", { name: /Leave|Disconnect/ }).first().click();
    await expect(inRoom).toHaveCount(0, { timeout: 10_000 });
  } finally {
    await ada.context.close();
  }
});
