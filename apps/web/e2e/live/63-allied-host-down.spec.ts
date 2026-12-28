import { test, expect } from "@playwright/test";
import { expectInHub, uniqueName } from "./helpers/live";
import { hostHub, memberOn, message, NO_ALLIANCE, openChannel, row, say, WORLD } from "./helpers/alliance";

// P63 — the hub that owns the channel goes down under the people using it. The
// channel stays listed and says so, their own hub goes on, and it is live
// again by itself when the owner is back.

test.skip(!WORLD, NO_ALLIANCE);
test.use({ actionTimeout: 15_000 });

test("the owner hub is killed and comes back", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const w = WORLD!;
  const cam = await memberOn(browser, w.third, uniqueName("Cam"));
  try {
    await page.goto("/");
    await expectInHub(page);
    for (const p of [page, cam.page]) await openChannel(p, w.text.name);
    const before = uniqueName("before");
    await say(page, before);
    await expect(message(cam.page, before)).toBeVisible({ timeout: 5_000 });

    await hostHub("stop");
    try {
      for (const p of [page, cam.page]) {
        await expect(p.getByText(`${w.host.name}, which hosts this channel, is not answering right now`, { exact: false })).toBeVisible({ timeout: 60_000 });
        await expect(row(p, w.text.name)).toBeVisible();
        await expect(row(p, w.text.name)).toBeDisabled();
      }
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
    await cam.context.close();
  }
});
