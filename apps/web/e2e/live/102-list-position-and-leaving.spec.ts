import { test, expect, type Page } from "@playwright/test";
import { channelButton, expectInHub, hubApi, newMemberPage, uniqueName } from "./helpers/live";

const fromEnd = (page: Page) =>
  page.locator(".messages").first().evaluate((e) => Math.round(e.scrollHeight - e.scrollTop - e.clientHeight));

// P102 — a channel opens at its end, a search hit is reached far above it, and
// a kicked member leaves everyone's list without a reload.
test("a channel opens at its end, a search hit is shown, a kicked member is gone", async ({ page, browser }) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await expectInHub(page);
  const channel = await hubApi<{ id: string; name: string }>(page, "/channels", {
    method: "POST",
    body: { name: uniqueName("position") },
  });
  const needle = uniqueName("needle");
  const say = (content: string) =>
    hubApi(page, `/channels/${channel.id}/messages`, { method: "POST", body: { content } });
  await say(needle);
  for (let i = 0; i < 20; i++) await say(`line ${i} ${"words ".repeat((i % 5) * 20)}`);

  await page.reload();
  await expectInHub(page);
  await channelButton(page, channel.name).click();
  await expect(page.getByText(/^line 19/)).toBeVisible();
  await expect.poll(() => fromEnd(page)).toBeLessThanOrEqual(1);

  await page.keyboard.press("Control+k");
  await page.keyboard.type(needle);
  await page.locator(".global-search-result-channel").first().click();
  await expect(page.locator(".messages").first().getByText(needle)).toBeInViewport({ timeout: 10_000 });

  const name = uniqueName("Leaver");
  const member = await newMemberPage(browser, name);
  const row = page.locator(".user-list-sidebar").getByText(name);
  await expect(row).toBeVisible({ timeout: 10_000 });
  const users = await hubApi<Array<{ public_key: string; display_name: string | null }>>(page, "/users");
  await hubApi(page, "/moderation/kick", {
    method: "POST",
    body: { target_public_key: users.find((u) => u.display_name === name)!.public_key },
  });
  await expect(row).toHaveCount(0, { timeout: 5_000 });
  await member.context.close();
});
