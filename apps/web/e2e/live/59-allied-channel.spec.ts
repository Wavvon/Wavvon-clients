import { test, expect, type Locator } from "@playwright/test";
import { expectInHub, uniqueName, OWNER_NAME } from "./helpers/live";
import { memberOn, message, NO_ALLIANCE, openChannel, person, roleOpensAndCloses, row, say, WORLD } from "./helpers/alliance";
import { tourForum, tourText } from "./helpers/alliedTour";

// P59 — a channel an allied hub owns is, for the people in it, a normal channel:
// the same screen and controls, and what one says is on the others' at once.
// Three people, each on their own hub, in channels the first one's hub owns.

test.skip(!WORLD, NO_ALLIANCE);
test.use({ actionTimeout: 15_000 });
const NOW = { timeout: 5_000 };

test("people on three hubs talk in one text channel, live", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const w = WORLD!;
  const adaName = uniqueName("Ada");
  const camName = uniqueName("Cam");
  const ada = await memberOn(browser, w.host, adaName);
  const cam = await memberOn(browser, w.third, camName);
  try {
    await page.goto("/");
    await expectInHub(page);
    for (const p of [page, ada.page, cam.page]) await openChannel(p, w.text.name);

    const hello = uniqueName("hello");
    await say(page, hello);
    for (const p of [ada.page, cam.page]) {
      await expect(message(p, hello)).toBeVisible(NOW);
      await expect(message(p, hello)).toContainText(OWNER_NAME);
    }
    await expect(message(page, hello)).toHaveCount(1);

    await cam.page.locator("form[aria-label=\"Compose message\"] input[type=text]").pressSequentially("typing something", { delay: 60 });
    for (const p of [page, ada.page]) await expect(p.getByText(new RegExp(`${camName}.*typing`))).toBeVisible(NOW);
    await cam.page.locator("form[aria-label=\"Compose message\"] input[type=text]").fill("");

    // React, reply, edit, delete.
    await message(cam.page, hello).hover();
    await message(cam.page, hello).locator(".reaction-add-btn").click();
    await cam.page.locator(".reaction-picker-popup .reaction-picker-emoji").first().click();
    for (const p of [page, ada.page]) await expect(message(p, hello).locator(".reaction-chip")).toHaveText(/1/, NOW);

    const answer = uniqueName("answer");
    await message(ada.page, hello).hover();
    await message(ada.page, hello).getByRole("button", { name: "Reply" }).click();
    await say(ada.page, answer);
    await expect(message(page, answer).locator(".message-reply-preview")).toContainText(hello, NOW);

    const edited = uniqueName("edited");
    await message(page, hello).first().hover();
    await message(page, hello).first().getByRole("button", { name: "Edit", exact: false }).first().click();
    await page.locator(".message-edit input, .message-edit textarea").fill(edited);
    await page.locator(".message-edit input, .message-edit textarea").press("Enter");
    for (const p of [ada.page, cam.page]) await expect(message(p, edited).first()).toBeVisible(NOW);

    // One list of people, whatever hub they are on.
    for (const p of [page, ada.page, cam.page]) {
      for (const name of [adaName, camName, OWNER_NAME]) await expect(person(p, name)).toBeVisible({ timeout: 15_000 });
    }

    // Someone elsewhere is told there is something new here.
    await openChannel(cam.page, w.forum.name);
    const later = uniqueName("later");
    await say(ada.page, later);
    await expect(row(cam.page, w.text.name).locator(".channel-unread-dot, .channel-mention-pill")).toBeVisible(NOW);
    await openChannel(cam.page, w.text.name);
    await expect(message(cam.page, later)).toBeVisible(NOW);
    await expect(row(cam.page, w.text.name).locator(".channel-unread-dot")).toHaveCount(0, NOW);

    // Reloaded, it is all still there, read from the hub that owns it.
    await page.reload();
    await expectInHub(page);
    await openChannel(page, w.text.name);
    await expect(message(page, edited).first()).toBeVisible({ timeout: 20_000 });
  } finally {
    await ada.context.close();
    await cam.context.close();
  }
});

async function reactAndTakeBack(bar: Locator) {
  await bar.locator(".reaction-add-btn").click();
  await bar.locator(".reaction-quick-picker button").first().click();
  const mine = bar.locator(".reaction-chip.active");
  await expect(mine).toHaveText(/1/, NOW);
  await mine.click();
  await expect(bar.locator(".reaction-chip.active")).toHaveCount(0, NOW);
}

