import { test, expect } from "@playwright/test";
import { confirmInApp, expectInHub, uniqueName, OWNER_NAME } from "./helpers/live";
import { openHubAdminSection } from "../helpers/settings";
import {
  asksForTheFloor, expectInRoom, memberOn, message, NO_ALLIANCE, openChannel, person, row, say, seesCrestOf, thirdLeaves, WORLD,
} from "./helpers/alliance";

// P72 — what an admin or a moderator does around an allied channel: the floor
// given to a guest, a crest seen from another hub, an alliance role handed out
// from the Members page, and a hub that leaves while its people are reading.
// The last test takes the third hub out of the alliance, so nothing may follow.

test.skip(!WORLD, NO_ALLIANCE);
test.use({ actionTimeout: 15_000 });

test("a guest raises a hand and is given the floor", async ({ browser }) => {
  test.setTimeout(240_000);
  const w = WORLD!;
  const [benName, adaName] = [uniqueName("Ben"), uniqueName("Ada")];
  const ada = await memberOn(browser, w.host, adaName);
  const ben = await memberOn(browser, w.home, benName);
  try {
    await asksForTheFloor(ben.page, benName, ada.page, adaName);
  } finally {
    await ada.context.close();
    await ben.context.close();
  }
});

test("a crest worn on one hub shows on the others", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const w = WORLD!;
  const ada = await memberOn(browser, w.host, uniqueName("Ada"));
  const cam = await memberOn(browser, w.third, uniqueName("Cam"));
  try {
    await page.goto("/");
    await expectInHub(page);
    for (const p of [page, ada.page, cam.page]) await openChannel(p, w.text.name);
    const text = uniqueName("crested");
    await say(page, text);
    for (const p of [page, ada.page, cam.page]) await seesCrestOf(p, OWNER_NAME, text);
    // On their card too, asked of the reader's own hub.
    await person(ada.page, OWNER_NAME).click();
    await expect(ada.page.locator(".profile-card-crest img")).toHaveAttribute("src", new RegExp(`^${w.host.url}/`));
  } finally {
    await ada.context.close();
    await cam.context.close();
  }
});

test("an alliance role given on the Members page opens its channel", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const w = WORLD!;
  const benName = uniqueName("Ben");
  const ben = await memberOn(browser, w.home, benName);
  try {
    await expect(row(ben.page, w.officers.name)).toBeDisabled({ timeout: 20_000 });
    await page.goto("/");
    await expectInHub(page);
    await page.locator(".hub-header-button").click();
    await page.getByRole("button", { name: "Hub settings" }).click();
    await openHubAdminSection(page, "Members");
    const member = page.locator(".pp-member", { hasText: benName });
    await member.getByRole("button", { name: "Roles", exact: true }).click();
    const box = member.getByRole("group", { name: /Browser Pact/ }).getByLabel("Officers");
    await box.check();
    await page.getByRole("button", { name: /^Save/ }).click();
    await expect(row(ben.page, w.officers.name)).toBeEnabled({ timeout: 10_000 });
    await expect(member).toContainText("Officers");
  } finally {
    await ben.context.close();
  }
});

test("a hub leaves the alliance under someone reading", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const w = WORLD!;
  const camName = uniqueName("Cam");
  const cam = await memberOn(browser, w.third, camName);
  try {
    await page.goto("/");
    await expectInHub(page);
    for (const p of [page, cam.page]) await openChannel(p, w.text.name);
    const last = uniqueName("last");
    await say(cam.page, last);
    await expect(message(page, last)).toHaveCount(1);
    await row(cam.page, w.voice.name).dblclick();
    await confirmInApp(cam.page);
    await expectInRoom(cam.page, w.voice.name);
    await thirdLeaves();
    await expect(cam.page.locator(".voice-status-room")).toHaveCount(0, { timeout: 5_000 });
    await expect(row(cam.page, w.text.name)).toHaveCount(0, { timeout: 10_000 });
    await expect(message(cam.page, last)).toHaveCount(0);
    await expect(cam.page.locator("form[aria-label=\"Compose message\"]")).toHaveCount(0);
    await expect(person(page, camName)).toHaveCount(0, { timeout: 10_000 });
    // What was written stays, with its author's name.
    await expect(message(page, last)).toContainText(camName);
  } finally {
    await cam.context.close();
  }
});
