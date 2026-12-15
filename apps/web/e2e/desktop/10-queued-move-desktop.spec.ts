import { test, expect, type Page } from "@playwright/test";
import { inviteLink } from "./helpers/hubLinks";
import { channelButton, createChannel, expectInHub, hubApi, HUB_URL, uniqueName } from "../live/helpers/live";
import { attachDesktopOnFailure, launchDesktopApp, type DesktopApp } from "./helpers/desktopApp";
import { createDesktopIdentity, joinHub } from "./helpers/onboardDesktop";

// D10 — a queued event assignment applies when the desktop joins voice. The
// hub pushes the move right after accepting the join, while it is still under
// way: desktop then joined a second time without leaving the first, and the
// shell refused with "Already in a voice channel" (Wavvon-clients#773). The
// web half is live P49. Desktop then read the move as arriving out of voice
// and prompted instead: voice_join returns before the hub answers, and the
// push lands in between (Wavvon-clients#784).

async function openEventsTab(page: Page, channel: string) {
  await channelButton(page, channel).click({ timeout: 60_000 });
  await page.getByRole("button", { name: "Events", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Upcoming events" })).toBeVisible({ timeout: 30_000 });
}

test.describe("desktop queued voice move", () => {
  let desktop: DesktopApp;

  test.beforeAll(async () => {
    desktop = await launchDesktopApp();
  });

  // eslint-disable-next-line no-empty-pattern
  test.afterEach(async ({}, testInfo) => {
    await attachDesktopOnFailure(desktop, testInfo);
  });

  test.afterAll(async () => {
    await desktop?.close();
  });

  test("joining any channel lands the desktop in its assigned one", async ({ page }) => {
    test.setTimeout(600_000);
    await page.goto("/");
    await expectInHub(page);

    const anchor = uniqueName("draid");
    const dest = uniqueName("dsquad");
    await createChannel(page, anchor, "Voice channel");
    await createChannel(page, dest, "Voice channel");
    const invite = await hubApi<{ code: string }>(page, "/invites", { method: "POST", body: {} });

    await openEventsTab(page, anchor);
    await page.getByRole("button", { name: "+ Create event" }).click();
    const composer = page.getByRole("dialog", { name: "Create event" });
    const title = uniqueName("draid-event");
    await composer.getByPlaceholder("Event title").fill(title);
    await composer.locator("#event-start").fill("2030-01-01T18:00");
    await composer.getByRole("button", { name: "+ Add slot" }).click();
    await composer.getByPlaceholder("Slot name (e.g. Tank)").fill("DPS");
    await composer.getByRole("button", { name: "Create event", exact: true }).click();
    await expect(composer).not.toBeVisible();
    const card = page.locator(".event-card").filter({ hasText: title });
    await expect(card).toBeVisible();

    const d = desktop.page;
    const who = uniqueName("Dpsdesk");
    await createDesktopIdentity(d, who);
    await joinHub(d, who, inviteLink(HUB_URL, invite.code));

    // The desktop claims the slot and stays out of voice: the assignment queues.
    await openEventsTab(d, anchor);
    const dCard = d.locator(".event-card").filter({ hasText: title });
    await dCard.getByRole("button", { name: "Claim", exact: true }).first().click({ timeout: 30_000 });
    await expect(dCard.getByText("You")).toBeVisible({ timeout: 15_000 });

    await card.getByRole("button", { name: "Staging", exact: true }).click();
    const staging = page.getByRole("dialog", { name: new RegExp(`^Staging: ${title}`) });
    const dps = staging.getByRole("group", { name: "DPS" });
    await expect(dps).toContainText(who, { timeout: 15_000 });
    await dps.getByRole("combobox", { name: "Move to…" }).selectOption({ label: dest });
    await dps.getByRole("button", { name: "Move to…", exact: true }).click();
    await expect(dps).toContainText(`${dest}, not in voice yet`, { timeout: 15_000 });

    // A narrow window (the CI runner's) shows the events as a dialog over the
    // channel list; close it so the double-click reaches the channel.
    const eventsDialog = d.getByRole("dialog", { name: "Upcoming events" });
    if (await eventsDialog.isVisible()) {
      await d.keyboard.press("Escape");
      await expect(eventsDialog).toBeHidden();
    }

    // Joining the anchor applies the assignment: the desktop ends up in dest.
    await channelButton(d, anchor).dblclick();
    await expect(d.getByText(`Moved to ${dest}`)).toBeVisible({ timeout: 30_000 });
    // The label alone proves nothing: the move sets it from the push before
    // the join is made. The desktop lists itself under a room only once the
    // hub has answered voice_joined for it.
    const inRoom = (channel: string) =>
      d.locator("li.channel-item-wrap").filter({ has: channelButton(d, channel) })
        .locator(".channel-participant").filter({ hasText: who });
    await expect(inRoom(dest)).toBeVisible({ timeout: 30_000 });
    await expect(inRoom(anchor)).toHaveCount(0);
    // And the organizer sees it land: an invisible desktop (a presence left in
    // a shared WebView profile) was announced to nobody.
    await expect(dps).toContainText(`in ${dest}`, { timeout: 15_000 });
    await expect(d.locator(".voice-status-room").first()).toHaveText(dest);
    // Desktop plays through its own audio stack, which no browser switch mutes.
    await d.getByRole("button", { name: "Mute all audio" }).first().click();
    await expect(d.getByText(/Already in a voice channel/)).toHaveCount(0);
  });
});
