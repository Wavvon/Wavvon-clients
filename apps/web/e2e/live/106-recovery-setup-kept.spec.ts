import { test, expect, type Page } from "@playwright/test";
import { openSettingsSection } from "../helpers/settings";
import { newMemberPage, uniqueName } from "./helpers/live";

// P106 — guardians added and not signed used to vanish when the person left
// the page, and "Add guardian" had looked like a save (clients#1236).

async function openIdentity(page: Page) {
  await page.locator(".user-menu-trigger:visible").click();
  await page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
  await openSettingsSection(page, "Identity & recovery");
}

test("an unsigned recovery setup is found again, and leaving asks", async ({ browser }) => {
  test.setTimeout(90000);
  const { context, page } = await newMemberPage(browser, uniqueName("Unsigned"));
  try {
    await openIdentity(page);
    const wizard = page.getByRole("dialog", { name: "Set up recovery" });
    await page.getByRole("button", { name: "Set up recovery" }).first().click();
    await wizard.getByRole("button", { name: "Stronger recovery" }).click();
    await wizard.getByRole("button", { name: /^Recovery phrase/ }).click();
    const items = wizard.locator(".recovery-phrase-words li");
    await expect(items).toHaveCount(24);
    const words = await items.allTextContents();
    await wizard.getByRole("button", { name: "I wrote them down" }).click();
    for (const label of await wizard.locator(".recovery-word-check").all()) {
      const n = Number(/Word (\d+)/.exec((await label.textContent()) ?? "")![1]);
      await label.locator("input").fill(words[n - 1]);
    }
    await wizard.locator(".recovery-enrol").getByRole("button", { name: "Next" }).click();
    await wizard.getByRole("radio", { name: "Paper" }).check();
    await wizard.getByRole("button", { name: "Add guardian" }).click();
    await expect(wizard.getByText(/Not saved yet: 3 steps to go/)).toBeVisible();

    // Another page and back.
    await openSettingsSection(page, "Appearance");
    await openSettingsSection(page, "Identity & recovery");
    await expect(wizard.locator(".recovery-guardian-list li")).toHaveCount(1);

    // Closing asks, from the button and from Escape, and keeps the setup.
    const ask = page.getByRole("dialog", { name: "Your recovery changes are not saved yet" });
    const settings = page.locator(".settings-modal");
    await page.locator(".settings-close-x").click();
    await ask.getByRole("button", { name: "Cancel" }).click();
    await expect(settings).toBeVisible();
    await page.keyboard.press("Escape");
    await ask.getByRole("button", { name: "Close anyway" }).click();
    await expect(settings).toHaveCount(0);
    await openIdentity(page);
    await expect(wizard.locator(".recovery-guardian-list li")).toHaveCount(1);
    await page.screenshot({ path: process.env.WAVVON_SHOTS ? `${process.env.WAVVON_SHOTS}/unsigned.png` : undefined });

    // So does a reload.
    let asked = "";
    page.once("dialog", (d) => { asked = d.type(); void d.dismiss(); });
    await page.reload({ timeout: 3000 }).catch(() => undefined);
    expect(asked).toBe("beforeunload");
    await expect(wizard).toBeVisible();

    // Cancel throws it away, once confirmed.
    await wizard.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("dialog", { name: "Discard this setup?" }).getByRole("button", { name: "Discard" }).click();
    await expect(wizard).toHaveCount(0);
    await page.locator(".settings-close-x").click();
    await expect(ask).toHaveCount(0);
    await expect(settings).toHaveCount(0);
  } finally {
    await context.close();
  }
});
