import { expect, test, type Page } from "@playwright/test";
import { openSettingsSection } from "../helpers/settings";
import { APP_URL, HUB_URL, expectInHub, hubApi, newMemberPage, uniqueName } from "./helpers/live";

// A friend guardian whose app is closed when a recovery starts still gets the
// request when they come back, and one the master cancels shows as over.

async function befriend(a: Page, b: Page, aId: string, bId: string) {
  await hubApi(a, "/friends", { method: "POST", body: { target_public_key: bId } });
  await hubApi(b, `/friends/${aId}/accept`, { method: "POST" });
}

test("a friend who was away is asked, and a cancelled recovery shows as over", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await page.goto("/");
  await expectInHub(page);
  const [annaName, brunoName] = [uniqueName("Anna"), uniqueName("Bruno")];
  const anna = await newMemberPage(browser, annaName);
  const bruno = await newMemberPage(browser, brunoName);
  const other = await browser.newContext({ baseURL: APP_URL, storageState: { cookies: [], origins: [] } });
  try {
    const annaId = (await hubApi<{ public_key: string }>(anna.page, "/me")).public_key;
    const brunoId = (await hubApi<{ public_key: string }>(bruno.page, "/me")).public_key;
    await befriend(anna.page, bruno.page, annaId, brunoId);
    await anna.page.goto("/");
    await expectInHub(anna.page);

    await anna.page.locator(".user-menu-trigger:visible").click();
    await anna.page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
    await openSettingsSection(anna.page, "Identity & recovery");
    await anna.page.getByRole("button", { name: "Set up recovery" }).first().click();
    const wizard = anna.page.locator(".recovery-wizard");
    await wizard.getByRole("button", { name: /Next|Save home hubs/ }).click();
    await wizard.getByRole("button", { name: /^Recovery phrase/ }).click();
    const items = wizard.locator(".recovery-phrase-words li");
    await expect(items).toHaveCount(24);
    const words = await items.allTextContents();
    await wizard.getByRole("button", { name: "I wrote them down" }).click();
    for (const line of await wizard.locator(".recovery-word-check").all()) {
      const n = Number(/Word (\d+)/.exec((await line.textContent()) ?? "")![1]);
      await line.locator("input").fill(words[n - 1]!);
    }
    await wizard.locator(".recovery-enrol").getByRole("button", { name: "Next" }).click();
    await wizard.getByRole("radio", { name: "Paper" }).check();
    await wizard.getByRole("button", { name: "Add guardian" }).click();

    await wizard.getByRole("button", { name: /^Wavvon friend/ }).click();
    await wizard.getByLabel("Friend", { exact: true }).selectOption(brunoId);
    await wizard.getByRole("button", { name: "Send invitation" }).click();
    await bruno.page.getByTitle("Direct Messages").first().click();
    await bruno.page.locator("li.channel-item", { hasText: annaName }).first().click();
    await bruno.page.getByLabel(/Guardian invitation from/).getByRole("button", { name: "Accept" }).click();
    await wizard.getByRole("button", { name: "Add", exact: true }).click({ timeout: 60_000 });
    await wizard.getByRole("button", { name: "Next" }).click();
    await wizard.getByRole("radio", { name: "2", exact: true }).check();
    await wizard.getByRole("button", { name: "Next" }).click();
    await wizard.getByRole("radio", { name: "1 day" }).check();
    await wizard.getByRole("button", { name: "Next" }).click();
    await wizard.getByRole("button", { name: "Sign and save" }).click();
    await expect(wizard).toHaveCount(0, { timeout: 30_000 });

    // Bruno's app is closed when the recovery starts.
    await bruno.page.goto("about:blank");
    const nd = await other.newPage();
    await nd.goto("/");
    await nd.getByRole("button", { name: /^Recover/ }).click();
    await nd.getByLabel("Home hub address").fill(HUB_URL);
    await nd.getByRole("radio", { name: "With a link from a friend" }).check();
    await nd.getByPlaceholder("Paste the link or the identity id").fill(annaId);
    await nd.getByRole("button", { name: "Start recovery" }).click();
    await expect(nd.getByText(/0 of 2 needed guardians proven/)).toBeVisible({ timeout: 15_000 });

    await bruno.page.goto("/");
    await expectInHub(bruno.page);
    await bruno.page.getByRole("button", { name: /Activity/ }).first().click();
    const card = bruno.page.locator(".friend-approval");
    await expect(card).toBeVisible({ timeout: 30_000 });

    await anna.page.goto("/");
    await expectInHub(anna.page);
    await anna.page.getByRole("button", { name: "Cancel this recovery" }).click();
    await expect(card.getByText(/is over/)).toBeVisible({ timeout: 60_000 });
    await card.getByRole("button").click();
    await expect(card).toHaveCount(0);
  } finally {
    await other.close();
    await bruno.context.close();
    await anna.context.close();
  }
});
