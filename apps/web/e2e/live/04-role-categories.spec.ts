import { test, expect, type Page } from "@playwright/test";
import { expectInHub, hubApi, uniqueName, openRolesAdmin, selectRole, saveRole } from "./helpers/live";

// P4 — role categories + per-role color/icon (role-categories.md §4, §6):
// create a category, file a custom role under it, set a role color and a
// unicode icon, and confirm everything survives a reload.

const groupOf = (page: Page, cat: string) =>
  page
    .locator(".settings-content .vs-group")
    .filter({ has: page.locator(".vs-group-title", { hasText: cat }) });

test("role category grouping, color, and icon persist", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);

  const role = uniqueName("raider");
  await hubApi(page, "/roles", {
    method: "POST",
    body: { name: role, permissions: ["messages.send"], priority: 5 },
  });

  await openRolesAdmin(page);

  // A group is added under the list, at once.
  const cat = uniqueName("teams");
  await page.getByRole("button", { name: "+ New role group" }).click();
  await page.getByRole("textbox", { name: "Name of the new group" }).fill(cat);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(groupOf(page, cat)).toContainText("No roles in this group.");

  // File the role under it, colour it and give it an icon, in one save.
  const editor = await selectRole(page, role);
  await editor.getByRole("combobox", { name: "Group" }).selectOption({ label: cat });
  await editor.getByRole("radio", { name: "#e74c3c" }).click();
  await editor.getByRole("button", { name: "Emoji", exact: true }).click();
  await page.locator(".reaction-picker-emoji", { hasText: "🎮" }).first().click();
  await saveRole(page);

  await page.locator(".settings-back").click();
  const row = groupOf(page, cat).locator(".pp-role-row", { hasText: role });
  await expect(row).toBeVisible();
  await expect(row).toContainText("🎮");
  await expect(row.locator(".pp-dot")).toHaveCSS("background-color", "rgb(231, 76, 60)");

  // Persistence: reload and re-open.
  await page.reload();
  await expectInHub(page);
  await openRolesAdmin(page);
  await expect(groupOf(page, cat).locator(".pp-role-row", { hasText: role })).toContainText("🎮");
  const after = await selectRole(page, role);
  await expect(after.getByRole("radio", { name: "#e74c3c" })).toHaveAttribute("aria-checked", "true");
  await expect(after.getByRole("combobox", { name: "Group" })).toHaveValue(/.+/);
});
