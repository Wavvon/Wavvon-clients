import { test, expect, type Page } from "@playwright/test";
import { openSettingsSection } from "../helpers/settings";
import { expectInHub, hubApi, newMemberPage, uniqueName } from "./helpers/live";

// P70 — recovery without raw keys or ids (Wavvon-clients#169, with
// Wavvon-server#190). Three real clients: the owner names a member as a
// recovery contact by picking them from a list; a newcomer, standing in for
// the owner on a new key, opens a request by picking the owner's name; the
// contact finds that request in their own settings, without being sent its
// id, and confirms it.
//
// The request is never approved, so the owner's identity is untouched for the
// specs that follow.

async function openManageAccounts(page: Page) {
  await page.locator(".user-menu-trigger:visible").click();

  await page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
  await openSettingsSection(page, "Recovery");
}

test("a contact is picked by name and finds the request that names them", async ({ page, browser }) => {
  test.setTimeout(120000);
  const info = await (await page.request.get(`${process.env.WAVVON_E2E_HUB_URL ?? "http://localhost:3000"}/info`)).json();
  test.skip(!info.capabilities?.includes("recovery.attest.requests"), "hub cannot list requests to their contacts");

  await page.goto("/");
  await expectInHub(page);
  const owner = await hubApi<{ display_name: string | null }>(page, "/me");
  const ownerName = owner.display_name ?? "";

  const contactName = uniqueName("Contact");
  const contact = await newMemberPage(browser, contactName);
  const newcomer = await newMemberPage(browser, uniqueName("NewKey"));
  try {
    // The owner names the contact by picking them, and the threshold reads
    // as a sentence that starts from a majority, never 0.
    await openManageAccounts(page);
    const contacts = page.locator(".settings-content");
    await contacts.getByRole("searchbox", { name: /^Search a member of/ }).fill(contactName);
    await contacts.getByRole("button", { name: "Add", exact: true }).click();
    await expect(contacts.getByRole("combobox", { name: "How many confirmations are needed" })).toHaveValue("1");
    const notice = page.locator(".settings-save-notice");
    await notice.getByRole("button", { name: "Save", exact: true }).click();
    await expect(notice.getByText("Saved")).toBeVisible({ timeout: 10000 });

    // The newcomer finds the account they "were" by its name.
    await openManageAccounts(newcomer.page);
    const request = newcomer.page.locator(".settings-content");
    await request.getByRole("button", { name: "Ask", exact: true }).click();
    await request.getByRole("searchbox", { name: "Who were you on this hub?" }).fill(ownerName);
    await request.getByRole("radio", { name: ownerName }).first().check();
    await request.getByRole("button", { name: "Open request" }).click();
    await expect(request.getByText("0 of 1 contacts confirmed")).toBeVisible({ timeout: 10000 });

    // The contact sees it waiting, named, and confirms.
    await openManageAccounts(contact.page);
    const vouch = contact.page.locator(".settings-content");
    await expect(vouch.getByText(`${ownerName} (now using a new key) asks you to confirm it's them.`)).toBeVisible({ timeout: 15000 });
    await vouch.getByRole("button", { name: "Confirm — this is them" }).click();
    await expect(vouch.getByText("Attestation recorded. Thank you.")).toBeVisible({ timeout: 10000 });
  } finally {
    await contact.context.close();
    await newcomer.context.close();
  }
});
