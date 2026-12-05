import { test, expect, type Page } from "@playwright/test";
import { openHubAdminSection } from "../helpers/settings";
import { channelButton, confirmInApp, createChannel, expectInHub, hubApi, newMemberPage, uniqueName } from "./helpers/live";

// P33 — ban a member from the right-click menu. The client used to POST to
// /admin/bans (and DELETE /admin/members/... for kick, /admin/members/../mute
// for mute) — none of which exist; the real routes are /moderation/{bans,kick,
// mutes}. So moderation from the member menu silently errored.

test("owner bans a member via the right-click menu", async ({ page, browser }) => {
  test.setTimeout(90000);
  await page.goto("/");
  await expectInHub(page);

  const channel = uniqueName("mod");
  await createChannel(page, channel);
  await channelButton(page, channel).click();

  const memberName = uniqueName("Target");
  const { context, page: member } = await newMemberPage(browser, memberName);
  try {
    await channelButton(member, channel).click();

    // The member shows up in the owner's member list.
    const row = page.locator("li.user-list-item", { hasText: memberName }).first();
    await expect(row).toBeVisible({ timeout: 15000 });

    // Right-click → context menu → Ban, then the app's confirmation.
    await row.click({ button: "right" });
    await page.getByRole("button", { name: "Ban", exact: true }).click();
    await confirmInApp(page);

    // The ban landed server-side (previously the wrong endpoint 404/405'd).
    await expect
      .poll(async () => (await hubApi<unknown[]>(page, "/moderation/bans")).length, { timeout: 10000 })
      .toBeGreaterThan(0);

    // The hub only broadcasts MemberOffline for a ban, so the row used to stay
    // and a banned member looked merely offline.
    await expect(row).toHaveCount(0, { timeout: 10000 });
  } finally {
    await context.close();
  }
});

async function openAdminTab(page: Page, tab: string) {
  await page.locator(".hub-header-button").click();
  await page.getByRole("button", { name: "Hub settings" }).click();
  await openHubAdminSection(page, tab);
}

// The admin Members tab swallowed every result: kick and ban ended in
// .catch(() => {}), mute and timeout in empty catches, and nothing on screen
// changed, so a moderator on the pilot kicked one member eleven times in two
// seconds (Wavvon-clients#164).
test("hub admin says what a mute and a kick did", async ({ page, browser }) => {
  test.setTimeout(90000);
  await page.goto("/");
  await expectInHub(page);

  const memberName = uniqueName("Muted");
  const { context } = await newMemberPage(browser, memberName);
  try {
    await openAdminTab(page, "Members");
    // A member row says who they are; its Actions menu holds what can be done
    // to them, and offers only what applies now.
    const row = page.locator(".pp-member", { hasText: memberName });
    const actions = row.getByRole("button", { name: "Actions" });
    await actions.click();
    await row.getByRole("menuitem", { name: "Mute", exact: true }).click();
    await expect(page.getByText(`${memberName} is muted.`)).toBeVisible({ timeout: 10000 });
    await expect(row.locator(".vs-row-desc")).toContainText("muted");
    await actions.click();
    await expect(row.getByRole("menuitem", { name: "Unmute", exact: true })).toBeVisible();
    await expect(row.getByRole("menuitem", { name: "Mute", exact: true })).toHaveCount(0);

    // A hub kick asks first and says what it ends.
    await row.getByRole("menuitem", { name: "Kick…", exact: true }).click();
    await expect(page.locator(".confirm-modal")).toContainText("Certificates and conditional badges");
    await confirmInApp(page);
    await expect(page.getByText(`${memberName} was kicked.`)).toBeVisible({ timeout: 10000 });
    await expect(row).toHaveCount(0);
  } finally {
    await context.close();
  }
});
