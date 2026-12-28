import { test, expect } from "@playwright/test";
import { expectInHub, hubApi, uniqueName, OWNER_NAME } from "./helpers/live";
import { forumNewsAndReadOnly, leavesRoom, memberOn, NO_ALLIANCE, switchesRooms, vanishesFromRoom, WORLD } from "./helpers/alliance";

// P71 — an ally's rooms and forums beside the own hub's: from one room straight
// into another, invisible in a room, and news in a forum.

test.skip(!WORLD, NO_ALLIANCE);
test.use({ actionTimeout: 15_000 });

test("switching between an allied room and an own one leaves nothing behind, and invisible is invisible", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const w = WORLD!;
  await page.goto("/");
  await expectInHub(page);
  const own = uniqueName("den");
  await hubApi(page, "/channels", { method: "POST", body: { name: own, channel_type: "voice" } });
  const cam = await memberOn(browser, w.third, uniqueName("Cam"));
  const ada = await memberOn(browser, w.host, uniqueName("Ada"));
  try {
    await switchesRooms(page, OWNER_NAME, own, cam.page, true);
    await vanishesFromRoom(page, OWNER_NAME, [cam.page, ada.page]);
    await leavesRoom(page);
  } finally {
    await cam.context.close();
    await ada.context.close();
  }
});

test("a forum of an ally says there is news, and when it cannot be answered", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const ada = await memberOn(browser, WORLD!.host, uniqueName("Ada"));
  try {
    await page.goto("/");
    await expectInHub(page);
    await forumNewsAndReadOnly(page, ada.page);
  } finally {
    await ada.context.close();
  }
});
