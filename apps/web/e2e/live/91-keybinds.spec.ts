import { test, expect } from "@playwright/test";
import { openSettingsSection } from "../helpers/settings";
import { expectInHub } from "./helpers/live";

// P91 — rebindable shortcuts (Wavvon-clients#727): a binding recorded in
// Settings → Keybinds is what the key does, what the cheat sheet shows and
// what the user menu names; browser keys and duplicates are refused.

function row(page: import("@playwright/test").Page, action: string) {
  return page.locator(".vs-row-group", { hasText: action });
}

test("a recorded binding fires, shows everywhere, and refuses browser keys and duplicates", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);
  await page.locator(".user-menu-trigger:visible").click();
  await page.getByRole("menu").getByRole("menuitem", { name: "Profile", exact: true }).click();
  await openSettingsSection(page, "Keybinds");

  const palette = row(page, "Open channel palette");
  await palette.getByRole("button", { name: "Change", exact: true }).click();
  await page.keyboard.press("F2");
  await expect(palette.locator(".kb-keys")).toHaveText("F2");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("wavvon.keybinds"))).toContain("F2");

  const settings = row(page, "Open Settings");
  await settings.getByRole("button", { name: "Change", exact: true }).click();
  await page.keyboard.press("Control+KeyW");
  await expect(settings.getByRole("alert")).toContainText("Ctrl+W");

  await settings.getByRole("button", { name: "Change", exact: true }).click();
  await page.keyboard.press("F2");
  await expect(settings.getByRole("alert")).toContainText("Open channel palette");
  await expect(settings.locator(".kb-keys")).toHaveText("Ctrl+,");

  const cheatsheet = row(page, "Open this cheat-sheet");
  await cheatsheet.getByRole("button", { name: "Change", exact: true }).click();
  await page.keyboard.press("Alt+KeyH");
  await expect(cheatsheet.locator(".kb-keys")).toHaveText("Alt+H");

  await page.keyboard.press("Escape");
  await expect(page.locator(".settings-menu")).toBeHidden();

  await page.keyboard.press("F2");
  await expect(page.locator(".palette")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".palette")).toBeHidden();

  await page.keyboard.press("Alt+KeyH");
  const sheet = page.locator(".keyboard-shortcuts-modal");
  await expect(sheet).toBeVisible();
  await expect(sheet.locator("tr", { hasText: "Open channel palette" })).toContainText("F2");
  await page.keyboard.press("Escape");

  await page.locator(".user-menu-trigger:visible").click();
  await expect(page.getByRole("menu").getByRole("menuitem", { name: /Shortcuts/ })).toContainText("Alt+H");
});