test("two forums on two hubs are used from both sides, live", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const w = WORLD!;
  const ada = await memberOn(browser, w.host, uniqueName("Ada"));
  try {
    await page.goto("/");
    await expectInHub(page);
    await openChannel(page, w.forum.name);
    await page.getByText(w.post).first().click();
    await expect(page.locator(".forum-post-title")).toContainText(w.post, { timeout: 20_000 });
    await reactAndTakeBack(page.locator(".forum-detail > .reaction-bar"));
    await reactAndTakeBack(page.locator(".forum-reply", { hasText: w.reply }).locator(".reaction-bar"));

    // Each opens a post in the other's forum, and the other sees it appear.
    for (const [forum, author, reader] of [[w.forum, page, ada.page], [w.forum2, ada.page, page]] as const) {
      await openChannel(reader, forum.name);
      await openChannel(author, w.text.name);
      await openChannel(author, forum.name);
      const title = uniqueName("Build");
      await author.getByRole("button", { name: /new post/i }).first().click();
      await author.getByPlaceholder(/title/i).fill(title);
      await author.locator("textarea").last().fill("with details");
      await author.getByRole("button", { name: /^(post|publish|create post)$/i }).last().click();
      await expect(reader.getByText(title).first()).toBeVisible({ timeout: 10_000 });
    }
  } finally {
    await ada.context.close();
  }
});

test("someone who joined both hubs is one person, and writes from either", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const w = WORLD!;
  const name = uniqueName("Dot");
  const dot = await memberOn(browser, w.host, name);
  try {
    // The same identity joins the home hub too, and uses the channel from there.
    await dot.page.locator(".top-bar-hubs:visible").click();
    await dot.page.getByRole("dialog", { name: "Your hubs" }).getByRole("button", { name: "Join a hub" }).click();
    const address = dot.page.getByRole("dialog").getByRole("textbox");
    await address.fill(`${w.home.url}/join/${w.home.invite}`);
    await address.press("Enter");
    const tab = dot.page.locator(`.hub-tab[title*="${new URL(w.home.url).host}"]`).first();
    await expect(tab).toBeVisible({ timeout: 20_000 });
    await expect(dot.page.locator(".hub-header-name")).toHaveText(w.home.name, { timeout: 20_000 });

    await page.goto("/");
    await expectInHub(page);
    await openChannel(page, w.text.name);
    await openChannel(dot.page, w.text.name);
    // It opens where they are a member of the hub that owns it.
    await expect(dot.page.locator(".hub-header-name")).toHaveText(w.host.name);
    await expect(dot.page.getByPlaceholder(`Message #${w.text.name}`)).toBeVisible();
    const text = uniqueName("both");
    await say(dot.page, text);
    await expect(message(page, text)).toHaveCount(1, NOW);
    await expect(message(dot.page, text)).toHaveCount(1, NOW);
    const answer = uniqueName("heard");
    await say(page, answer);
    await expect(message(dot.page, answer)).toHaveCount(1, NOW);
    await expect(person(page, name)).toHaveCount(1, { timeout: 15_000 });
  } finally {
    await dot.context.close();
  }
});

test("a guest has everything a member has in the text channel", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const name = uniqueName("Ada");
  const ada = await memberOn(browser, WORLD!.host, name);
  try {
    await page.goto("/");
    await expectInHub(page);
    await tourText(WORLD!, { page, name: OWNER_NAME }, { page: ada.page, name });
  } finally {
    await ada.context.close();
  }
});

test("a guest has everything a member has in the forum", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const name = uniqueName("Ada");
  const ada = await memberOn(browser, WORLD!.host, name);
  try {
    await page.goto("/");
    await expectInHub(page);
    await tourForum(WORLD!, { page, name: OWNER_NAME }, { page: ada.page, name });
  } finally {
    await ada.context.close();
  }
});

test("an alliance role opens and closes a channel for who is looking", async ({ browser }) => {
  test.setTimeout(240_000);
  const name = uniqueName("Olga");
  const olga = await memberOn(browser, WORLD!.home, name);
  try {
    await roleOpensAndCloses(olga.page, name);
  } finally {
    await olga.context.close();
  }
});

test("a mention in an allied channel is still counted after a reload", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const w = WORLD!;
  const name = uniqueName("Mia");
  const mia = await memberOn(browser, w.home, name);
  try {
    await openChannel(mia.page, w.forum2.name);
    await page.goto("/");
    await expectInHub(page);
    await openChannel(page, w.text.name);
    await say(page, `@${name} look here`);
    const pill = row(mia.page, w.text.name).locator(".channel-mention-pill");
    await expect(pill).toHaveText("1", { timeout: 15_000 });
    await mia.page.reload();
    await expectInHub(mia.page);
    await expect(pill).toHaveText("1", { timeout: 15_000 });
    await openChannel(mia.page, w.text.name);
    await expect(pill).toHaveCount(0);
  } finally {
    await mia.context.close();
  }
});
