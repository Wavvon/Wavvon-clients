import { connect, createServer, type AddressInfo, type Socket } from "node:net";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { test, expect } from "@playwright/test";
import { inviteLink } from "./helpers/hubLinks";
import { chooseHomeHub, confirmInApp, expectInHub, hubApi, newMemberPage, uniqueName, OWNER_NAME } from "../live/helpers/live";
import {
  asksForTheFloor, bannedAndLetBack, closedWhileDown, expectHears, expel, listedIn, makeChannel, shareChannel, forumNewsAndReadOnly, switchesRooms, vanishesFromRoom, expectInRoom, hostHub, leavesRoom, losesAndGetsBack, memberOn, message, NO_ALLIANCE, openCameraOf, openChannel, person, roleOpensAndCloses, row, say, seesCrestOf,
  seesCameraFromOutside, renameHome, shareScreen, transmitContinuously, watchShare, WORLD,
} from "../live/helpers/alliance";
import { backToChannels, becomeFriends, playsClip, refusesWhispers, whispers, writesPrivately } from "../live/helpers/alliedPeople";
import { tourForum, tourText } from "../live/helpers/alliedTour";
import { attachDesktopOnFailure, launchDesktopApp, type DesktopApp } from "./helpers/desktopApp";
import { createDesktopIdentity, joinHub } from "./helpers/onboardDesktop";

// D04 — the desktop app in channels an allied hub owns, as live P59, P60 and
// P63 have it on web: the shell runs its own hub sockets and voice pipeline, so
// none of the web's proof carries over. Then its own hub is down when it opens.

const NOW = { timeout: 5_000 };
const FAKE_MEDIA = [
  "--use-fake-ui-for-media-stream",
  "--use-fake-device-for-media-stream",
  "--mute-audio",
  '--auto-select-desktop-capture-source="Entire screen"',
];

