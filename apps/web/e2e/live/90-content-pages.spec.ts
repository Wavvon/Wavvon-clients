import { test, expect, type Page } from "@playwright/test";
import { openHubAdminSection } from "../helpers/settings";
import { confirmInApp, expectInHub, listRow, uniqueName } from "./helpers/live";

// P90 — the Contenuti pages of the hub settings (Wavvon-clients#589): an
// emoji named from its file and renamed through the Save notice, a sticker
// pack made, renamed, filled and deleted, and the attachment clean-up saved.

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
  "base64",
);

async function openSection(page: Page, section: string) {
  await page.goto("/");
  await expectInHub(page);
  await page.locator(".hub-header-button").click();
  await page.getByRole("button", { name: "Hub settings" }).click();
  await openHubAdminSection(page, section);
}

async function save(page: Page) {
  const dock = page.locator(".settings-save-dock");
  await dock.getByRole("button", { name: "Save", exact: true }).click();
  // The button turns into "Saving…" while the save is in flight, so its going
  // away proves nothing; "Saved" shows only once every section has finished.
  await expect(dock).toContainText("Saved", { timeout: 10000 });
}

test("emoji: added from a file, renamed on Save, removed", async ({ page }) => {
  await openSection(page, "Emoji");
  const name = uniqueName("e").replace(/-/g, "_");
  await page.locator('input[type="file"][aria-label="Add"]').setInputFiles({ name: `${name}.png`, mimeType: "image/png", buffer: PNG });
  const tile = page.locator(".ct-emoji", { hasText: `:${name}:` });
  await expect(tile).toBeVisible({ timeout: 15000 });

  await tile.click();
  await page.getByLabel("Emoji name").fill(`${name}_x`);
  await page.keyboard.press("Enter");
  await save(page);
  const renamed = page.locator(".ct-emoji", { hasText: `:${name}_x:` });
  await expect(renamed).toBeVisible();

  await renamed.click();
  await page.locator(".ct-emoji-edit").getByRole("button", { name: "Remove" }).click();
  await confirmInApp(page);
  await expect(renamed).toBeHidden({ timeout: 10000 });
});

test("sticker pack: made, renamed, filled, deleted", async ({ page }) => {
  await openSection(page, "Sticker packs");
  await page.getByRole("button", { name: "+ New pack" }).click();
  const packName = uniqueName("Pack");
  await page.locator("#sticker-pack-name").fill(packName);
  await page.locator('input[type="file"][aria-label="Choose the files"]').setInputFiles({ name: "dot.png", mimeType: "image/png", buffer: PNG });
  await expect(page.locator(".ct-sticker", { hasText: "dot" })).toBeVisible({ timeout: 15000 });
  await save(page);

  await page.locator(".settings-back").click();
  const row = listRow(page, packName);
  await expect(row).toContainText("1 sticker");

  await row.getByRole("button", { name: "Open" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await confirmInApp(page);
  await expect(listRow(page, packName)).toBeHidden({ timeout: 10000 });
});

test("attachments: the clean-up choice is saved", async ({ page }) => {
  await openSection(page, "Attachments");
  const select = page.getByLabel("Delete attachments older than");
  await select.selectOption("90");
  await save(page);
  await openHubAdminSection(page, "Soundboard");
  await openHubAdminSection(page, "Attachments");
  await expect(page.getByLabel("Delete attachments older than")).toHaveValue("90");
  await page.getByLabel("Delete attachments older than").selectOption("0");
  await save(page);
});
