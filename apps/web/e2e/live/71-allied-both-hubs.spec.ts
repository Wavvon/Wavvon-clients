import { test, expect, type Page } from "@playwright/test";
import { confirmInApp, expectInHub, uniqueName } from "./helpers/live";
import { expel, expectInRoom, hostHub, listedIn, makeChannel, memberOn, message, NO_ALLIANCE, openChannel, person, row, say, shareChannel, shareScreen, thirdHub, WORLD } from "./helpers/alliance";

// P71b — someone who is a member of two allied hubs has each shared channel
// twice and reads it once; and what stays of people and channels when a hub is
// down while another one, or the page, starts again.

test.skip(!WORLD, NO_ALLIANCE);
test.use({ actionTimeout: 15_000 });

const tab = (page: Page, url: string) => page.locator(`.hub-tab[title*="${new URL(url).host}"]`).first();

async function openHub(page: Page, url: string): Promise<void> {
  if ((await tab(page, url).count()) === 0) {
    await page.locator(".top-bar-hubs:visible").click();
    await page.locator(`.hub-drawer-open[title*="${new URL(url).host}"]`).first().click();
  } else await tab(page, url).click();
  await expect(tab(page, url)).toHaveAttribute("aria-selected", "true");
}

async function alsoJoins(page: Page, hub: { url: string; invite: string }): Promise<void> {
  await page.locator(".top-bar-hubs:visible").click();
  await page.getByRole("dialog", { name: "Your hubs" }).getByRole("button", { name: "Join a hub" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox").first().fill(`${hub.url}/join/${hub.invite}`);
  await dialog.getByRole("textbox").first().press("Enter");
  await expect(tab(page, hub.url)).toHaveAttribute("aria-selected", "true", { timeout: 30_000 });
}

test("a mention read on one of two allied hubs is read on both", async ({ browser }) => {
  test.setTimeout(240_000);
  const w = WORLD!;
  const danaName = uniqueName("Dana");
  const dana = await memberOn(browser, w.third, danaName);
  const ada = await memberOn(browser, w.host, uniqueName("Ada"));
  const badges = dana.page.locator(".hub-unread-pill.mention:visible");
  try {
    await alsoJoins(dana.page, w.host);
    await openChannel(dana.page, w.forum.name);
    await openChannel(ada.page, w.text.name);
    await expect(person(ada.page, danaName)).toHaveCount(1, { timeout: 15_000 });

    await say(ada.page, `@${danaName} raid tonight`);
    // Whatever stands for more than one hub counts it once.
    await expect(badges.first()).toHaveText("1", { timeout: 10_000 });
    await expect(badges.filter({ hasText: /^2$/ })).toHaveCount(0);

    await openChannel(dana.page, w.text.name);
    await expect(badges).toHaveCount(0, { timeout: 10_000 });
    await dana.page.waitForTimeout(1_000);
    await dana.page.reload();
    await openHub(dana.page, w.third.url);
    await expect(row(dana.page, w.text.name)).toBeVisible({ timeout: 20_000 });
    await dana.page.waitForTimeout(3_000);
    await expect(badges).toHaveCount(0);
  } finally {
    await dana.context.close();
    await ada.context.close();
  }
});

test("a person keeps their name while their hub is down and the owner starts again", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const w = WORLD!;
  const camName = uniqueName("Cam");
  const cam = await memberOn(browser, w.third, camName);
  try {
    await openChannel(cam.page, w.text.name);
    const text = uniqueName("from Cam");
    await say(cam.page, text);
    await page.goto("/");
    await expectInHub(page);
    await openChannel(page, w.text.name);
    await expect(message(page, text)).toBeVisible({ timeout: 10_000 });
    await thirdHub("stop");
    try {
      await hostHub("stop");
      await hostHub("start");
      await expect(row(page, w.text.name)).toBeEnabled({ timeout: 60_000 });
      await openChannel(page, w.text.name);
      await expect(page.locator(".user-list-item.offline", { hasText: camName })).toBeVisible({ timeout: 20_000 });
      await message(page, text).getByText(camName).first().click();
      const viewProfile = page.getByText("View profile");
      if (await viewProfile.isVisible().catch(() => false)) await viewProfile.click();
      const card = page.getByRole("dialog", { name: "User profile" });
      await expect(card.getByText(`${w.third.name}, the hub this person belongs to, is not answering`, { exact: false })).toBeVisible({ timeout: 8_000 });
      await expect(card.getByText(camName)).toBeVisible();
      await page.screenshot({ path: "test-results/card-hub-down.png" });
    } finally {
      await thirdHub("start");
    }
  } finally {
    await cam.context.close();
  }
});

test("a hub that is down when the page starts says so and opens when it is back", async ({ browser }) => {
  test.setTimeout(240_000);
  const w = WORLD!;
  const dana = await memberOn(browser, w.third, uniqueName("Dana"));
  try {
    await alsoJoins(dana.page, w.host);
    await openHub(dana.page, w.third.url);
    await expect(row(dana.page, w.forum2.name)).toBeVisible({ timeout: 20_000 });

    // One that takes the question and never answers does not hold the others.
    const silent = `${w.host.url}/**`;
    await dana.context.route(silent, () => {});
    await dana.page.reload();
    await expect(row(dana.page, w.forum2.name)).toBeVisible({ timeout: 8_000 });
    await expect(dana.page.locator(".top-bar-hubs:visible")).toContainText("2");
    await dana.page.locator(".top-bar-hubs:visible").click();
    await expect(dana.page.locator(".hub-drawer-open", { hasText: w.host.name })).toContainText("Not answering", { timeout: 3_000 });
    await dana.page.keyboard.press("Escape");
    await dana.context.unroute(silent);

    await hostHub("stop");
    try {
      await dana.page.reload();
      await openHub(dana.page, w.third.url);
      await expect(row(dana.page, w.forum2.name)).toBeVisible({ timeout: 30_000 });
      await openHub(dana.page, w.host.url);
      await expect(dana.page.getByRole("heading", { name: `${w.host.name} is not answering` })).toBeVisible({ timeout: 30_000 });
      await expect(row(dana.page, w.forum2.name)).toHaveCount(0);
      await dana.page.screenshot({ path: "test-results/hub-down.png" });
    } finally {
      await hostHub("start");
    }
    await expect(row(dana.page, w.text.name)).toBeVisible({ timeout: 90_000 });
    await expect(dana.page.getByRole("heading", { name: `${w.host.name} is not answering` })).toHaveCount(0);
  } finally {
    await dana.context.close();
  }
});

test("a device that knows only the guest hub reads, and is told where to write", async ({ browser }) => {
  test.setTimeout(240_000);
  const w = WORLD!;
  const dana = await memberOn(browser, w.third, uniqueName("Dana"));
  const before = await dana.context.storageState({ indexedDB: true });
  const reason = `You are a member of ${w.host.name}: open this channel there to write`;
  const other = await browser.newContext({ storageState: before });
  try {
    await alsoJoins(dana.page, w.host);
    await openChannel(dana.page, w.text.name);
    const text = uniqueName("mine");
    await say(dana.page, text);

    const page = await other.newPage();
    await page.goto("/");
    await expect(row(page, w.text.name)).toBeEnabled({ timeout: 30_000 });
    await openChannel(page, w.text.name);
    await expect(message(page, text)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole("status").filter({ hasText: reason })).toBeVisible();
    await expect(page.locator('form[aria-label="Compose message"] input[type=text]')).toBeDisabled();
    await message(page, text).hover();
    const bar = message(page, text).getByRole("toolbar");
    for (const b of [/Reply/, /Edit message/, /Delete message/]) {
      await expect(bar.getByRole("button", { name: b })).toBeDisabled();
      await expect(bar.getByRole("button", { name: b })).toHaveAttribute("title", reason);
    }
    await expect(bar.locator(".reaction-add-btn")).toBeDisabled();
    await page.screenshot({ path: "test-results/write-there.png" });

    await openChannel(page, w.forum.name);
    await expect(page.locator(".forum-new-post")).toBeDisabled();
    await expect(page.locator(".forum-new-post")).toHaveAttribute("title", reason);

    await page.getByRole("button", { name: `Open ${w.host.name}` }).click();
    await expect(page.getByRole("dialog").getByRole("textbox").first()).toHaveValue(new RegExp(new URL(w.host.url).host));
    await page.getByRole("dialog").getByRole("textbox").first().press("Enter");
    await expect(tab(page, w.host.url)).toHaveAttribute("aria-selected", "true", { timeout: 30_000 });
    await openChannel(page, w.text.name);
    await say(page, uniqueName("from the other device"));

    // The client the guest hub serves knows no other hub: it opens the owner's own.
    if ((await fetch(`${w.third.url}/index.html`)).ok) {
      const origins = before.origins.map((o) => ({ ...o, origin: new URL(w.third.url).origin }));
      const served = await browser.newContext({ storageState: { cookies: [], origins }, baseURL: w.third.url });
      try {
        const own = await served.newPage();
        await own.goto("/");
        await expect(row(own, w.text.name)).toBeEnabled({ timeout: 30_000 });
        await openChannel(own, w.text.name);
        await expect(own.locator('form[aria-label="Compose message"] input[type=text]')).toHaveAttribute("placeholder", reason);
        const popup = own.waitForEvent("popup");
        await own.getByRole("button", { name: `Open ${w.host.name}` }).click();
        expect(new URL((await popup).url()).origin).toBe(new URL(w.host.url).origin);
        await own.screenshot({ path: "test-results/hub-build.png" });
      } finally {
        await served.close();
      }
    }
  } finally {
    await other.close();
    await dana.context.close();
  }
});

test("a share that ends while the guest hub is down is not live when it is back", async ({ browser }) => {
  test.setTimeout(240_000);
  const w = WORLD!;
  const ada = await memberOn(browser, w.host, uniqueName("Ada"));
  const cam = await memberOn(browser, w.third, uniqueName("Cam"));
  const live = cam.page.locator(".live-chip");
  try {
    await openChannel(ada.page, w.voice.name);
    await openChannel(cam.page, w.voice.name);
    await row(ada.page, w.voice.name).dblclick();
    await expectInRoom(ada.page, w.voice.name);
    await shareScreen(ada.page, true);
    await expect(live).toHaveCount(1, { timeout: 30_000 });
    await thirdHub("stop");
    try {
      await ada.page.getByRole("button", { name: /Stop (sharing|screen)/i }).first().click();
    } finally {
      await thirdHub("start");
    }
    await expect(live).toHaveCount(0, { timeout: 60_000 });
    // And a new one shows.
    await shareScreen(ada.page, true);
    await expect(live).toHaveCount(1, { timeout: 60_000 });
  } finally {
    await ada.context.close();
    await cam.context.close();
  }
});

test("put out by their own hub, a guest is out of the allied room at once", async ({ browser }) => {
  test.setTimeout(240_000);
  const w = WORLD!;
  const [adaName, timName] = [uniqueName("Ada"), uniqueName("Tim")];
  const ada = await memberOn(browser, w.host, adaName);
  const tim = await memberOn(browser, w.third, timName);
  try {
    await openChannel(ada.page, w.voice.name);
    await openChannel(tim.page, w.voice.name);
    await row(tim.page, w.voice.name).dblclick();
    await confirmInApp(tim.page);
    await expectInRoom(tim.page, w.voice.name);
    await expect(listedIn(ada.page, w.voice.name, timName)).toHaveCount(1, { timeout: 10_000 });
    await expel(timName);
    await expect(listedIn(ada.page, w.voice.name, timName)).toHaveCount(0, { timeout: 10_000 });
    await expect(tim.page.locator(".voice-status-room")).toHaveCount(0, { timeout: 10_000 });
  } finally {
    await ada.context.close();
    await tim.context.close();
  }
});

test("a channel shared while it is open lists the allies, and a link to it opens from their hub", async ({ browser }) => {
  test.setTimeout(240_000);
  const w = WORLD!;
  const camName = uniqueName("Cam");
  const [ada, cam] = [await memberOn(browser, w.host, uniqueName("Ada")), await memberOn(browser, w.third, camName)];
  const name = uniqueName("hall");
  try {
    await makeChannel(name);
    await openChannel(ada.page, name);
    const text = uniqueName("welcome");
    await say(ada.page, text);
    await shareChannel(name);
    await expect(person(ada.page, camName)).toHaveCount(1, { timeout: 10_000 });

    await ada.context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await message(ada.page, text).hover();
    await message(ada.page, text).getByRole("button", { name: "Copy message link" }).click();
    const link = await ada.page.evaluate(() => navigator.clipboard.readText());
    expect(link).toContain(new URL(w.host.url).host);
    await expect(row(cam.page, name)).toBeEnabled({ timeout: 10_000 });
    await cam.page.locator(".top-bar-hubs:visible").click();
    await cam.page.getByRole("dialog", { name: "Your hubs" }).getByRole("button", { name: "Join a hub" }).click();
    await cam.page.getByRole("dialog").getByRole("textbox").first().fill(link);
    await expect(message(cam.page, text)).toBeVisible({ timeout: 10_000 });
    await expect(cam.page.getByRole("dialog")).toHaveCount(0);
  } finally {
    await ada.context.close();
    await cam.context.close();
  }
});

test("a sticker and an emoji of one hub show on a third that has neither", async ({ browser }) => {
  test.setTimeout(240_000);
  const w = WORLD!;
  const ada = await memberOn(browser, w.host, uniqueName("Ada"));
  const bea = await memberOn(browser, w.home, uniqueName("Bea"));
  const cam = await memberOn(browser, w.third, uniqueName("Cam"));
  const drawn = (page: Page, selector: string) =>
    expect.poll(() => page.locator(selector).last().evaluate((i: HTMLImageElement) => i.naturalWidth), { timeout: 15_000 }).toBeGreaterThan(0);
  try {
    for (const p of [ada.page, bea.page, cam.page]) await openChannel(p, w.text.name);
    const text = uniqueName("raid");
    await say(ada.page, `${text} :pact:`);
    for (const p of [ada.page, bea.page, cam.page]) {
      await expect(message(p, text)).toHaveCount(1, { timeout: 10_000 });
      await drawn(p, ".message .inline-emoji");
    }
    const before = await cam.page.locator(".sticker-message-img").count();
    await bea.page.getByRole("button", { name: "Stickers" }).click();
    await bea.page.getByRole("tab", { name: "Home pack" }).click();
    await bea.page.locator(".sticker-picker-popup .sticker-cell-btn").first().click();
    for (const p of [ada.page, bea.page, cam.page]) {
      await expect(p.locator(".sticker-message-img")).toHaveCount(before + 1, { timeout: 15_000 });
      await drawn(p, ".sticker-message-img");
    }
  } finally {
    for (const who of [ada, bea, cam]) await who.context.close();
  }
});

test("a slow hub removed while it is signing in stays removed", async ({ browser }) => {
  test.setTimeout(120_000);
  const w = WORLD!;
  const eli = await memberOn(browser, w.third, uniqueName("Eli"));
  const p = eli.page;
  try {
    await alsoJoins(p, w.host);
    await openHub(p, w.third.url);
    await expect(p.locator(".hub-header-name")).toHaveText(w.third.name);
    await eli.context.route(`${w.host.url}/**`, async (route) => {
      await new Promise((ok) => setTimeout(ok, 4_000));
      await route.continue().catch(() => {});
    });
    await p.reload();
    await expect(p.locator(".top-bar-hubs:visible")).toContainText("2", { timeout: 8_000 });
    await openHub(p, w.host.url);
    await expect(p.getByRole("heading", { name: `${w.host.name} is not answering` })).toBeVisible({ timeout: 3_000 });
    await p.getByRole("button", { name: "Remove this hub" }).click();
    await p.locator(".remove-hub-modal .modal-actions .danger").click();
    await expect(p.locator(".top-bar-hubs:visible")).toContainText("1");
    await p.waitForTimeout(20_000);
    await expect(p.locator(".top-bar-hubs:visible")).toContainText("1");
  } finally {
    await eli.context.close();
  }
});

test("a silent hub that then answers no says it let the person go", async ({ browser }) => {
  test.setTimeout(180_000);
  const w = WORLD!;
  const benName = uniqueName("Ben");
  const ben = await memberOn(browser, w.third, benName);
  const p = ben.page;
  const silent = `${w.third.url}/**`;
  try {
    await alsoJoins(p, w.host);
    await ben.context.route(silent, () => {});
    await p.reload();
    await openHub(p, w.third.url);
    await expect(p.getByRole("heading", { name: `${w.third.name} is not answering` })).toBeVisible({ timeout: 10_000 });
    await expel(benName);
    await ben.context.unroute(silent);
    await p.getByRole("button", { name: "Retry" }).click();
    await expect(p.getByText("This hub hasn't admitted you")).toBeVisible({ timeout: 60_000 });
    await p.locator(".top-bar-hubs:visible").click();
    await expect(p.locator(".hub-drawer-open", { hasText: w.third.name })).not.toContainText("Not answering");
  } finally {
    await ben.context.close();
  }
});
