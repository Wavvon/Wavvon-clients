import { test, expect } from "@playwright/test";
import { confirmInApp, expectInHub, uniqueName, OWNER_NAME } from "./helpers/live";
import {
  bannedAndLetBack, expectInRoom, losesAndGetsBack, memberOn, NO_ALLIANCE, openChannel, person, row, WORLD,
} from "./helpers/alliance";

// P71 — the hub that owns a channel changes what a guest may do while they use
// it: nothing goes on working, nothing disappears without a word, and all of it
// is back by itself.

test.skip(!WORLD, NO_ALLIANCE);
test.use({ actionTimeout: 15_000 });

test("permissions and a ban reach a guest at once, with the reason", async ({ browser }) => {
  test.setTimeout(300_000);
  const w = WORLD!;
  const benName = uniqueName("Ben");
  const ada = await memberOn(browser, w.host, uniqueName("Ada"));
  const ben = await memberOn(browser, w.home, benName);
  try {
    await openChannel(ada.page, w.voice.name);
    await openChannel(ben.page, w.voice.name);
    await row(ben.page, w.voice.name).dblclick();
    await confirmInApp(ben.page);
    await expectInRoom(ben.page, w.voice.name);
    await row(ada.page, w.voice.name).dblclick();
    await expectInRoom(ada.page, w.voice.name);
    await losesAndGetsBack(ben.page, benName, ada.page);
    await bannedAndLetBack(ben.page, benName, ada.page);
  } finally {
    await ada.context.close();
    await ben.context.close();
  }
});

test("a visitor can be banned but not kicked", async ({ page, browser }) => {
  const w = WORLD!;
  const adaName = uniqueName("Ada");
  const ada = await memberOn(browser, w.host, adaName);
  try {
    await page.goto("/");
    await expectInHub(page);
    await openChannel(page, w.forum2.name);
    await expect(person(page, OWNER_NAME)).toBeVisible();
    await person(page, adaName).click({ button: "right", timeout: 20_000 });
    const menu = page.locator(".context-menu");
    await expect(menu.getByRole("button", { name: /^Kick/ })).toBeDisabled();
    await expect(menu.getByRole("button", { name: /^Kick/ })).toContainText(w.host.name);
    await expect(menu.getByRole("button", { name: /^Ban$/ })).toBeEnabled();
  } finally {
    await ada.context.close();
  }
});
