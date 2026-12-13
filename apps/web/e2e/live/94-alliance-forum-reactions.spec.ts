import { test, expect, type Locator } from "@playwright/test";
import { expectInHub } from "./helpers/live";

// P94 — reactions in a forum the allied hub shares (#684).
//
// A member of this hub, a stranger on the host, opens a forum post that lives
// on the other hub and reacts to it and to a reply, then takes both back.
// Removing a reaction and reacting to a reply go through this hub's proxy
// (`alliance.forumreactions`); before it the own chip did nothing when
// clicked and replies offered no reactions at all.
//
// Two hubs are needed, so e2e-topology's `alliancebrowser` stage builds the
// alliance and names the forum, the post and the reply here.

const FORUM = process.env.WAVVON_E2E_ALLIANCE_FORUM;
const POST = process.env.WAVVON_E2E_ALLIANCE_FORUM_POST;
const REPLY = process.env.WAVVON_E2E_ALLIANCE_FORUM_REPLY;

async function reactAndTakeBack(bar: Locator) {
  await bar.locator(".reaction-add-btn").click();
  await bar.locator(".reaction-quick-picker button").first().click();
  const mine = bar.locator(".reaction-chip.active");
  await expect(mine).toHaveText(/1/, { timeout: 15000 });
  await mine.click();
  await expect(bar.locator(".reaction-chip.active")).toHaveCount(0, { timeout: 15000 });
}

test("reactions in an allied forum can be taken back, on posts and replies", async ({ page }) => {
  test.skip(
    !FORUM || !POST || !REPLY,
    "no alliance forum set up — run e2e-topology's alliancebrowser stage, which sets WAVVON_E2E_ALLIANCE_FORUM*",
  );
  test.setTimeout(120000);

  await page.goto("/");
  await expectInHub(page);

  const group = page.locator(".sidebar-alliance-group");
  const forum = group.locator(".channel-item", { hasText: FORUM! });
  await expect(forum).toBeVisible({ timeout: 20000 });
  await forum.click({ position: { x: 12, y: 8 } });
  await page.getByText(POST!).first().click();
  await expect(page.locator(".forum-post-title")).toContainText(POST!, { timeout: 20000 });

  await reactAndTakeBack(page.locator(".forum-detail > .reaction-bar"));

  const reply = page.locator(".forum-reply", { hasText: REPLY! });
  await expect(reply).toBeVisible({ timeout: 20000 });
  await reactAndTakeBack(reply.locator(".reaction-bar"));

  // And it holds on the hub, not just on screen.
  await page.reload();
  await expectInHub(page);
  await group.locator(".channel-item", { hasText: FORUM! }).click({ position: { x: 12, y: 8 } });
  await page.getByText(POST!).first().click();
  await expect(page.locator(".forum-post-title")).toContainText(POST!, { timeout: 20000 });
  await expect(page.locator(".reaction-chip.active")).toHaveCount(0);
});
