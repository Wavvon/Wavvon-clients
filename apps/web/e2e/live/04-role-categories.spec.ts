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
  await editor.getByRole("tab", { name: "Appearance" }).click();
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
  await after.getByRole("tab", { name: "Appearance" }).click();
  await expect(after.getByRole("radio", { name: "#e74c3c" })).toHaveAttribute("aria-checked", "true");
  await expect(after.getByRole("combobox", { name: "Group" })).toHaveValue(/.+/);
});

// #1226 — a role dragged onto a group goes in it, an empty one included, and
// back out onto "No group", where @everyone always is (#1225).
test("a role is dragged into a group and back out", async ({ page }) => {
  await page.goto("/");
  await expectInHub(page);
  const role = uniqueName("drag");
  const cat = uniqueName("box");
  const top = Math.max(0, ...(await hubApi<{ id: string; priority: number }[]>(page, "/roles"))
    .filter((r) => !r.id.startsWith("builtin-"))
    .map((r) => r.priority));
  await hubApi(page, "/roles", { method: "POST", body: { name: role, permissions: [], priority: top + 10 } });
  const made = await hubApi<{ id: string }>(page, "/role-categories", { method: "POST", body: { name: cat, position: 999 } });
  const groupId = async () =>
    (await hubApi<{ name: string; category_id: string | null }[]>(page, "/roles")).find((r) => r.name === role)?.category_id ?? null;

  await openRolesAdmin(page);
  const dragTo = async (target: string) => {
    const handle = page.getByLabel(`Drag ${role} to reorder`);
    await handle.scrollIntoViewIfNeeded();
    const from = (await handle.boundingBox())!;
    await page.mouse.move(from.x + 5, from.y + 5);
    await page.mouse.down();
    await page.mouse.move(from.x + 5, from.y + 15, { steps: 3 });
    const box = groupOf(page, target);
    // Reach a group that is off screen the way a person does, with the wheel.
    await box.scrollIntoViewIfNeeded();
    const to = (await box.boundingBox())!;
    await page.mouse.move(to.x + 40, to.y + to.height / 2, { steps: 8 });
    await expect(box).toHaveClass(/over/);
    await page.mouse.up();
    // dnd-kit swallows clicks for 50 ms after a drop, faster than any hand:
    // the next click of the spec got lost there on CI.
    await page.waitForTimeout(100);
  };

  await dragTo(cat);
  await expect(groupOf(page, cat)).toContainText(role);
  await expect(groupOf(page, "No group")).toContainText("@everyone");
  await saveRole(page);
  await expect.poll(groupId).toBe(made.id);

  await dragTo("No group");
  await saveRole(page);
  await expect.poll(groupId).toBeNull();
});