test.describe.serial("desktop in allied channels", () => {
  test.skip(!WORLD, NO_ALLIANCE);
  test.use({ actionTimeout: 20_000 });
  let desktop: DesktopApp;
  const me = uniqueName("Desk");

  test.beforeAll(async () => {
    test.setTimeout(900_000);
    desktop = await launchDesktopApp({ browserArgs: FAKE_MEDIA, timeoutMs: 800_000 });
    desktop.page.setDefaultTimeout(20_000);
    await createDesktopIdentity(desktop.page, me);
    await joinHub(desktop.page, me, inviteLink(WORLD!.home.url, WORLD!.home.invite), { homeHub: false });
  });
  // eslint-disable-next-line no-empty-pattern
  test.afterEach(async ({}, testInfo) => attachDesktopOnFailure(desktop, testInfo));
  test.afterAll(async () => { await desktop?.close(); });

  test("text and forums, live with web clients on other hubs", async ({ page, browser }) => {
    const w = WORLD!;
    const d = desktop.page;
    const adaName = uniqueName("Ada");
    const ada = await memberOn(browser, w.host, adaName);
    try {
      await page.goto("/");
      await expectInHub(page);
      for (const p of [page, ada.page, d]) await openChannel(p, w.text.name);

      const hello = uniqueName("hello");
      await say(d, hello);
      for (const p of [page, ada.page]) {
        await expect(message(p, hello)).toHaveCount(1, NOW);
        await expect(message(p, hello)).toContainText(me);
      }
      await expect(message(d, hello)).toHaveCount(1);
      await ada.page.locator('form[aria-label="Compose message"] input[type=text]').pressSequentially("typing now", { delay: 60 });
      await expect(d.getByText(new RegExp(`${adaName}.*typing`))).toBeVisible(NOW);

      await say(ada.page, uniqueName("raid") + " :pact:");
      await expect.poll(() => d.locator(".message .inline-emoji").last().evaluate((i: HTMLImageElement) => i.naturalWidth), { timeout: 10_000 }).toBeGreaterThan(0);

      const answer = uniqueName("answer");
      await say(ada.page, answer);
      await expect(message(d, answer)).toHaveCount(1, NOW);
      await message(d, answer).hover();
      await message(d, answer).locator(".reaction-add-btn").click();
      await d.locator(".reaction-picker-popup .reaction-picker-emoji").first().click();
      for (const p of [page, ada.page, d]) await expect(message(p, answer).locator(".reaction-chip")).toHaveText(/1/, NOW);

      for (const name of [adaName, me, OWNER_NAME]) await expect(person(d, name)).toBeVisible({ timeout: 15_000 });
      await d.screenshot({ path: "test-results/desktop-allied-text.png" });

      await openChannel(d, w.forum.name);
      await d.getByText(w.post).first().click();
      await expect(d.locator(".forum-post-title")).toContainText(w.post);
      await expect(row(d, w.text.name).locator(".channel-unread-dot")).toHaveCount(0);
      await say(ada.page, uniqueName("later"));
      await expect(row(d, w.text.name).locator(".channel-unread-dot")).toBeVisible(NOW);

      await openChannel(ada.page, w.forum2.name);
      await openChannel(d, w.forum2.name);
      const title = uniqueName("Raid");
      await d.getByRole("button", { name: /new post/i }).first().click();
      await d.getByPlaceholder(/title/i).fill(title);
      await d.locator("textarea").last().fill("with details");
      await d.getByRole("button", { name: /^(post|publish|create post)$/i }).last().click();
      await expect(ada.page.getByText(title).first()).toBeVisible({ timeout: 10_000 });
    } finally {
      await ada.context.close();
    }
  });

  for (const [what, tour] of [["text channel", tourText], ["forum", tourForum]] as const) {
    test(`a guest has everything a member has in the ${what}`, async ({ browser }) => {
      const name = uniqueName("Ada");
      const ada = await memberOn(browser, WORLD!.host, name);
      try {
        await tour(WORLD!, { page: desktop.page, name: me }, { page: ada.page, name });
      } finally {
        await ada.context.close();
      }
    });
  }

  test("an alliance role opens and closes a channel for who is looking", async () => {
    await roleOpensAndCloses(desktop.page, me);
  });

  test("voice, cameras and screens in the allied room, both ways", async ({ browser }) => {
    const w = WORLD!;
    const d = desktop.page;
    const adaName = uniqueName("Ada");
    const { context, page: ada } = await memberOn(browser, w.host, adaName);
    try {
      await transmitContinuously(ada);
      await row(ada, w.voice.name).dblclick();
      await expectInRoom(ada, w.voice.name);

      await expect(d.locator(".channel-item-wrap", { has: row(d, w.voice.name) })).toContainText(adaName);
      await openChannel(d, w.voice.name);
      await seesCameraFromOutside(d, ada, adaName);
      await row(d, w.voice.name).dblclick();
      await expect(d.locator(".confirm-modal")).toContainText(w.host.name);
      await confirmInApp(d);
      await expectInRoom(d, w.voice.name);
      await ada.bringToFront();
      await expectHears(d);

      await openChannel(ada, w.voice.name);
      await d.getByRole("button", { name: "Turn on camera" }).click();
      await openCameraOf(ada, me);
      await ada.getByRole("button", { name: "Turn on camera" }).click();
      await openCameraOf(d, adaName);
      await d.screenshot({ path: "test-results/desktop-allied-voice.png" });

      await shareScreen(d);
      await watchShare(ada);
      await d.getByRole("button", { name: /Stop (sharing|screen)/i }).first().click();
      await expect(ada.locator(".live-chip")).toHaveCount(0, { timeout: 20_000 });
      await shareScreen(ada);
      await expect(ada.getByRole("button", { name: /Stop (sharing|screen)/i }).first()).toBeVisible();
      await watchShare(d);

      const [mine, hers] = [{ page: d, name: me }, { page: ada, name: adaName }];
      await whispers(mine, hers);
      await whispers(hers, mine);
      await refusesWhispers(mine, hers);
      await playsClip(mine, hers, w.clip);
      await playsClip(hers, mine, w.clip);

      await d.getByRole("button", { name: "Leave voice" }).first().click();
      await expect(d.locator(".voice-status-room")).toHaveCount(0);
      await row(d, w.voice.name).dblclick();
      await expectInRoom(d, w.voice.name);
      await d.getByRole("button", { name: "Leave voice" }).first().click();
      // Still watching from outside the room, until whoever shares goes.
      await expect(d.locator(".ss-overlay__title")).toHaveText(adaName);
    } finally {
      await context.close();
    }
    await expect(d.locator(".ss-overlay")).toHaveCount(0, { timeout: 15_000 });
  });

  test("what the host takes away is off with the reason, a ban included", async ({ browser }) => {
    const w = WORLD!;
    const { context, page: ada } = await memberOn(browser, w.host, uniqueName("Ada"));
    try {
      await openChannel(ada, w.voice.name);
      await openChannel(desktop.page, w.voice.name);
      await row(desktop.page, w.voice.name).dblclick();
      await expectInRoom(desktop.page, w.voice.name);
      await row(ada, w.voice.name).dblclick();
      await expectInRoom(ada, w.voice.name);
      await losesAndGetsBack(desktop.page, me, ada);
      await bannedAndLetBack(desktop.page, me, ada);
    } finally {
      await context.close();
    }
  });

  test("from room to room, invisible in one, and news in a forum", async ({ page, browser }) => {
    const w = WORLD!;
    const ada = await memberOn(browser, w.host, uniqueName("Ada"));
    try {
      await page.goto("/");
      await expectInHub(page);
      const own = uniqueName("den");
      await hubApi(page, "/channels", { method: "POST", body: { name: own, channel_type: "voice" } });
      await switchesRooms(desktop.page, me, own, ada.page, false);
      await vanishesFromRoom(desktop.page, me, [ada.page, page]);
      await leavesRoom(desktop.page);
      await forumNewsAndReadOnly(desktop.page, ada.page);
    } finally {
      await ada.context.close();
    }
  });

  test("a raised hand gets the floor, and a crest from another hub shows", async ({ page, browser }) => {
    const w = WORLD!;
    const adaName = uniqueName("Ada");
    const ada = await memberOn(browser, w.host, adaName);
    try {
      // The real microphone's silence is not sent; a clip is.
      await asksForTheFloor(desktop.page, me, ada.page, adaName, () =>
        playsClip({ page: desktop.page, name: me }, { page: ada.page, name: adaName }, w.clip));
      await desktop.page.getByRole("button", { name: /Leave|Disconnect/ }).first().click();
      await page.goto("/");
      await expectInHub(page);
      for (const p of [page, desktop.page]) await openChannel(p, w.text.name);
      const text = uniqueName("crested");
      await say(page, text);
      await seesCrestOf(desktop.page, OWNER_NAME, text);
    } finally {
      await ada.context.close();
    }
  });

  test("someone met in an allied channel is written to in private and befriended", async ({ browser }) => {
    const w = WORLD!;
    const name = uniqueName("Ada");
    const ada = await newMemberPage(browser, name, { url: w.host.url, inviteCode: w.host.invite });
    try {
      await chooseHomeHub(desktop.page, w.home.url);
      const [mine, hers] = [{ page: desktop.page, name: me }, { page: ada.page, name }];
      await writesPrivately(mine, hers);
      await becomeFriends(mine, hers);
      await backToChannels(desktop.page);
    } finally {
      await ada.context.close();
    }
  });

  test("a link copied on the owner hub, and out of the room when their own hub puts them out", async ({ browser }) => {
    const w = WORLD!;
    const d = desktop.page;
    const ada = await memberOn(browser, w.host, uniqueName("Ada"));
    const name = uniqueName("hall");
    const paste = async (text: string) => {
      await d.locator(".top-bar-hubs:visible").click();
      await d.getByRole("dialog", { name: "Your hubs" }).getByRole("button", { name: "Join a hub" }).click();
      await d.getByRole("dialog").getByRole("textbox").first().fill(text);
    };
    const openHub = async (url: string) => {
      await d.locator(".top-bar-hubs:visible").click();
      await d.locator(`.hub-drawer-open[title*="${new URL(url).host}"]`).click();
    };
    try {
      await makeChannel(name);
      await openChannel(ada.page, name);
      const text = uniqueName("welcome");
      await say(ada.page, text);
      await shareChannel(name);
      await expect(person(ada.page, me)).toHaveCount(1, { timeout: 10_000 });
      await ada.context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await message(ada.page, text).hover();
      await message(ada.page, text).getByRole("button", { name: "Copy message link" }).click();
      const link = await ada.page.evaluate(() => navigator.clipboard.readText());
      await expect(row(d, name)).toBeEnabled({ timeout: 10_000 });
      await paste(link);
      await expect(message(d, text)).toBeVisible({ timeout: 10_000 });
      await expect(d.getByRole("dialog")).toHaveCount(0);

      await paste(inviteLink(w.third.url, w.third.invite));
      await d.keyboard.press("Enter");
      await expect(d.locator(".top-bar-hubs:visible")).toContainText("2", { timeout: 20_000 });
      await openHub(w.third.url);
      await expect(d.locator(".hub-header-name")).toHaveText(w.third.name);
      await openChannel(ada.page, w.voice.name);
      await openChannel(d, w.voice.name);
      await row(d, w.voice.name).dblclick();
      await expectInRoom(d, w.voice.name);
      await expect(listedIn(ada.page, w.voice.name, me)).toHaveCount(1, { timeout: 10_000 });
      await expel(me);
      await expect(listedIn(ada.page, w.voice.name, me)).toHaveCount(0, { timeout: 10_000 });
      await expect(d.locator(".voice-status-room")).toHaveCount(0, { timeout: 10_000 });
      await d.screenshot({ path: "test-results/desktop-expelled.png" });
      await d.getByRole("button", { name: "Remove this hub" }).click();
      await d.locator(".remove-hub-modal .modal-actions .danger").click();
      await expect(d.locator(".top-bar-hubs:visible")).toContainText("1", { timeout: 10_000 });
      await openHub(w.home.url);
      await expect(d.locator(".hub-header-name")).toHaveText(w.home.name);
    } finally {
      await ada.context.close();
    }
  });

  test("a hub that takes another name shows it at once", async () => {
    const w = WORLD!;
    const d = desktop.page;
    const other = uniqueName("Renamed");
    await expect(d.locator(".hub-header-name")).toHaveText(w.home.name);
    try {
      await renameHome(other);
      await expect(d.locator(".hub-header-name")).toHaveText(other, { timeout: 10_000 });
    } finally {
      await renameHome(w.home.name);
    }
    await expect(d.locator(".hub-header-name")).toHaveText(w.home.name, { timeout: 10_000 });
  });

  test("the owner hub goes down and comes back", async ({ browser }) => {
    const w = WORLD!;
    const d = desktop.page;
    const eveName = uniqueName("Eve");
    const eve = await memberOn(browser, w.host, eveName);
    await openChannel(d, w.text.name);
    await expect(d.locator(".user-list-item:not(.offline)", { hasText: eveName })).toBeVisible({ timeout: 10_000 });
    await hostHub("stop");
    try {
      await expect(d.getByText(`${w.host.name}, which hosts this channel, is not answering right now`, { exact: false })).toBeVisible({ timeout: 60_000 });
      await expect(row(d, w.text.name)).toBeDisabled();
      await closedWhileDown(d, eveName);
      await d.screenshot({ path: "test-results/desktop-allied-down.png" });
    } finally {
      await hostHub("start");
      await eve.context.close();
    }
    await expect(d.locator('form[aria-label="Compose message"] input[type=text]')).toBeVisible({ timeout: 60_000 });
    const ada = await memberOn(browser, w.host, uniqueName("Ada"));
    try {
      await openChannel(ada.page, w.text.name);
      const back = uniqueName("back");
      await say(d, back);
      await expect(message(ada.page, back)).toHaveCount(1, { timeout: 10_000 });
    } finally {
      await ada.context.close();
    }
  });

  test("a hub that is down when the app opens stays listed and comes back by itself", async ({ browser }) => {
    const w = WORLD!;
    // The host too, so one hub is up and one is down at the start.
    await desktop.page.locator(".top-bar-hubs:visible").click();
    await desktop.page.getByRole("dialog", { name: "Your hubs" }).getByRole("button", { name: "Join a hub" }).click();
    const address = desktop.page.getByRole("dialog").getByRole("textbox");
    await address.fill(inviteLink(w.host.url, w.host.invite));
    await address.press("Enter");
    const openHost = async () => {
      await desktop.page.locator(".top-bar-hubs:visible").click();
      await desktop.page.locator(`.hub-drawer-open[title*="${new URL(w.host.url).host}"]`).click();
    };
    await openHost();
    await expect(desktop.page.locator(".hub-header-name")).toHaveText(w.host.name);

    const home = desktop.home;
    await desktop.close({ keepHome: true });
    await hostHub("stop");
    try {
      desktop = await launchDesktopApp({ browserArgs: FAKE_MEDIA, home });
      desktop.page.setDefaultTimeout(20_000);
      await expect(desktop.page.locator(".top-bar-hubs:visible")).toContainText("2", { timeout: 60_000 });
      await desktop.page.locator(".top-bar-hubs:visible").click();
      await expect(desktop.page.locator(".hub-drawer-row.offline")).toHaveCount(1);
      await expect(desktop.page.locator(".hub-drawer-row.offline")).toContainText(`${w.host.name}Not answering`);
      await desktop.page.screenshot({ path: "test-results/desktop-hub-list.png" });
      await desktop.page.keyboard.press("Escape");
      await openHost();
      await expect(desktop.page.getByRole("heading", { name: `${w.host.name} is not answering` })).toBeVisible();
      await desktop.page.screenshot({ path: "test-results/desktop-hub-away.png" });
    } finally {
      await hostHub("start");
    }
    await expect(desktop.page.locator(".hub-header-name")).toHaveText(w.host.name, { timeout: 60_000 });
    await openChannel(desktop.page, w.text.name);
    await say(desktop.page, uniqueName("again"));

    // A member of both hubs now: a mention is one, and read on one is read on both.
    const ada = await memberOn(browser, w.host, uniqueName("Ada"));
    try {
      const badges = desktop.page.locator(".hub-unread-pill.mention:visible");
      await openChannel(desktop.page, w.forum.name);
      await openChannel(ada.page, w.text.name);
      await expect(person(ada.page, me)).toHaveCount(1, { timeout: 15_000 });
      await say(ada.page, `@${me} raid tonight`);
      await expect(badges.first()).toHaveText("1", { timeout: 10_000 });
      await expect(badges.filter({ hasText: /^2$/ })).toHaveCount(0);
      await openChannel(desktop.page, w.text.name);
      await expect(badges).toHaveCount(0, { timeout: 10_000 });
    } finally {
      await ada.context.close();
    }
  });

  test("put out while the app was closed, they are back in that hub with an invite", async ({ browser }) => {
    test.setTimeout(240_000);
    const w = WORLD!;
    const own = uniqueName("own");
    await makeChannel(own);
    const home = desktop.home;
    await desktop.close({ keepHome: true });
    await expel(me, "host");
    desktop = await launchDesktopApp({ browserArgs: FAKE_MEDIA, home });
    const d = desktop.page;
    d.setDefaultTimeout(20_000);
    await expect(d.locator(".top-bar-hubs:visible")).toContainText("2", { timeout: 60_000 });
    await expect(row(d, w.text.name)).toBeVisible();
    await row(d, w.voice.name).dblclick();
    await expectInRoom(d, w.voice.name);
    const refused = d.getByText("This hub hasn't admitted you");
    const openHost = async () => {
      await d.locator(".top-bar-hubs:visible").click();
      await d.locator(`.hub-drawer-open[title*="${new URL(w.host.url).host}"]`).click();
      await expect(refused).toBeVisible();
    };
    await openHost();
    await expect(d.locator(".hub-header-name")).toHaveText(w.host.name);

    // The page takes the place of the messages only: the room, the search,
    // what was saved and the palette are where they always are.
    await expect(d.locator(".voice-status-room")).toHaveText(w.voice.name);
    await expect(row(d, w.text.name)).toHaveCount(0);
    const nora = await memberOn(browser, w.host, uniqueName("Nora"));
    try {
      await row(nora.page, w.voice.name).dblclick();
      await expectInRoom(nora.page, w.voice.name);
      const off = nora.page.locator(".channel-item-wrap", { has: row(nora.page, w.voice.name) }).locator(".voice-self-state");
      await expect(listedIn(nora.page, w.voice.name, me)).toHaveCount(1);
      await expect(off).toHaveCount(0);
      await d.getByRole("button", { name: /^Mute mic/ }).first().click();
      await expect(off).toHaveCount(1);
      await d.getByRole("button", { name: /^Unmute mic/ }).first().click();
      await expect(off).toHaveCount(0);
    } finally {
      await nora.context.close();
    }
    await d.keyboard.press("Control+k");
    await expect(d.locator(".global-search-input")).toBeVisible();
    await d.keyboard.press("Escape");
    await expect(d.locator(".global-search-input")).toHaveCount(0);
    await d.keyboard.press("Control+p");
    await d.locator(".palette-input").fill(w.text.name);
    await d.keyboard.press("Enter");
    await expect(refused).toHaveCount(0);
    await expect(d.locator('form[aria-label="Compose message"] input[type=text]')).toBeVisible();
    await openHost();
    await d.getByRole("button", { name: "Leave voice" }).first().click();
    await expect(d.locator(".voice-status-room")).toHaveCount(0);

    // A notice from another hub leads there, from this page too.
    const eve = await memberOn(browser, w.home, uniqueName("Eve"));
    const called = uniqueName("called");
    try {
      await openChannel(eve.page, w.text.name);
      await say(eve.page, `@${me} ${called}`);
      await expect(d.locator(".hub-unread-pill.mention:visible").first()).toBeVisible();
      await d.screenshot({ path: "test-results/desktop-refused.png" });
      await d.getByRole("button", { name: /^Activity/ }).first().click();
      await d.locator(".activity-panel").getByText(called).click();
      await expect(message(d, called)).toHaveCount(1);
      await expect(d.getByText("This hub hasn't admitted you")).toHaveCount(0);
    } finally {
      await eve.context.close();
    }
    await d.locator(".top-bar-hubs:visible").click();
    await d.locator(`.hub-drawer-open[title*="${new URL(w.host.url).host}"]`).click();
    await d.getByRole("textbox", { name: "Invite code" }).fill(w.host.invite);
    await d.getByRole("button", { name: "Join with invite" }).click();

    // The hub's own channels, and what is written stays in it.
    await openChannel(d, own);
    const text = uniqueName("mine");
    await say(d, text);
    await expect(message(d, text)).toHaveCount(1);
    const ada = await memberOn(browser, w.host, uniqueName("Ada"));
    try {
      await openChannel(ada.page, own);
      await expect(message(ada.page, text)).toHaveCount(1);
    } finally {
      await ada.context.close();
    }
  });

  test("a hub that takes the question and never answers does not hold the others, and a removed one stays out", async () => {
    test.setTimeout(240_000);
    const w = WORLD!;
    const home = desktop.home;
    await desktop.close({ keepHome: true });
    const open = new Set<Socket>();
    const silent = createServer((c) => { open.add(c); c.on("error", () => {}); });
    await new Promise<void>((ok) => silent.listen(0, "127.0.0.1", ok));
    const list = readdirSync(home, { recursive: true, encoding: "utf8" }).find((p) => basename(p) === "hubs.json")!;
    const saved = JSON.parse(readFileSync(join(home, list), "utf8")) as { hub_id: string; hub_name: string; hub_url: string }[];
    const url = `http://127.0.0.1:${(silent.address() as AddressInfo).port}`;
    writeFileSync(join(home, list), JSON.stringify([{ hub_id: "ab".repeat(32), hub_name: "Silent", hub_url: url }, ...saved]));
    try {
      desktop = await launchDesktopApp({ browserArgs: FAKE_MEDIA, home });
      desktop.page.setDefaultTimeout(20_000);
      await expect(desktop.page.locator(".top-bar-hubs:visible")).toContainText("3", { timeout: 8_000 });
      await expect(row(desktop.page, w.text.name)).toBeEnabled({ timeout: 10_000 });
      await desktop.page.locator(".top-bar-hubs:visible").click();
      await expect(desktop.page.locator(".hub-drawer-row.offline")).toContainText("SilentNot answering");
    } finally {
      for (const c of open) c.destroy();
      silent.close();
    }

    // The host, four seconds late on every connection.
    await desktop.close({ keepHome: true });
    const slow = createServer((c) => {
      open.add(c);
      c.on("error", () => {});
      setTimeout(() => {
        const on = connect(Number(new URL(w.host.url).port), "127.0.0.1");
        on.on("error", () => c.destroy());
        c.pipe(on).pipe(c);
      }, 4_000);
    });
    await new Promise<void>((ok) => slow.listen(0, "127.0.0.1", ok));
    const late = `http://127.0.0.1:${(slow.address() as AddressInfo).port}`;
    writeFileSync(join(home, list), JSON.stringify(saved.map((h) => (h.hub_name === w.host.name ? { ...h, hub_url: late } : h))));
    try {
      desktop = await launchDesktopApp({ browserArgs: FAKE_MEDIA, home });
      const d = desktop.page;
      d.setDefaultTimeout(20_000);
      await expect(d.locator(".top-bar-hubs:visible")).toContainText("2", { timeout: 10_000 });
      await d.locator(".top-bar-hubs:visible").click();
      await d.locator(`.hub-drawer-open[title*="${new URL(late).host}"]`).click();
      await d.getByRole("button", { name: "Remove this hub" }).click();
      await d.locator(".remove-hub-modal .modal-actions .danger").click();
      await expect(d.locator(".top-bar-hubs:visible")).toContainText("1");
      await d.waitForTimeout(28_000);
      await expect(d.locator(".top-bar-hubs:visible")).toContainText("1");
      expect(readFileSync(join(home, list), "utf8")).not.toContain(w.host.name);
    } finally {
      for (const c of open) c.destroy();
      slow.close();
    }
  });
});
