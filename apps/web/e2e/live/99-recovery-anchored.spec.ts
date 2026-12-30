import { createHmac } from "node:crypto";
import { test, expect, type Locator, type Page } from "@playwright/test";
import { openSettingsSection } from "../helpers/settings";
import { APP_URL, HUB_URL, hubApi, newMemberPage, uniqueName } from "./helpers/live";

// Saving guardians puts them into the control chain; for 30 days after a
// change, a recovery can still start from the guardians it replaced. The wait
// is a day at the least, so this stops once every guardian is proven.

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** RFC 6238, 30 s steps, 6 digits, SHA-1. */
function totp(secret: string, at = Date.now()): string {
  const bits = [...secret.replace(/=+$/, "")].map((c) => B32.indexOf(c).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
  const mac = createHmac("sha1", key).update(counter).digest();
  const from = mac[19] & 15;
  return String((mac.readUInt32BE(from) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

async function openIdentity(page: Page) {
  await page.locator(".user-menu-trigger:visible").click();
  await page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
  await openSettingsSection(page, "Identity & recovery");
  await expect(page.getByRole("heading", { name: "Identity & recovery" })).toBeVisible({ timeout: 10000 });
}

async function keepOnPaper(wizard: Locator) {
  await wizard.getByRole("radio", { name: "Paper" }).check();
  await wizard.getByRole("button", { name: "Add guardian" }).click();
}

/** Writes the 24 words down, types three back and returns them. */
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
  await keepOnPaper(wizard);
  return words.join(" ");
}

async function finish(wizard: Locator) {
  await wizard.getByRole("button", { name: "Next" }).click();
  await wizard.getByRole("radio", { name: "2", exact: true }).check();
  await wizard.getByRole("button", { name: "Next" }).click();
  await wizard.getByRole("radio", { name: "1 day" }).check();
  await wizard.getByRole("button", { name: "Next" }).click();
  await wizard.getByRole("button", { name: "Sign and save" }).click();
  await expect(wizard).toHaveCount(0, { timeout: 30000 });
}

interface ControlRecord { sequence: number; carried_records: string[] }

test.use({ actionTimeout: 15000 });

test("the guardians replaced a moment ago still recover the identity", async ({ browser }) => {
  test.setTimeout(180000);
  const { context, page } = await newMemberPage(browser, uniqueName("Anchored"));
  const other = await browser.newContext({ baseURL: APP_URL, storageState: { cookies: [], origins: [] } });
  try {
    const id = (await hubApi<{ public_key: string }>(page, "/me")).public_key;
    const chain = async () => (await (await fetch(`${HUB_URL}/identity/${id}/control`)).json()) as ControlRecord[];
    // A second tab of the same browser, open the whole time.
    const tab = await context.newPage();
    await tab.goto("/");
    await openIdentity(tab);
    await page.bringToFront();
    await openIdentity(page);
    const wizard = page.getByRole("dialog", { name: "Set up recovery" });
    await page.getByRole("button", { name: "Set up recovery" }).first().click();
    await wizard.getByRole("button", { name: "Stronger recovery" }).click();
    await wizard.getByRole("button", { name: /^Recovery phrase/ }).click();
    const oldWords = await enrolPhrase(wizard);
    await wizard.getByRole("button", { name: /^Authenticator app/ }).click();
    // The dev build enrols twice (StrictMode): only the key on screen counts.
    let secret = "";
    await expect(async () => {
      secret = ((await wizard.locator(".recovery-enrol code").textContent({ timeout: 2000 })) ?? "").trim();
      await wizard.getByRole("textbox", { name: "6-digit code" }).fill(totp(secret));
      await wizard.getByRole("button", { name: "Check code" }).click();
      await expect(wizard.getByText(/Every home hub can check this code/)).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 30000 });
    await wizard.locator(".recovery-enrol").getByRole("button", { name: "Next" }).click();
    await keepOnPaper(wizard);
    await finish(wizard);

    // The chain carries the guardians, so nothing asks to save them again.
    const first = await chain();
    expect(first.length).toBe(2);
    expect(first[1].carried_records.length).toBeGreaterThanOrEqual(2);
    await expect(page.getByText(/saved once more/)).toHaveCount(0);
    // Both tabs are still the master device, and stay so after a reload.
    await tab.waitForTimeout(3000);
    const regenerate = (p: Page) => p.getByRole("button", { name: "Regenerate phrase" });
    await expect(regenerate(tab)).toBeEnabled({ timeout: 15000 });
    await tab.reload();
    await openIdentity(tab);
    await expect(regenerate(tab)).toBeEnabled({ timeout: 15000 });

    // A new phrase replaces the first one, which signs a second change.
    await page.getByRole("button", { name: "Regenerate phrase" }).click();
    const newWords = await enrolPhrase(wizard);
    expect(newWords).not.toBe(oldWords);
    await finish(wizard);
    expect((await chain()).length).toBe(3);
    // And the other tab can sign the next change.
    await tab.bringToFront();
    await regenerate(tab).click();
    const tabWizard = tab.getByRole("dialog", { name: "Set up recovery" });
    const lastWords = await enrolPhrase(tabWizard);
    expect(lastWords).not.toBe(newWords);
    await finish(tabWizard);
    expect((await chain()).length).toBe(4);
    await page.reload();
    await openIdentity(page);
    await expect(regenerate(page)).toBeEnabled({ timeout: 15000 });

    // Another device, by the identity alone: today's guardians first, then
    // the previous ones, whose phrase and authenticator are both accepted.
    const nd = await other.newPage();
    await nd.goto("/");
    await nd.getByRole("button", { name: /^Recover/ }).click();
    await nd.getByLabel("Home hub address").fill(HUB_URL);
    await nd.getByRole("radio", { name: "With a link from a friend" }).check();
    await nd.getByPlaceholder("Paste the link or the identity id").fill(id);
    await nd.getByRole("button", { name: "Start recovery" }).click();
    await expect(nd.getByText("Not your guardians?")).toBeVisible({ timeout: 15000 });
    const prove = (guardian: string) => nd.getByRole("listitem").filter({ hasText: guardian }).getByRole("button", { name: "Prove" });
    await nd.getByRole("textbox", { name: "Recovery phrase" }).fill(newWords);
    await prove("recovery phrase").click();
    await expect(nd.getByText(/0 of 2 needed guardians proven/)).toBeVisible();
    await nd.getByRole("button", { name: "Use the previous ones" }).click();
    await expect(nd.getByRole("alert")).toHaveCount(0);
    await prove("recovery phrase").click();
    await expect(nd.getByText(/1 of 2 needed guardians proven/)).toBeVisible({ timeout: 15000 });
    // The next step's code: this step's may have been spent at enrolment.
    await nd.getByRole("textbox", { name: "6-digit code" }).fill(totp(secret, Date.now() + 30000));
    await prove("authenticator app").click();
    await expect(nd.getByText(/2 of 2 needed guardians proven/)).toBeVisible({ timeout: 15000 });
    await expect(nd.getByText("Not your guardians?")).toHaveCount(0);
  } finally {
    await other.close();
    await context.close();
  }
});
