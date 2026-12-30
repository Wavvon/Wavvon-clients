import { test, expect, type Locator, type Page } from "@playwright/test";
import { openSettingsSection } from "../helpers/settings";
import { APP_URL, HUB_URL, hubApi, newMemberPage, uniqueName } from "./helpers/live";

// P107: one guardian is enough (clients#1239). It is set up on one screen,
// recovers the identity on another device, and the master can still cancel
// that recovery with every guardian proven.

const shot = async (page: Page, name: string) => {
  if (process.env.WAVVON_SHOTS) await page.screenshot({ path: `${process.env.WAVVON_SHOTS}/${name}.png` });
};

async function openIdentity(page: Page) {
  await page.locator(".user-menu-trigger:visible").click();
  await page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
  await openSettingsSection(page, "Identity & recovery");
}

async function enrolPhrase(wizard: Locator): Promise<string> {
  const items = wizard.locator(".recovery-phrase-words li");
  await expect(items).toHaveCount(24);
  const words = await items.allTextContents();
  await wizard.getByRole("button", { name: "I wrote them down" }).click();
  for (const label of await wizard.locator(".recovery-word-check").all()) {
    const n = Number(/Word (\d+)/.exec((await label.textContent()) ?? "")![1]);
    await label.locator("input").fill(words[n - 1]);
  }
  await wizard.locator(".recovery-enrol").getByRole("button", { name: "Next" }).click();
  return words.join(" ");
}

test.use({ actionTimeout: 15000 });

test("a lone recovery phrase recovers the identity, and the master can cancel it", async ({ browser }) => {
  test.setTimeout(150000);
  const { context, page } = await newMemberPage(browser, uniqueName("Simple"));
  const other = await browser.newContext({ baseURL: APP_URL, storageState: { cookies: [], origins: [] } });
  try {
    const id = (await hubApi<{ public_key: string }>(page, "/me")).public_key;
    const policy = async () => (await (await fetch(`${HUB_URL}/identity/${id}/recovery-policy`)).json()) as { threshold: number; wait_seconds: number; factors: unknown[] };
    await openIdentity(page);
    const wizard = page.getByRole("dialog", { name: "Set up recovery" });
    await page.getByRole("button", { name: "Set up recovery" }).first().click();
    await expect(wizard.locator(".recovery-kind-card").first()).toContainText("Passkey / security key");
    await expect(wizard.locator(".recovery-kind-card").first()).toContainText("Recommended");
    await expect(wizard.getByRole("radio", { name: "3 days" })).toBeChecked();
    await expect(wizard.getByRole("button", { name: "Sign and save" })).toBeDisabled();
    await shot(page, "simple-empty");
    // Nothing chosen yet, so nothing to lose.
    await wizard.getByRole("button", { name: "Cancel" }).click();
    await expect(wizard).toHaveCount(0);

    await page.getByRole("button", { name: "Set up recovery" }).first().click();
    await wizard.getByRole("button", { name: /^Recovery phrase/ }).click();
    const words = await enrolPhrase(wizard);
    await expect(wizard.getByText(/This is your only way back/)).toBeVisible();
    await expect(wizard.getByText(/Whoever steals your master device/)).toBeVisible();
    await expect(wizard.getByText(/could take your identity/)).toHaveCount(0);
    await shot(page, "simple-ready");
    await wizard.getByRole("button", { name: "Sign and save" }).click();
    await expect(wizard).toHaveCount(0, { timeout: 30000 });
    expect(await policy()).toMatchObject({ threshold: 1, wait_seconds: 3 * 86400, factors: [{}] });
    await expect(page.getByText(/1 of 1 guardians/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove", exact: true })).toBeDisabled();
    await shot(page, "simple-saved");

    const nd = await other.newPage();
    await nd.goto("/");
    await nd.getByRole("button", { name: /^Recover/ }).click();
    await nd.getByLabel("Home hub address").fill(HUB_URL);
    await nd.getByRole("radio", { name: "With a link from a friend" }).check();
    await nd.getByPlaceholder("Paste the link or the identity id").fill(id);
    await nd.getByRole("button", { name: "Start recovery" }).click();
    await nd.getByRole("textbox", { name: "Recovery phrase" }).fill(words);
    await nd.getByRole("listitem").filter({ hasText: "recovery phrase" }).getByRole("button", { name: "Prove" }).click();
    await expect(nd.getByText(/1 of 1 needed guardians proven/)).toBeVisible({ timeout: 15000 });

    await page.reload();
    const banner = page.locator(".identity-banner-danger");
    await expect(banner).toContainText("Someone is recovering your identity", { timeout: 20000 });
    await expect(banner).not.toContainText("cannot be cancelled");
    await shot(page, "simple-banner");
    await banner.getByRole("button", { name: "Cancel this recovery" }).click();
    await expect(banner).toHaveCount(0, { timeout: 15000 });

    // Turned into the stronger one: the phrase stays, a second is needed.
    await openIdentity(page);
    await page.getByRole("button", { name: "Stronger recovery" }).click();
    await expect(wizard.locator(".recovery-guardian-list li")).toHaveCount(1);
    await expect(wizard.getByRole("button", { name: "Next" })).toBeDisabled();
    await shot(page, "stronger");
    await wizard.getByRole("button", { name: "Simple recovery" }).click();
    await wizard.getByRole("radio", { name: "7 days" }).check();
    await wizard.getByRole("button", { name: "Sign and save" }).click();
    await expect(wizard).toHaveCount(0, { timeout: 30000 });
    expect(await policy()).toMatchObject({ threshold: 1, wait_seconds: 7 * 86400 });
  } finally {
    await other.close();
    await context.close();
  }
});

test("the hub's own admins alone are allowed, with a warning naming the hub", async ({ browser }) => {
  const { context, page } = await newMemberPage(browser, uniqueName("HubAlone"));
  try {
    await openIdentity(page);
    const wizard = page.getByRole("dialog", { name: "Set up recovery" });
    await page.getByRole("button", { name: "Set up recovery" }).first().click();
    const admin = wizard.getByRole("button", { name: /^Hub admin/ });
    await expect(admin).toBeEnabled({ timeout: 15000 });
    await admin.click();
    await wizard.getByRole("button", { name: "Choose", exact: true }).click();
    await expect(wizard.getByText(new RegExp(`Whoever runs ${new URL(HUB_URL).host} could take your identity.*You have 3 days`))).toBeVisible({ timeout: 15000 });
    await shot(page, "simple-admin");
    await wizard.getByRole("button", { name: "Sign and save" }).click();
    await expect(wizard).toHaveCount(0, { timeout: 30000 });
  } finally {
    await context.close();
  }
});
