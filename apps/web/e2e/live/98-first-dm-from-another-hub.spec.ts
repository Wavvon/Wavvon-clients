import { test, expect } from "@playwright/test";
import { expectInHub, newMemberPage, uniqueName } from "./helpers/live";
import { callOn, joinSecond, SECOND } from "./helpers/secondHub";

// P98 — the first DM from someone who is not on the recipient's home hub
// shows up while the recipient is connected, under the sender's name (#1110,
// Wavvon-server#736); so do the messages that come while the conversation is
// closed, and a name the sender changes later.
//
// Needs the second hub P77 uses; skipped without it.

test("a first DM from another hub appears at once with the sender's name", async ({ page, browser }) => {
  test.skip(!SECOND, "needs a second hub: set WAVVON_E2E_SECOND_HUB_URL");
  test.setTimeout(180000);
  const [rosa, milo] = [uniqueName("Rosa"), uniqueName("Milo")];

  await page.goto("/");
  await expectInHub(page);
  await joinSecond(page, SECOND!);
  const { code } = await callOn<{ code: string }>(page, SECOND!, "/invites", {});

  // Rosa's home hub is the first one; she meets Milo, who is only on the second.
  const a = await newMemberPage(browser, rosa);
  const b = await newMemberPage(browser, milo, { url: SECOND!, inviteCode: code });
  try {
    await joinSecond(a.page, `${SECOND}/join/${code}`);
    // Back on her home hub, where Milo is no member.
    await a.page.locator(".top-bar-hubs:visible").click();
    await a.page.locator(`.hub-drawer-open:not([title*="${new URL(SECOND!).host}"])`).first().click();
    await expectInHub(a.page);
    await a.page.getByTitle("Direct Messages").first().click();
    await expect(a.page.locator("li.channel-item", { hasText: "@" })).toHaveCount(0);

    await b.page.locator("li.user-list-item", { hasText: rosa }).first().click({ button: "right" });
    await b.page.locator(".context-menu").getByText("Direct message").click();
    const box = b.page.getByPlaceholder("Write a message");
    await box.fill("hello from the other hub");
    await box.press("Enter");

    const row = a.page.locator("li.channel-item", { hasText: milo });
    await expect(row).toBeVisible({ timeout: 15000 });
    await row.click();
    await expect(a.page.getByText("hello from the other hub")).toBeVisible({ timeout: 15000 });
    await expect(a.page.locator(".messages")).toContainText(milo);

    // Away from the conversation, on the channels, while Milo writes again.
    const renamed = uniqueName("Milone");
    await a.page.locator(".top-bar-hubs:visible").click();
    await a.page.locator(`.hub-drawer-open:not([title*="${new URL(SECOND!).host}"])`).first().click();
    await expectInHub(a.page);
    await callOn(b.page, SECOND!, "/me", { display_name: renamed }, "PATCH");
    await box.fill("a second message");
    await box.press("Enter");
    await a.page.getByTitle("Direct Messages").first().click();
    const renamedRow = a.page.locator("li.channel-item", { hasText: renamed });
    await expect(renamedRow).toBeVisible({ timeout: 15000 });
    await renamedRow.click();
    await expect(a.page.getByText("a second message")).toBeVisible({ timeout: 15000 });
  } finally {
    await a.context.close();
    await b.context.close();
  }
});

test("a first DM reaches someone met on another hub", async ({ page, browser }) => {
  test.skip(!SECOND, "needs a second hub: set WAVVON_E2E_SECOND_HUB_URL");
  test.setTimeout(180000);
  const [rosa, milo] = [uniqueName("Rosa"), uniqueName("Milo")];

  await page.goto("/");
  await expectInHub(page);
  await joinSecond(page, SECOND!);
  const { code } = await callOn<{ code: string }>(page, SECOND!, "/invites", {});

  // Rosa's home hub, the first one, has never heard of Milo.
  const a = await newMemberPage(browser, rosa);
  const b = await newMemberPage(browser, milo, { url: SECOND!, inviteCode: code });
  try {
    await joinSecond(a.page, `${SECOND}/join/${code}`);
    await a.page.locator("li.user-list-item", { hasText: milo }).first().click({ button: "right" });
    await a.page.locator(".context-menu").getByText("Direct message").click();
    await expect(a.page.locator("li.channel-item", { hasText: milo })).toBeVisible({ timeout: 15000 });
    const box = a.page.getByPlaceholder("Write a message");
    await box.fill("hello Milo");
    await box.press("Enter");
    // Encrypted: Milo's keys were found on the hub where they met.
    await expect(a.page.getByText("hello Milo")).toBeVisible({ timeout: 15000 });
    await expect(a.page.getByRole("dialog")).toHaveCount(0);

    await b.page.getByTitle("Direct Messages").first().click();
    const row = b.page.locator("li.channel-item", { hasText: rosa });
    await expect(row).toBeVisible({ timeout: 15000 });
    await row.click();
    await expect(b.page.getByText("hello Milo")).toBeVisible({ timeout: 15000 });

    // Read while looking at it: nothing left unread, here or after leaving.
    await box.fill("still there?");
    await box.press("Enter");
    await expect(b.page.getByText("still there?")).toBeVisible({ timeout: 15000 });
    await expect(row.locator(".channel-unread-dot")).toHaveCount(0);
  } finally {
    await a.context.close();
    await b.context.close();
  }
});
